import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';
import Panel from '../src/components/leave/LeaveMedicalPanel';
import { Button } from '../src/components/hiraDashboard';
import { ApiError } from '../src/services/api/apiClient';
import {
  leaveMedicalService as service,
  type LeaveMedicalPage,
} from '../src/services/parent/leaveMedicalService';
import {
  selectEvidenceDocument,
  stageEvidenceBounded,
  cleanupStagedEvidence,
  EvidenceFileError,
} from '../src/services/custody/evidenceFileService';
let mockAuth = {
  user: { id: 'parent', role: 'parent', branchId: 'branch' },
  accessToken: 'token',
  logout: jest.fn().mockResolvedValue(undefined),
};
let mockSequence = 0;
jest.mock('../src/context/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('react-native-blob-util', () => ({
  getUUID: () => 'medical-operation-' + ++mockSequence,
}));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (effect: () => void | (() => void)) => {
    const ReactModule = jest.requireActual('react');
    ReactModule.useEffect(effect, [effect]);
  },
}));
jest.mock('../src/services/parent/leaveMedicalService', () => ({
  leaveMedicalService: {
    list: jest.fn(),
    reviewer: jest.fn(),
    upload: jest.fn(),
    associate: jest.fn(),
    download: jest.fn(),
  },
}));
jest.mock('../src/services/custody/evidenceFileService', () => ({
  EvidenceFileError: jest.requireActual(
    '../src/services/custody/evidenceFileService',
  ).EvidenceFileError,
  selectEvidenceDocument: jest.fn(),
  stageEvidenceBounded: jest.fn(),
  cleanupStagedEvidence: jest.fn(),
}));
jest.mock('../src/services/custody/reviewerDocumentService', () => ({
  reviewerDocumentService: { page: jest.fn() },
}));
const api = jest.mocked(service),
  picker = jest.mocked(selectEvidenceDocument),
  stage = jest.mocked(stageEvidenceBounded);
const props = {
  studentId: 'student-a',
  applicationId: 'leave-a',
  applicationRevision: 0,
  state: 'draft',
};
const reference = {
  evidenceId: 'e'.repeat(32),
  revision: 3,
  contentType: 'application/pdf',
  byteLength: 200,
};
const empty: LeaveMedicalPage = { revision: 0, items: [], prior: [] };
let trees: Renderer.ReactTestRenderer[] = [];
async function mount() {
  let t!: Renderer.ReactTestRenderer;
  await act(async () => {
    t = Renderer.create(<Panel {...props} />);
  });
  trees.push(t);
  return t;
}
const text = (t: Renderer.ReactTestRenderer) =>
  t.root
    .findAllByType(Text)
    .map(n => React.Children.toArray(n.props.children).join(''))
    .join(' ');
const button = (t: Renderer.ReactTestRenderer, title: string) =>
  t.root.findAllByType(Button).find(n => n.props.title === title)!;
async function press(t: Renderer.ReactTestRenderer, title: string) {
  await act(async () => {
    const b = button(t, title);
    expect(b).toBeDefined();
    expect(b.props.disabled).not.toBe(true);
    await b.props.onPress();
  });
}
function deferred<T>() {
  let resolve!: (x: T) => void;
  const promise = new Promise<T>(r => {
    resolve = r;
  });
  return { promise, resolve };
}
beforeEach(() => {
  jest.clearAllMocks();
  mockSequence = 0;
  mockAuth = {
    user: { id: 'parent', role: 'parent', branchId: 'branch' },
    accessToken: 'token',
    logout: jest.fn().mockResolvedValue(undefined),
  };
  api.list.mockResolvedValue(empty);
  api.reviewer.mockResolvedValue(empty);
  picker.mockResolvedValue({
    selectionId: 'selection',
    uri: 'content://synthetic',
    contentType: 'application/pdf',
    displayType: 'PDF',
    reportedSize: 200,
    dispose: jest.fn().mockResolvedValue(undefined),
  });
  stage.mockResolvedValue({
    path: '/private/synthetic',
    byteLength: 200,
    sha256: 'a'.repeat(64),
  });
  api.upload.mockResolvedValue({
    data: { evidenceId: reference.evidenceId, status: 'available' },
  });
  api.associate.mockResolvedValue({ revision: 1 });
});
afterEach(async () => {
  await act(async () => trees.forEach(t => t.unmount()));
  trees = [];
});
test('optional evidence selection cancellation leaves upload disabled and ordinary leave independent', async () => {
  picker.mockResolvedValue(null);
  const t = await mount();
  await press(t, 'Select medical document');
  expect(button(t, 'Upload protected medical evidence').props.disabled).toBe(
    true,
  );
  expect(api.upload).not.toHaveBeenCalled();
  expect(text(t)).toContain('Ordinary leave does not require an attachment');
});
test('bounded file upload uses an independent idempotency key and association uses both revisions', async () => {
  api.list
    .mockResolvedValueOnce(empty)
    .mockResolvedValue({ revision: 1, items: [reference], prior: [] });
  const t = await mount();
  await press(t, 'Select medical document');
  await press(t, 'Upload protected medical evidence');
  expect(api.associate).not.toHaveBeenCalled();
  await press(t, 'Associate scanned medical evidence');
  expect(api.upload).toHaveBeenCalledWith(
    'token',
    'student-a',
    'leave-a',
    'application/pdf',
    expect.objectContaining({ path: '/private/synthetic' }),
    'medical-operation-1',
    expect.any(AbortSignal),
    expect.any(Function),
  );
  expect(api.associate).toHaveBeenCalledWith('token', 'student-a', 'leave-a', {
    evidenceId: reference.evidenceId,
    expectedRevision: 0,
    applicationRevision: 0,
    clientOperationId: 'medical-operation-2',
  });
  expect(cleanupStagedEvidence).toHaveBeenCalled();
  expect(button(t, 'Refresh medical documents').props.disabled).toBe(false);
});
test('uncertain upload retry keeps the content-bound operation ID', async () => {
  api.upload.mockRejectedValueOnce(new ApiError(0, 'Network unavailable'));
  const t = await mount();
  await press(t, 'Select medical document');
  await press(t, 'Upload protected medical evidence');
  await press(t, 'Upload protected medical evidence');
  expect(api.upload.mock.calls[0]![5]).toBe(api.upload.mock.calls[1]![5]);
});
test('changed file content cannot reuse an uncertain upload operation ID', async () => {
  api.upload.mockRejectedValueOnce(new ApiError(0, 'Network unavailable'));
  const t = await mount();
  await press(t, 'Select medical document');
  await press(t, 'Upload protected medical evidence');
  stage.mockResolvedValue({
    path: '/private/synthetic',
    byteLength: 200,
    sha256: 'b'.repeat(64),
  });
  await press(t, 'Upload protected medical evidence');
  expect(api.upload.mock.calls[0]![5]).not.toBe(api.upload.mock.calls[1]![5]);
});
test('503 remains unavailable and never associates fake evidence', async () => {
  api.upload.mockRejectedValue(new ApiError(503, 'Unavailable'));
  const t = await mount();
  await press(t, 'Select medical document');
  await press(t, 'Upload protected medical evidence');
  expect(text(t)).toContain('Protected medical evidence is unavailable');
  expect(button(t, 'Associate scanned medical evidence').props.disabled).toBe(
    true,
  );
  expect(api.associate).not.toHaveBeenCalled();
});
test('quarantined evidence cannot be associated', async () => {
  api.upload.mockResolvedValue({
    data: { evidenceId: reference.evidenceId, status: 'quarantined' },
  });
  const t = await mount();
  await press(t, 'Select medical document');
  await press(t, 'Upload protected medical evidence');
  expect(button(t, 'Associate scanned medical evidence').props.disabled).toBe(
    true,
  );
  expect(text(t)).toContain('Evidence is not accepted: quarantined');
});
test('duplicate upload taps result in one mutation', async () => {
  const pending = deferred<{ data: { evidenceId: string; status: string } }>();
  api.upload.mockReturnValue(pending.promise);
  const t = await mount();
  await press(t, 'Select medical document');
  await act(async () => {
    const b = button(t, 'Upload protected medical evidence');
    b.props.onPress();
    b.props.onPress();
  });
  expect(api.upload).toHaveBeenCalledTimes(1);
  await act(async () =>
    pending.resolve({
      data: { evidenceId: reference.evidenceId, status: 'available' },
    }),
  );
});
test('409 clears stale association revision until an intentional refresh', async () => {
  api.associate.mockRejectedValue(new ApiError(409, 'Conflict'));
  const t = await mount();
  await press(t, 'Select medical document');
  await press(t, 'Upload protected medical evidence');
  await press(t, 'Associate scanned medical evidence');
  expect(text(t)).toContain('Refresh before continuing');
  expect(button(t, 'Associate scanned medical evidence').props.disabled).toBe(
    true,
  );
  expect(api.associate).toHaveBeenCalledTimes(1);
});
test.each([401, 403, 404])(
  'current %s denial conceals protected metadata',
  async status => {
    api.list.mockResolvedValue({ revision: 1, items: [reference], prior: [] });
    const t = await mount();
    api.list.mockRejectedValue(new ApiError(status, 'Denied'));
    await press(t, 'Refresh medical documents');
    expect(text(t)).not.toContain('application/pdf');
    if (status === 401) expect(mockAuth.logout).toHaveBeenCalled();
  },
);
test.each(['account', 'token', 'branch', 'child', 'application'] as const)(
  'pending metadata cannot cross %s scope',
  async scope => {
    const pending = deferred<LeaveMedicalPage>();
    api.list.mockReturnValueOnce(pending.promise);
    const t = await mount();
    const next = { ...props };
    if (scope === 'account')
      mockAuth = { ...mockAuth, user: { ...mockAuth.user, id: 'other' } };
    if (scope === 'token') mockAuth = { ...mockAuth, accessToken: 'other' };
    if (scope === 'branch')
      mockAuth = { ...mockAuth, user: { ...mockAuth.user, branchId: 'other' } };
    if (scope === 'child') next.studentId = 'other-child';
    if (scope === 'application') next.applicationId = 'other-leave';
    await act(async () => t.update(<Panel {...next} />));
    await act(async () =>
      pending.resolve({ revision: 1, items: [reference], prior: [] }),
    );
    expect(text(t)).not.toContain('application/pdf');
  },
);
test('editable-cycle removal is revisioned and does not request binary deletion', async () => {
  api.list
    .mockResolvedValueOnce({ revision: 1, items: [reference], prior: [] })
    .mockResolvedValue({ ...empty, revision: 2 });
  const t = await mount();
  await press(t, 'Remove current document 1');
  expect(api.associate).toHaveBeenCalledWith('token', 'student-a', 'leave-a', {
    action: 'remove',
    evidenceId: reference.evidenceId,
    expectedRevision: 1,
    applicationRevision: 0,
    clientOperationId: 'medical-operation-1',
  });
});
test('Principal inspection uses protected download and disposes private resources on close', async () => {
  mockAuth = { ...mockAuth, user: { ...mockAuth.user, role: 'principal' } };
  api.reviewer.mockResolvedValue({
    revision: 0,
    items: [{ ...reference, contentType: 'image/png' }],
    prior: [],
  });
  const dispose = jest.fn().mockResolvedValue(undefined);
  api.download.mockResolvedValue({
    path: '/private/test.png',
    contentType: 'image/png',
    byteLength: 200,
    dispose,
  });
  let t!: Renderer.ReactTestRenderer;
  await act(async () => {
    t = Renderer.create(<Panel approvalId="approval-a" />);
  });
  trees.push(t);
  await press(t, 'Inspect medical supporting document 1');
  expect(api.download).toHaveBeenCalledWith(
    'token',
    'approval-a',
    reference.evidenceId,
    expect.any(AbortSignal),
  );
  await press(t, 'Close medical document');
  expect(dispose).toHaveBeenCalled();
  expect(
    t.root
      .findAllByType(Button)
      .some(n => /approve|release/i.test(n.props.title)),
  ).toBe(false);
});

test('invalid local document feedback uses the canonical bounded file validator', async () => {
  picker.mockRejectedValue(
    new EvidenceFileError(
      'unsupported_type',
      'Choose a PDF, PNG or JPEG document.',
    ),
  );
  const t = await mount();
  await press(t, 'Select medical document');
  expect(text(t)).toContain('Choose a PDF, PNG or JPEG document.');
  expect(api.upload).not.toHaveBeenCalled();
});
test('late picker selection is disposed after an account change', async () => {
  const pending =
    deferred<Awaited<ReturnType<typeof selectEvidenceDocument>>>();
  picker.mockReturnValue(pending.promise);
  const t = await mount();
  await act(async () => {
    button(t, 'Select medical document').props.onPress();
  });
  mockAuth = { ...mockAuth, user: { ...mockAuth.user, id: 'other-account' } };
  await act(async () => t.update(<Panel {...props} />));
  const dispose = jest.fn().mockResolvedValue(undefined);
  await act(async () =>
    pending.resolve({
      selectionId: 'late-selection',
      uri: 'content://synthetic',
      contentType: 'application/pdf',
      displayType: 'PDF',
      reportedSize: 200,
      dispose,
    }),
  );
  expect(dispose).toHaveBeenCalled();
  expect(text(t)).not.toContain('PDF selected');
});
