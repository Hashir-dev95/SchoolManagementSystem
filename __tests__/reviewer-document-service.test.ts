import {ApiError, cleanupAbandonedReviewerDocuments} from '../src/services/api/apiClient';
import {reviewerDocumentService} from '../src/services/custody/reviewerDocumentService';
import ReactNativeBlobUtil from 'react-native-blob-util';
import {Platform} from 'react-native';

jest.mock('../src/services/api/apiConfig', () => ({getApiBaseUrl: () => 'https://school.example.invalid/api'}));
jest.mock('react-native-blob-util', () => ({__esModule: true, default: {
  fs: {dirs: {CacheDir: '/private/cache'}, mkdir: jest.fn(), ls: jest.fn(), unlink: jest.fn(), stat: jest.fn()},
  config: jest.fn(),
}, getUUID: () => 'synthetic-uuid'}));

const native = ReactNativeBlobUtil as jest.Mocked<typeof ReactNativeBlobUtil>;
const destination = '/private/cache/school-review-documents/school-review-synthetic-uuid.tmp';
const url = 'https://school.example.invalid/api/principal/custody-records/record-a/evidence/evidence-a';
const task = (status: number, contentType = 'application/pdf', responseUrl = url) => Object.assign(Promise.resolve({
  ok: status === 200, status, url: responseUrl, headers: {'content-type': contentType}, path: () => destination,
}), {progress: jest.fn(), cancel: jest.fn().mockResolvedValue(undefined)});
beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(Platform, 'OS', {value: 'android', configurable: true});
  jest.mocked(native.fs.mkdir).mockResolvedValue(undefined as never);
  jest.mocked(native.fs.unlink).mockResolvedValue(undefined as never);
  jest.mocked(native.fs.stat).mockResolvedValue({path: destination, size: 200, type: 'file'} as never);
  jest.mocked(native.config).mockReturnValue({fetch: jest.fn().mockReturnValue(task(200))} as never);
});

test('authenticated document retrieval uses the exact record route, private cache and no redirects', async () => {
  const file = await reviewerDocumentService.download('private-token', 'student', 'record-a', 'evidence-a');
  expect(native.config).toHaveBeenCalledWith({path: destination, timeout: 120000, followRedirect: false});
  expect(jest.mocked(native.config).mock.results[0].value.fetch).toHaveBeenCalledWith('GET', url,
    {Authorization: 'Bearer private-token', Accept: 'application/pdf, image/png, image/jpeg'});
  expect(file.contentType).toBe('application/pdf');
  await file.dispose();
  expect(native.fs.unlink).toHaveBeenCalledWith(destination);
});

test('403 response, redirect and oversized body remove the private temporary file', async () => {
  jest.mocked(native.config).mockReturnValueOnce({fetch: jest.fn().mockReturnValue(task(403))} as never);
  await expect(reviewerDocumentService.download('private-token', 'student', 'record-a', 'evidence-a')).rejects.toBeInstanceOf(ApiError);
  jest.mocked(native.config).mockReturnValueOnce({fetch: jest.fn().mockReturnValue(task(200, 'application/pdf', 'https://other.invalid/document'))} as never);
  await expect(reviewerDocumentService.download('private-token', 'student', 'record-a', 'evidence-a')).rejects.toThrow('redirected');
  jest.mocked(native.fs.stat).mockResolvedValueOnce({path: destination, size: 10_000_001, type: 'file'} as never);
  await expect(reviewerDocumentService.download('private-token', 'student', 'record-a', 'evidence-a')).rejects.toThrow('safe limit');
  expect(native.fs.unlink).toHaveBeenCalledTimes(3);
});

test('cancelled retrieval and startup cleanup never keep document bytes', async () => {
  const abort = new AbortController(); abort.abort();
  await expect(reviewerDocumentService.download('private-token', 'collector', 'record-a', 'evidence-a', abort.signal)).rejects.toThrow('cancelled');
  expect(native.config).not.toHaveBeenCalled();
  jest.mocked(native.fs.ls).mockResolvedValue(['school-review-a1b2.tmp', 'other-file.tmp'] as never);
  await cleanupAbandonedReviewerDocuments();
  expect(native.fs.unlink).toHaveBeenCalledWith('/private/cache/school-review-documents/school-review-a1b2.tmp');
  expect(native.fs.unlink).not.toHaveBeenCalledWith('/private/cache/school-review-documents/other-file.tmp');
});
