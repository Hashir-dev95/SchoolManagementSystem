import {Platform} from 'react-native';
import {errorCodes, isErrorWithCode, pick, releaseSecureAccess} from '@react-native-documents/picker';
import ReactNativeBlobUtil, {getUUID, type ReactNativeBlobUtilWriteStream} from 'react-native-blob-util';

export const MAX_EVIDENCE_BYTES = 10_000_000;
export const EVIDENCE_READ_CHUNK_BYTES = 64 * 1024;
const allowedTypes = ['application/pdf', 'image/png', 'image/jpeg'] as const;
export type EvidenceContentType = typeof allowedTypes[number];
export type EvidenceFileErrorCode = 'cancelled' | 'unsupported_type' | 'empty_file' | 'too_large' | 'metadata_unavailable' | 'inaccessible' | 'cancelled_upload';

export class EvidenceFileError extends Error {
  constructor(readonly code: EvidenceFileErrorCode, message: string) {
    super(message);
    this.name = 'EvidenceFileError';
  }
}

export type SelectedEvidenceFile = Readonly<{
  selectionId: string;
  uri: string;
  contentType: EvidenceContentType;
  reportedSize: number | null;
  displayType: 'PDF' | 'PNG' | 'JPEG';
  dispose: () => Promise<void>;
}>;

export type StagedEvidenceFile = Readonly<{path: string; byteLength: number; sha256: string}>;

/** Remove only this feature's abandoned app-cache temp files, for recovery after process termination. */
export async function cleanupAbandonedEvidenceFiles(): Promise<void> {
  const directory = ReactNativeBlobUtil.fs.dirs.CacheDir;
  try {
    const entries = await ReactNativeBlobUtil.fs.ls(directory);
    await Promise.all(entries.filter(name => /^school-evidence-[a-z0-9-]+\.tmp$/i.test(name))
      .map(name => ReactNativeBlobUtil.fs.unlink(`${directory}/${name}`).catch(() => undefined)));
  } catch {
    // Cleanup is best effort; the cache remains app-private and runtime paths clean up in finally blocks.
  }
}

function resolveType(name: string | null, mime: string | null, requested: boolean): EvidenceContentType {
  if (!requested) throw new EvidenceFileError('unsupported_type', 'Choose a PDF, PNG or JPEG document.');
  const ext = name?.toLowerCase().split('.').pop();
  const fromExtension = ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : null;
  const normalizedMime = mime?.toLowerCase().split(';')[0].trim();
  const fromMime = normalizedMime === 'image/jpg' ? 'image/jpeg' : allowedTypes.find(value => value === normalizedMime) ?? null;
  if (normalizedMime && !fromMime && normalizedMime !== 'application/octet-stream' && normalizedMime !== 'binary/octet-stream') {
    throw new EvidenceFileError('unsupported_type', 'Choose a PDF, PNG or JPEG document.');
  }
  if (fromExtension && fromMime && fromExtension !== fromMime) {
    throw new EvidenceFileError('unsupported_type', 'The selected document type is inconsistent. Choose a PDF, PNG or JPEG document.');
  }
  const result = fromMime ?? fromExtension;
  if (!result) throw new EvidenceFileError('unsupported_type', 'Choose a PDF, PNG or JPEG document.');
  return result;
}

export async function selectEvidenceDocument(): Promise<SelectedEvidenceFile | null> {
  let response: Awaited<ReturnType<typeof pick>>;
  try {
    response = await pick({mode: 'open', requestLongTermAccess: false, allowMultiSelection: false, allowVirtualFiles: false, type: [...allowedTypes]});
  } catch (error) {
    if (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED) return null;
    throw new EvidenceFileError('inaccessible', 'The selected document could not be accessed.');
  }
  const file = response[0];
  if (!file) {
    throw new EvidenceFileError('inaccessible', 'The selected document could not be accessed.');
  }
  try {
    if (!file.uri || file.error || file.isVirtual) {
      throw new EvidenceFileError('inaccessible', 'The selected document could not be accessed.');
    }
    const contentType = resolveType(file.name, file.type ?? file.nativeType, file.hasRequestedType);
    const size = file.size;
    if (size !== null && (!Number.isFinite(size) || size < 0)) {
      throw new EvidenceFileError('metadata_unavailable', 'The selected document metadata is unavailable.');
    }
    if (size !== null && size > MAX_EVIDENCE_BYTES) {
      throw new EvidenceFileError('too_large', 'Choose a document up to 10 MB.');
    }
    const displayType = contentType === 'application/pdf' ? 'PDF' : contentType === 'image/png' ? 'PNG' : 'JPEG';
    let disposed = false;
    return {
      selectionId: getUUID(), uri: file.uri, contentType, reportedSize: size, displayType,
      dispose: async () => {
        if (disposed) return;
        disposed = true;
        if (Platform.OS === 'ios') await releaseSecureAccess([file.uri]);
      },
    };
  } catch (error) {
    if (Platform.OS === 'ios') await releaseSecureAccess([file.uri]).catch(() => undefined);
    throw error;
  }
}

/** Copy through fixed-size native reads into app-private cache; never trust picker size for the byte cap. */
export async function stageEvidenceBounded(file: SelectedEvidenceFile, signal?: AbortSignal): Promise<StagedEvidenceFile> {
  const path = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/school-evidence-${getUUID()}.tmp`;
  let writer: ReactNativeBlobUtilWriteStream | undefined;
  let written = 0;
  let closed = false;
  const ensureActive = () => {
    if (signal?.aborted) throw new EvidenceFileError('cancelled_upload', 'Evidence upload was cancelled.');
  };
  try {
    if (file.reportedSize !== null && file.reportedSize > MAX_EVIDENCE_BYTES) {
      throw new EvidenceFileError('too_large', 'Choose a document up to 10 MB.');
    }
    ensureActive();
    writer = await ReactNativeBlobUtil.fs.writeStream(path, {encoding: 'ascii', append: false});
    while (true) {
      ensureActive();
      const chunk = await ReactNativeBlobUtil.fs.read(file.uri, {position: written, length: EVIDENCE_READ_CHUNK_BYTES, encoding: 'ascii'});
      ensureActive();
      if (!Array.isArray(chunk)) throw new EvidenceFileError('inaccessible', 'The selected document could not be read.');
      if (chunk.length === 0) break;
      if (written + chunk.length > MAX_EVIDENCE_BYTES) throw new EvidenceFileError('too_large', 'Choose a document up to 10 MB.');
      await writer.write(chunk);
      written += chunk.length;
    }
    if (written === 0) throw new EvidenceFileError('empty_file', 'The selected document is empty.');
    ensureActive();
    await writer.close();
    closed = true;
    ensureActive();
    const sha256 = await ReactNativeBlobUtil.fs.hash(path, 'sha256');
    ensureActive();
    return {path, byteLength: written, sha256};
  } catch (error) {
    if (writer && !closed) await writer.close().catch(() => undefined);
    await ReactNativeBlobUtil.fs.unlink(path).catch(() => undefined);
    if (error instanceof EvidenceFileError) throw error;
    throw new EvidenceFileError('inaccessible', 'The selected document could not be accessed.');
  }
}

export async function cleanupStagedEvidence(file: StagedEvidenceFile): Promise<void> {
  await ReactNativeBlobUtil.fs.unlink(file.path).catch(() => undefined);
}
