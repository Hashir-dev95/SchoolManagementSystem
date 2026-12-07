import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { Text, TouchableOpacity } from 'react-native';
import Screen from '../src/screens/superAdmin/EarlyExitPolicyManagementScreen';
import { Button } from '../src/components/hiraDashboard';
import { ApiError } from '../src/services/api/apiClient';
import { earlyExitPolicyService, type EarlyExitPolicyBranch } from '../src/services/admin/earlyExitPolicyService';

let mockAuth: { user: { id: string; role: string } | null; accessToken: string | null; logout: jest.Mock };
jest.mock('../src/context/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (effect: () => void | (() => void)) => {
    const ReactModule = jest.requireActual('react');
    ReactModule.useEffect(effect, [effect]);
  },
}));
jest.mock('../src/services/admin/earlyExitPolicyService', () => ({
  earlyExitPolicyService: { capabilities: jest.fn(), list: jest.fn(), detail: jest.fn(), prepare: jest.fn(), action: jest.fn() },
}));

const service = earlyExitPolicyService as jest.Mocked<typeof earlyExitPolicyService>;
const branch: EarlyExitPolicyBranch = { id: 'branch-a', name: 'Synthetic Branch', code: 'SYN', actions: ['prepare', 'read', 'approve', 'activate'] };
const draft = {
  id: 'revision-a', branchId: 'branch-a', policyId: 'policy-a', revision: 1,
  scope: 'early_exit_administrative_decisions' as const, status: 'draft' as const,
  configuration: { separationOfDuties: 'required' as const, authority: 'administrative_only' as const },
  configurationDigest: 'a'.repeat(64), createdBy: 'creator-a', approvedBy: null,
  approvedAt: null, activatedBy: null, activatedAt: null,
  schoolAuthorizationBindingAvailable: false,
};
const detail = { ...draft, status: 'pending_approval' as const, history: [{ revision: 1, actorId: 'creator-a', action: 'draft_created', reason: 'synthetic reason', at: '2026-12-01T00:00:00.000Z' }] };
let tree: Renderer.ReactTestRenderer;
const output = () => JSON.stringify(tree.toJSON());
const labels = () => tree.root.findAllByType(Text).map(item => JSON.stringify(item.props.children));
const button = (title: string) => tree.root.findAllByType(Button).find(item => item.props.title === title)!;
beforeEach(() => {
  jest.clearAllMocks();
  mockAuth = { user: { id: 'admin-a', role: 'super_admin' }, accessToken: 'token-a', logout: jest.fn().mockResolvedValue(undefined) };
  service.capabilities.mockResolvedValue({ data: { branches: [branch] }, success: true });
  service.list.mockResolvedValue({ data: [draft], success: true });
  service.detail.mockResolvedValue({ data: detail, success: true });
  service.prepare.mockResolvedValue({ data: draft, success: true });
  service.action.mockResolvedValue({ data: draft, success: true });
});
afterEach(async () => { if (tree) await act(async () => tree.unmount()); });

test('loads only explicitly granted Branches and clearly separates policy administration from release authority', async () => {
  await act(async () => { tree = Renderer.create(<Screen />); await new Promise(resolve => setImmediate(resolve)); });
  expect(service.capabilities).toHaveBeenCalledWith('token-a');
  expect(service.list).toHaveBeenCalledWith('token-a', 'branch-a');
  expect(output()).toContain('administrative decisions only');
  expect(output()).toContain('School-specific departure criteria are not configured here.');
  expect(output()).not.toContain('SYNTHETIC-SCHOOL-AUTH-REF');
});

test('trusted binding availability is required before the approve action is enabled', async () => {
  await act(async () => { tree = Renderer.create(<Screen />); await new Promise(resolve => setImmediate(resolve)); });
  await act(async () => tree.root.findAllByType(TouchableOpacity)[0]!.props.onPress());
  await act(async () => { await Promise.resolve(); });
  const approve = button('Approve policy revision');
  expect(approve.props.disabled).toBe(true);
  expect(output()).toContain('Trusted school authorization binding');
  expect(output()).toContain('unavailable');
});

test('Branch switching loads the new Branch and ignores an older in-flight list response', async () => {
  let resolveFirst!: (value: { data: typeof draft[]; success: true }) => void;
  let resolveSecond!: (value: { data: typeof draft[]; success: true }) => void;
  const firstList = new Promise<{ data: typeof draft[]; success: true }>(resolve => { resolveFirst = resolve; });
  const secondList = new Promise<{ data: typeof draft[]; success: true }>(resolve => { resolveSecond = resolve; });
  const branchB: EarlyExitPolicyBranch = { id: 'branch-b', name: 'Second Synthetic Branch', code: 'SYN2', actions: ['read'] };
  service.capabilities.mockResolvedValue({ data: { branches: [branch, branchB] }, success: true });
  service.list.mockImplementation(async (_token, branchId) => branchId === 'branch-a'
    ? firstList
    : secondList);
  await act(async () => { tree = Renderer.create(<Screen />); await new Promise(resolve => setImmediate(resolve)); });
  const secondTab = tree.root.findAll(item => item.props.accessibilityRole === 'tab').find(item => item.props.accessibilityLabel === 'Second Synthetic Branch · SYN2')!;
  await act(async () => { secondTab.props.onPress(); await new Promise(resolve => setImmediate(resolve)); });
  expect(service.list).toHaveBeenCalledWith('token-a', 'branch-b');
  await act(async () => { resolveSecond({ data: [{ ...draft, id: 'revision-b', revision: 2, branchId: 'branch-b' }], success: true }); await Promise.resolve(); });
  expect(labels().some(value => value.includes('Revision') && value.includes('2'))).toBe(true);
  resolveFirst({ data: [draft], success: true });
  await act(async () => { await new Promise(resolve => setImmediate(resolve)); });
  expect(output()).toContain('Second Synthetic Branch');
  expect(labels().some(value => value.includes('Revision') && value.includes('2'))).toBe(true);
  expect(labels().some(value => value.includes('Revision') && value.includes('1'))).toBe(false);
});

test('401 clears management state and invokes the existing logout lifecycle', async () => {
  service.capabilities.mockRejectedValueOnce(new ApiError(401, 'private error'));
  await act(async () => { tree = Renderer.create(<Screen />); });
  await act(async () => { await Promise.resolve(); });
  expect(mockAuth.logout).toHaveBeenCalledTimes(1);
  expect(output()).not.toContain('private error');
});
