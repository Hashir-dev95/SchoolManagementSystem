import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { Alert, Text } from 'react-native';
import Screen from '../src/screens/superAdmin/CustodyPolicyManagementScreen';
import { custodyPolicyService } from '../src/services/admin/custodyPolicyService';
import { ApiError } from '../src/services/api/apiClient';
import type { PolicyBranch } from '../src/services/admin/custodyPolicyService';

let mockAuth = {
  user: { id: 'admin-a', role: 'super_admin' },
  accessToken: 'token-a',
  logout: jest.fn().mockResolvedValue(undefined),
};
jest.mock('../src/context/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (fn: () => void | (() => void)) => {
    const ReactModule = jest.requireActual('react');
    ReactModule.useEffect(fn, [fn]);
  },
}));
jest.mock('../src/services/admin/custodyPolicyService', () => ({
  custodyPolicyService: {
    capabilities: jest.fn(),
    list: jest.fn(),
    detail: jest.fn(),
    prepare: jest.fn(),
    action: jest.fn(),
  },
}));

const api = custodyPolicyService as jest.Mocked<typeof custodyPolicyService>;
const branch: PolicyBranch = {
  id: 'branch-a',
  name: 'Synthetic branch',
  code: 'SYN',
  actions: ['prepare', 'read', 'approve', 'activate'],
};
const otherBranch: PolicyBranch = {
  id: 'branch-b',
  name: 'Other synthetic branch',
  code: 'OTH',
  actions: ['read'],
};
const policy = {
  id: 'policy-a',
  branchId: 'branch-a',
  policyId: 'policy-a',
  revision: 1,
  status: 'draft' as const,
  configuration: { separationOfDuties: 'required' as const, validityDays: 30 },
  createdBy: 'creator-a',
  approvedBy: null,
  approvedAt: null,
  activatedBy: null,
  activatedAt: null,
  approvalReference: null,
};
const history = [
  {
    revision: 1,
    actorId: 'creator-a',
    action: 'draft_created',
    reason: 'Synthetic preparation',
    at: '2026-01-01T00:00:00.000Z',
  },
];
const row = { success: true as const, data: [policy] };
const detail = { success: true as const, data: { ...policy, history } };
let tree: Renderer.ReactTestRenderer;
const output = () => JSON.stringify(tree.toJSON());
const press = async (label: string) =>
  act(async () => {
    const node = tree.root.findAll(
      x =>
        (x.props.accessibilityLabel === label ||
          x.findAllByType(Text).some(y => y.props.children === label)) &&
        typeof x.props.onPress === 'function',
    )[0];
    expect(node).toBeDefined();
    node!.props.onPress();
  });
const input = async (label: string, value: string) =>
  act(async () =>
    tree.root
      .findByProps({ accessibilityLabel: label })
      .props.onChangeText(value),
  );
async function settle() {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}
async function mount() {
  await act(async () => {
    tree = Renderer.create(<Screen />);
  });
  await settle();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth = {
    user: { id: 'admin-a', role: 'super_admin' },
    accessToken: 'token-a',
    logout: jest.fn().mockResolvedValue(undefined),
  };
  api.capabilities.mockResolvedValue({
    success: true,
    data: { branches: [branch] },
  });
  api.list.mockResolvedValue(row);
  api.detail.mockResolvedValue(detail);
  api.prepare.mockResolvedValue({ success: true, data: policy });
  api.action.mockResolvedValue({
    success: true,
    data: { ...policy, status: 'pending_approval' },
  });
});
afterEach(async () => {
  if (tree) await act(async () => tree.unmount());
});

test('authorized Branch selection lists policy revisions and detail history', async () => {
  api.capabilities.mockResolvedValue({
    success: true,
    data: { branches: [branch, otherBranch] },
  });
  await mount();
  expect(output()).toContain('Synthetic branch');
  expect(api.list).toHaveBeenCalledWith('token-a', 'branch-a');
  expect(output()).toContain('No active policy is configured.');
  expect(output()).toContain('draft');
  await press('Open policy revision 1');
  await settle();
  expect(api.detail).toHaveBeenCalledWith('token-a', 'branch-a', 'policy-a');
  expect(output()).toContain('Lifecycle history');
  expect(output()).toContain('Submit for approval');
  await press('Branch Other synthetic branch');
  await settle();
  expect(api.list).toHaveBeenLastCalledWith('token-a', 'branch-b');
  expect(output()).not.toContain('Lifecycle history');
});

test('preparation sends only supported configuration and refreshes the Branch list', async () => {
  api.list.mockResolvedValue({ success: true, data: [] });
  await mount();
  await input('Validity days', '45');
  await input('Policy reason', 'Synthetic preparation reason');
  await press('Save draft');
  await settle();
  expect(api.prepare).toHaveBeenCalledWith('token-a', {
    branchId: 'branch-a',
    configuration: { separationOfDuties: 'required', validityDays: 45 },
    reason: 'Synthetic preparation reason',
  });
  expect(api.list).toHaveBeenCalledTimes(2);
});

test('draft submission requires prepare capability and confirmation', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await mount();
  await press('Open policy revision 1');
  await settle();
  await input('Submission reason', 'Synthetic submission reason');
  await press('Submit for approval');
  expect(alert).toHaveBeenCalledTimes(1);
  await act(async () => alert.mock.calls[0][2]![1].onPress!());
  await settle();
  expect(api.action).toHaveBeenCalledWith('token-a', 'policy-a', 'submit', {
    branchId: 'branch-a',
    expectedRevision: 1,
    reason: 'Synthetic submission reason',
  });
  alert.mockRestore();
});

test('approval rejects a missing school reference and confirms an entered reference', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  api.list.mockResolvedValue({
    success: true,
    data: [{ ...policy, status: 'pending_approval' }],
  });
  api.detail.mockResolvedValue({
    success: true,
    data: { ...policy, status: 'pending_approval', history },
  });
  await mount();
  await press('Open policy revision 1');
  await settle();
  await input('Approval reason', 'Synthetic approval reason');
  await press('Approve policy');
  expect(alert).not.toHaveBeenCalled();
  expect(api.action).not.toHaveBeenCalled();
  await input('School approval reference', 'SCHOOL-REF-123');
  await press('Approve policy');
  expect(alert).toHaveBeenCalledTimes(1);
  await act(async () => alert.mock.calls[0][2]![1].onPress!());
  await settle();
  expect(api.action).toHaveBeenCalledWith('token-a', 'policy-a', 'approve', {
    branchId: 'branch-a',
    expectedRevision: 1,
    reason: 'Synthetic approval reason',
    approvalReference: 'SCHOOL-REF-123',
  });
  alert.mockRestore();
});

test('only independently authorized activation is offered for an approved policy', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  api.capabilities.mockResolvedValue({
    success: true,
    data: { branches: [{ ...branch, actions: ['read', 'activate'] }] },
  });
  api.list.mockResolvedValue({
    success: true,
    data: [{ ...policy, status: 'approved' }],
  });
  api.detail.mockResolvedValue({
    success: true,
    data: { ...policy, status: 'approved', history },
  });
  await mount();
  await press('Open policy revision 1');
  await settle();
  expect(output()).toContain('Activate policy');
  expect(output()).not.toContain('Approve policy');
  await input('Activation reason', 'Independent synthetic activation reason');
  await press('Activate policy');
  expect(alert).toHaveBeenCalledTimes(1);
  expect(alert.mock.calls[0][1]).toContain(
    'does not verify custody or authorize student release',
  );
  await act(async () => alert.mock.calls[0][2]![1].onPress!());
  await settle();
  expect(api.action).toHaveBeenCalledWith('token-a', 'policy-a', 'activate', {
    branchId: 'branch-a',
    expectedRevision: 1,
    reason: 'Independent synthetic activation reason',
  });
  alert.mockRestore();
});

test('missing read authority, forbidden scope and concealed policy fail closed', async () => {
  api.capabilities.mockResolvedValue({
    success: true,
    data: { branches: [{ ...branch, actions: ['prepare'] }] },
  });
  api.list.mockRejectedValue(new ApiError(403, 'private backend detail'));
  await mount();
  expect(api.list).not.toHaveBeenCalled();
  expect(output()).not.toContain('private backend detail');
  expect(output()).toContain('Prepare policy draft');

  api.capabilities.mockResolvedValue({
    success: true,
    data: { branches: [branch] },
  });
  api.list.mockResolvedValue(row);
  await act(async () => tree.unmount());
  await mount();
  api.detail.mockRejectedValueOnce(
    new ApiError(404, 'concealed foreign policy'),
  );
  await press('Open policy revision 1');
  await settle();
  expect(output()).not.toContain('concealed foreign policy');
  expect(output()).not.toContain('Lifecycle history');
});

test('revision conflict refreshes authoritative list and selected detail', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  api.list.mockResolvedValue({
    success: true,
    data: [{ ...policy, status: 'approved' }],
  });
  api.detail.mockResolvedValue({
    success: true,
    data: { ...policy, status: 'approved', history },
  });
  await mount();
  await press('Open policy revision 1');
  await settle();
  await input('Activation reason', 'Synthetic activation after stale revision');
  api.action.mockRejectedValueOnce(
    new ApiError(409, 'private conflict detail'),
  );
  await press('Activate policy');
  await act(async () => alert.mock.calls[0][2]![1].onPress!());
  await settle();
  expect(api.action).toHaveBeenCalledWith('token-a', 'policy-a', 'activate', {
    branchId: 'branch-a',
    expectedRevision: 1,
    reason: 'Synthetic activation after stale revision',
  });
  expect(api.list).toHaveBeenCalledTimes(2);
  expect(api.detail).toHaveBeenCalledTimes(2);
  expect(output()).toContain(
    'Policy revision changed. Refresh before continuing.',
  );
  alert.mockRestore();
});

test('duplicate confirmation callbacks cannot create duplicate lifecycle actions', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  let resolveAction!: (value: { success: true; data: typeof policy }) => void;
  api.action.mockReturnValueOnce(
    new Promise(resolve => {
      resolveAction = resolve;
    }),
  );
  await mount();
  await press('Open policy revision 1');
  await settle();
  await input('Submission reason', 'Synthetic submission once only');
  await press('Submit for approval');
  const confirm = alert.mock.calls[0][2]![1].onPress!;
  await act(async () => {
    confirm();
    confirm();
  });
  expect(api.action).toHaveBeenCalledTimes(1);
  await act(async () => resolveAction({ success: true, data: policy }));
  await settle();
  alert.mockRestore();
});

test('late policy response after account change cannot expose prior account data', async () => {
  let resolveList!: (value: typeof row) => void;
  api.list.mockReturnValueOnce(
    new Promise(resolve => {
      resolveList = resolve;
    }),
  );
  await mount();
  mockAuth = {
    user: { id: 'admin-b', role: 'super_admin' },
    accessToken: 'token-b',
    logout: jest.fn().mockResolvedValue(undefined),
  };
  await act(async () => tree.update(<Screen />));
  await settle();
  await act(async () =>
    resolveList({
      success: true,
      data: [{ ...policy, id: 'private-old-policy' }],
    }),
  );
  expect(output()).not.toContain('private-old-policy');
  expect(api.capabilities).toHaveBeenLastCalledWith('token-b');
});
