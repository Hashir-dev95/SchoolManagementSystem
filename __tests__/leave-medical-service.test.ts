import { apiClient } from '../src/services/api/apiClient';
import { leaveMedicalService as service } from '../src/services/parent/leaveMedicalService';
jest.mock('../src/services/api/apiClient', () => ({
  apiClient: {
    request: jest.fn(),
    requestFile: jest.fn(),
    downloadPrivate: jest.fn(),
  },
}));
const api = jest.mocked(apiClient);
beforeEach(() => {
  jest.resetAllMocks();
  api.request.mockResolvedValue({
    data: { revision: 0, items: [], prior: [] },
  });
  api.requestFile.mockResolvedValue({
    data: { evidenceId: 'evidence', status: 'available' },
  });
});
test('medical list and reviewer metadata use exact canonical authenticated routes', async () => {
  await service.list('token', 'student', 'leave');
  await service.reviewer('principal-token', 'approval');
  expect(api.request.mock.calls).toEqual([
    [
      '/parent/me/children/student/leave-applications/leave/medical',
      { token: 'token' },
    ],
    [
      '/principal/parent-leave-reviews/approval/medical',
      { token: 'principal-token' },
    ],
  ]);
});
test('raw upload uses the private staged path, content type and upload idempotency header contract', async () => {
  const signal = new AbortController().signal,
    onProgress = jest.fn();
  await service.upload(
    'token',
    'student',
    'leave',
    'application/pdf',
    { path: '/private/temporary', byteLength: 120, sha256: 'synthetic' },
    'operation',
    signal,
    onProgress,
  );
  expect(api.requestFile).toHaveBeenCalledWith(
    '/parent/me/children/student/leave-applications/leave/medical',
    {
      token: 'token',
      path: '/private/temporary',
      contentType: 'application/pdf',
      idempotencyKey: 'operation',
      signal,
      onProgress,
    },
  );
  expect(api.request).not.toHaveBeenCalled();
});
test('revisioned association is separate from upload and sends only the typed operation payload', async () => {
  const body = {
    evidenceId: 'evidence',
    expectedRevision: 2,
    applicationRevision: 4,
    clientOperationId: 'association-operation',
  };
  await service.associate('token', 'student', 'leave', body);
  expect(api.request).toHaveBeenCalledWith(
    '/parent/me/children/student/leave-applications/leave/medical/associations',
    { token: 'token', method: 'POST', body },
  );
  expect(api.requestFile).not.toHaveBeenCalled();
});
test('Principal retrieval uses authenticated private bounded download without a public URL', async () => {
  const signal = new AbortController().signal;
  await service.download('token', 'approval', 'evidence', signal);
  expect(api.downloadPrivate).toHaveBeenCalledWith(
    '/principal/parent-leave-reviews/approval/medical/evidence',
    { token: 'token', signal },
  );
});
