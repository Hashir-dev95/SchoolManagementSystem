import {errorCodes, pick, releaseSecureAccess} from '@react-native-documents/picker';
import ReactNativeBlobUtil from 'react-native-blob-util';
import {cleanupAbandonedEvidenceFiles, cleanupStagedEvidence, EVIDENCE_READ_CHUNK_BYTES, EvidenceFileError, MAX_EVIDENCE_BYTES, selectEvidenceDocument, stageEvidenceBounded} from '../src/services/custody/evidenceFileService';

const picker = jest.mocked(pick);
const blob = jest.mocked(ReactNativeBlobUtil);
let actualBytes = 0;
let writtenBytes = 0;
let writer: {write: jest.Mock; close: jest.Mock};
const picked = (overrides: Partial<{name: string | null; type: string | null; size: number | null; hasRequestedType: boolean; isVirtual: boolean | null; error: string | null; uri: string}> = {}) => ({
  uri: 'content://provider/private-document', name: 'private.pdf', type: 'application/pdf', size: 10, hasRequestedType: true, isVirtual: false, error: null,
  convertibleToMimeTypes: null, nativeType: 'application/pdf', ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  actualBytes = 10;
  writtenBytes = 0;
  writer = {write: jest.fn(async (chunk: number[]) => {writtenBytes += chunk.length;return writer;}), close: jest.fn().mockResolvedValue(undefined)};
  jest.mocked(blob.fs.writeStream).mockResolvedValue(writer as never);
  jest.mocked(blob.fs.read).mockImplementation(async (_uri: string, options = {position: 0, length: 0}) => Array.from({length: Math.min(options?.length ?? 0, Math.max(0, actualBytes-(options?.position ?? 0)))}, () => 65) as never);
  jest.mocked(blob.fs.unlink).mockResolvedValue(undefined);
});

test('selects one supported document and treats unknown size as untrusted metadata', async () => {
  picker.mockResolvedValue([picked({size: null})] as never);
  const file = await selectEvidenceDocument();
  expect(file).toMatchObject({contentType: 'application/pdf', displayType: 'PDF', reportedSize: null});
  expect(picker).toHaveBeenCalledWith(expect.objectContaining({mode: 'open', requestLongTermAccess: false, allowMultiSelection: false, allowVirtualFiles: false}));
  expect(file?.uri).toBe('content://provider/private-document');
  await file?.dispose();
});

test('selection cancellation is a neutral result', async () => {
  picker.mockRejectedValue({code: errorCodes.OPERATION_CANCELED});
  await expect(selectEvidenceDocument()).resolves.toBeNull();
});

test('provider type mismatch and virtual files are rejected', async () => {
  picker.mockResolvedValue([picked({name: 'report.pdf', type: 'image/png'})] as never);
  await expect(selectEvidenceDocument()).rejects.toMatchObject({code: 'unsupported_type'});
  picker.mockResolvedValue([picked({name: 'report.pdf', type: 'application/zip'})] as never);
  await expect(selectEvidenceDocument()).rejects.toMatchObject({code: 'unsupported_type'});
  picker.mockResolvedValue([picked({isVirtual: true})] as never);
  await expect(selectEvidenceDocument()).rejects.toMatchObject({code: 'inaccessible'});
});

test('picker metadata over the limit is rejected before reading', async () => {
  picker.mockResolvedValue([picked({size: MAX_EVIDENCE_BYTES + 1})] as never);
  await expect(selectEvidenceDocument()).rejects.toMatchObject({code: 'too_large'});
  expect(blob.fs.read).not.toHaveBeenCalled();
});

test('unknown or understated metadata is bounded by actual bytes and temporary content is removed', async () => {
  picker.mockResolvedValue([picked({size: 1})] as never);
  const file = await selectEvidenceDocument();
  actualBytes = MAX_EVIDENCE_BYTES + 1;
  await expect(stageEvidenceBounded(file!)).rejects.toMatchObject({code: 'too_large'});
  expect(blob.fs.read).toHaveBeenCalledWith(file?.uri, expect.objectContaining({length: EVIDENCE_READ_CHUNK_BYTES, encoding: 'ascii'}));
  expect(writtenBytes).toBeLessThanOrEqual(MAX_EVIDENCE_BYTES);
  expect(blob.fs.unlink).toHaveBeenCalledWith(expect.stringMatching(/^\/private\/cache\/school-evidence-.*\.tmp$/));
});

test('copies actual bytes in bounded chunks and removes the private temporary file after upload', async () => {
  picker.mockResolvedValue([picked({size: null})] as never);
  const file = await selectEvidenceDocument();
  actualBytes = EVIDENCE_READ_CHUNK_BYTES + 7;
  const staged = await stageEvidenceBounded(file!);
  expect(staged.byteLength).toBe(actualBytes);
  expect(writtenBytes).toBe(actualBytes);
  expect(blob.fs.read.mock.calls.every(([, options]) => options?.length === EVIDENCE_READ_CHUNK_BYTES)).toBe(true);
  await cleanupStagedEvidence(staged);
  expect(blob.fs.unlink).toHaveBeenCalledWith(staged.path);
});

test('empty and inaccessible provider files do not produce a staged upload', async () => {
  picker.mockResolvedValue([picked()] as never);
  const file = await selectEvidenceDocument();
  actualBytes = 0;
  await expect(stageEvidenceBounded(file!)).rejects.toMatchObject({code: 'empty_file'});
  actualBytes = 100;
  jest.mocked(blob.fs.read).mockRejectedValueOnce(new Error('provider access denied'));
  await expect(stageEvidenceBounded(file!)).rejects.toBeInstanceOf(EvidenceFileError);
  expect(blob.fs.unlink).toHaveBeenCalledTimes(2);
});

test('cancellation between bounded provider reads closes and removes the temporary file', async () => {
  picker.mockResolvedValue([picked()] as never);
  const file = await selectEvidenceDocument();
  const controller = new AbortController();
  jest.mocked(blob.fs.read).mockImplementationOnce(async () => {controller.abort();return [65,66,67] as never;});
  await expect(stageEvidenceBounded(file!, controller.signal)).rejects.toMatchObject({code: 'cancelled_upload'});
  expect(writer.write).not.toHaveBeenCalled();
  expect(writer.close).toHaveBeenCalledTimes(1);
  expect(blob.fs.unlink).toHaveBeenCalledTimes(1);
});

test('actual content exactly at the limit is accepted and open access is released once', async () => {
  picker.mockResolvedValue([picked({size: null})] as never);
  const file = await selectEvidenceDocument();
  actualBytes = MAX_EVIDENCE_BYTES;
  const staged = await stageEvidenceBounded(file!);
  expect(staged.byteLength).toBe(MAX_EVIDENCE_BYTES);
  expect(writtenBytes).toBe(MAX_EVIDENCE_BYTES);
  await cleanupStagedEvidence(staged);
  await file!.dispose();
  await file!.dispose();
  expect(releaseSecureAccess).toHaveBeenCalledTimes(1);
});

test('startup recovery removes only abandoned evidence temp names from the app cache', async () => {
  jest.mocked(blob.fs.ls).mockResolvedValue(['school-evidence-old-123.tmp', 'profile-photo.png', '../school-evidence-escape.tmp'] as never);
  await cleanupAbandonedEvidenceFiles();
  expect(blob.fs.unlink).toHaveBeenCalledTimes(1);
  expect(blob.fs.unlink).toHaveBeenCalledWith('/private/cache/school-evidence-old-123.tmp');
});
