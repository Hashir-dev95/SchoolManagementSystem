import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { getUUID } from 'react-native-blob-util';
import { TextInput } from 'react-native';
import Screen from '../src/screens/gate/GateFoundationScreen';
import History from '../src/components/gate/GateEventHistory';
import { Button } from '../src/components/hiraDashboard';
import { gateEventService as service } from '../src/services/gate/gateEventService';
import { ApiError } from '../src/services/api/apiClient';
let mockAuth: {
  user: { id: string; role: string; branchId: string } | null;
  accessToken: string | null;
  logout: jest.Mock;
};
jest.mock('../src/context/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (effect: () => void | (() => void)) => {
    const R = jest.requireActual('react');
    R.useEffect(effect, [effect]);
  },
}));
jest.mock('../src/services/gate/gateEventService', () => ({
  gateEventService: {
    assignments: jest.fn(),
    students: jest.fn(),
    record: jest.fn(),
    parent: jest.fn(),
    principal: jest.fn(),
    history: jest.fn(),
  },
}));
const api = service as jest.Mocked<typeof service>;
const a = {
    gateId: 'gate',
    assignmentId: 'assignment',
    name: 'Synthetic Gate',
  },
  student = {
    studentId: 'student',
    enrollmentId: 'enrollment',
    name: 'Synthetic Child',
  },
  event = {
    id: 'event',
    ...student,
    type: 'entry_observed' as const,
    recordedAt: '2026-12-01T09:00:00Z',
    correctsEventId: null,
  };
let tree: Renderer.ReactTestRenderer;
const output = () => JSON.stringify(tree.toJSON());
const button = (title: string) =>
  tree.root.findAllByType(Button).find(b => b.props.title === title)!;
async function press(title: string) {
  await act(async () => {
    const b = button(title);
    expect(b).toBeDefined();
    expect(b.props.disabled).not.toBe(true);
    await b.props.onPress();
  });
}
beforeEach(() => {
  jest.clearAllMocks();
  let sequence = 0;
  (getUUID as jest.Mock).mockImplementation(
    () => 'gate-operation-' + String(++sequence),
  );
  mockAuth = {
    user: { id: 'staff', role: 'gate_staff', branchId: 'branch' },
    accessToken: 'token',
    logout: jest.fn().mockResolvedValue(undefined),
  };
  api.assignments.mockResolvedValue({ assignments: [a] });
  api.students.mockResolvedValue({ students: [student] });
  api.record.mockResolvedValue(event);
  api.history.mockResolvedValue({ items: [], physicalReleaseAllowed: false });
  api.parent.mockResolvedValue({
    items: [],
    lastConfirmedEvent: null,
    physicalReleaseAllowed: false,
  });
  api.principal.mockResolvedValue({
    items: [event],
    physicalReleaseAllowed: false,
  });
});
afterEach(async () => {
  if (tree) await act(async () => tree.unmount());
});
async function ready() {
  await act(async () => {
    tree = Renderer.create(<Screen />);
  });
  await press('Use Synthetic Gate');
  await press('Select Synthetic Child');
}
test('server assignments and canonical roster supply the exact entry request and explicit confirmation', async () => {
  await ready();
  expect(api.record).not.toHaveBeenCalled();
  await press('Confirm observed entry');
  expect(api.record).toHaveBeenCalledWith(
    'token',
    a,
    expect.objectContaining({
      studentId: 'student',
      enrollmentId: 'enrollment',
      type: 'entry_observed',
      clientOperationId: expect.any(String),
    }),
  );
  expect(output()).toContain('Current location remains unknown');
  expect(output()).toContain('Gate checkout and QR/OTP remain unavailable');
});
test('uncertain retry retains the original operation and duplicate taps are fenced', async () => {
  await ready();
  api.record.mockRejectedValueOnce(new Error('timeout'));
  await press('Confirm observed entry');
  await press('Confirm observed entry');
  expect(api.record.mock.calls[0]).toEqual(api.record.mock.calls[1]);
});
test('correction is a separate command referencing the original immutable event', async () => {
  await ready();
  await press('Confirm observed entry');
  await act(async () =>
    tree.root
      .findByType(TextInput)
      .props.onChangeText('Synthetic correction reason'),
  );
  await press('Retract mistaken observation');
  expect(api.record.mock.calls[1][2]).toEqual(
    expect.objectContaining({
      type: 'entry_retracted',
      correctsEventId: 'event',
      reason: 'Synthetic correction reason',
    }),
  );
  expect(api.record.mock.calls[0][2].clientOperationId).not.toBe(
    api.record.mock.calls[1][2].clientOperationId,
  );
});
test.each([401, 403, 404])(
  'current %s conceals Gate roster and 401 clears the session',
  async status => {
    await ready();
    api.record.mockRejectedValueOnce(new ApiError(status, 'private denial'));
    await press('Confirm observed entry');
    expect(output()).not.toContain('Synthetic Child');
    expect(output()).not.toContain('private denial');
    expect(mockAuth.logout).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
  },
);
test('Parent Unknown state and authenticated child-scoped read use the existing context', async () => {
  mockAuth.user = { id: 'parent', role: 'parent', branchId: 'branch' };
  await act(async () => {
    tree = Renderer.create(
      <History studentId="student" enrollmentId="enrollment" />,
    );
  });
  expect(api.parent).toHaveBeenCalledWith('token', 'student');
  expect(output()).toContain('Unknown');
});
test('child switch fences previous delayed data and current denial clears prior private history', async () => {
  mockAuth.user = { id: 'parent', role: 'parent', branchId: 'branch' };
  let resolve!: (value: {
    items: (typeof event)[];
    lastConfirmedEvent: typeof event;
    physicalReleaseAllowed: false;
  }) => void;
  api.parent.mockReturnValueOnce(
    new Promise(done => {
      resolve = done;
    }),
  );
  await act(async () => {
    tree = Renderer.create(<History studentId="old" enrollmentId="old" />);
  });
  await act(async () =>
    tree.update(<History studentId="new" enrollmentId="new" />),
  );
  await act(async () =>
    resolve({
      items: [event],
      lastConfirmedEvent: event,
      physicalReleaseAllowed: false,
    }),
  );
  expect(output()).not.toContain('Last confirmed entry:');
  expect(output()).not.toContain('Entry observed');
  expect(output()).toContain('Unknown');
  api.parent.mockRejectedValueOnce(new ApiError(403, 'private'));
  await press('Refresh Gate observations');
  expect(output()).toContain('unavailable');
  expect(output()).not.toContain('Synthetic Child');
});
test('Principal uses the existing scoped safety API and never displays operational permission', async () => {
  mockAuth.user = { id: 'principal', role: 'principal', branchId: 'branch' };
  await act(async () => {
    tree = Renderer.create(<History />);
  });
  expect(api.principal).toHaveBeenCalledWith('token');
  expect(output()).toContain('Entry observed');
  expect(output()).toContain('Current physical location is unknown');
});

test('duplicate simultaneous confirmations make one request', async () => {
  await ready();
  let resolve!: (value: typeof event) => void;
  api.record.mockReturnValueOnce(
    new Promise(done => {
      resolve = done;
    }),
  );
  await act(async () => {
    button('Confirm observed entry').props.onPress();
    button('Confirm observed entry').props.onPress();
  });
  expect(api.record).toHaveBeenCalledTimes(1);
  await act(async () => resolve(event));
});
test.each(['account', 'token', 'branch', 'logout'])(
  '%s change ignores old protected data and old denials',
  async kind => {
    mockAuth.user = { id: 'parent', role: 'parent', branchId: 'branch' };
    let reject!: (error: Error) => void;
    api.parent.mockReturnValueOnce(
      new Promise((_done, fail) => {
        reject = fail;
      }),
    );
    await act(async () => {
      tree = Renderer.create(
        <History studentId="student" enrollmentId="enrollment" />,
      );
    });
    if (kind === 'account')
      mockAuth.user = { ...mockAuth.user!, id: 'another' };
    if (kind === 'token') mockAuth.accessToken = 'new-token';
    if (kind === 'branch')
      mockAuth.user = { ...mockAuth.user!, branchId: 'another-branch' };
    if (kind === 'logout') {
      mockAuth.user = null;
      mockAuth.accessToken = null;
    }
    await act(async () =>
      tree.update(<History studentId="student" enrollmentId="enrollment" />),
    );
    await act(async () => reject(new ApiError(401, 'old private denial')));
    expect(mockAuth.logout).not.toHaveBeenCalled();
    expect(output()).not.toContain('old private denial');
    expect(output()).not.toContain('Last confirmed entry:');
  },
);
