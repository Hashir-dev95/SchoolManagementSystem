import React from 'react';
import Renderer, {act} from 'react-test-renderer';
import {Alert} from 'react-native';
import Screen, {grantStatus} from '../src/screens/superAdmin/VerifierManagementScreen';
import {ApiError} from '../src/services/api/apiClient';
import {verifierGrantService, type GrantBranch} from '../src/services/admin/verifierGrantService';

let mockAuth = {user: {id: 'admin', role: 'super_admin'}, accessToken: 'token'};
let mockFocused = true;
jest.mock('../src/context/AuthContext', () => ({useAuth: () => mockAuth}));
jest.mock('@react-navigation/native', () => ({useIsFocused: () => mockFocused}));
jest.mock('../src/services/admin/verifierGrantService', () => ({verifierGrantService: {
  capabilities: jest.fn(), eligiblePrincipals: jest.fn(), list: jest.fn(), detail: jest.fn(), issue: jest.fn(), revoke: jest.fn(),
}}));
const service = verifierGrantService as jest.Mocked<typeof verifierGrantService>;
const branch: GrantBranch = {id: 'branch-one', name: 'Test Branch', code: 'TST', categories: [{scope: 'student_custody', actions: ['issue', 'read', 'revoke']}]};
const grant = {id: 'grant-one', userId: 'principal-one', principalName: 'Synthetic Principal', branchId: branch.id,
  scope: 'student_custody' as const, revision: 1, status: 'active' as const,
  validFrom: '2026-01-01T00:00:00.000Z', validUntil: '2099-01-01T00:00:00.000Z', createdBy: 'admin', revokedBy: null, revokedAt: null};
let tree: Renderer.ReactTestRenderer;
const output = () => JSON.stringify(tree.toJSON());
const button = (label: string) => tree.root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0]!;
async function mount() { await act(async () => {tree = Renderer.create(<Screen />);}); }
beforeEach(() => {
  jest.clearAllMocks(); mockFocused = true; mockAuth = {user: {id: 'admin', role: 'super_admin'}, accessToken: 'token'};
  service.capabilities.mockResolvedValue({success: true, data: {maxValidityDays: 30, branches: [branch]}});
  service.eligiblePrincipals.mockResolvedValue({success: true, data: [{id: 'principal-one', name: 'Synthetic Principal'}]});
  service.list.mockResolvedValue({success: true, data: [grant]});
  service.detail.mockResolvedValue({success: true, data: {...grant, history: [{revision: 1, actorId: 'admin', action: 'created', reason: 'Synthetic grant', at: grant.validFrom}]}});
  service.issue.mockResolvedValue({success: true, data: grant});
  service.revoke.mockResolvedValue({success: true, data: {...grant, status: 'revoked', revision: 2}});
});
afterEach(async () => {if (tree) await act(async () => tree.unmount());});

test('authorized Branch/category, principal and active grant appear with non-operational language', async () => {
  await mount();
  expect(output()).toContain('Synthetic Principal');
  expect(output()).toContain('Active');
  expect(output()).toContain('never authorizes pickup or student release');
  expect(service.list).toHaveBeenCalledWith('token', branch.id, 'student_custody');
  expect(grantStatus({...grant, validUntil: '2020-01-01T00:00:00.000Z'})).toBe('Expired');
  expect(grantStatus({...grant, status: 'revoked'})).toBe('Revoked');
});

test('issue reviews server-authorized target and duration and blocks duplicate confirmation', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await mount();
  await act(async () => button('Select Principal Synthetic Principal').props.onPress());
  await act(async () => tree.root.findByProps({accessibilityLabel: 'Validity in days'}).props.onChangeText('31'));
  await act(async () => button('Review and issue').props.onPress());
  expect(alert).not.toHaveBeenCalled();
  await act(async () => tree.root.findByProps({accessibilityLabel: 'Validity in days'}).props.onChangeText('7'));
  await act(async () => button('Review and issue').props.onPress());
  expect(alert).toHaveBeenCalledTimes(1);
  const confirm = alert.mock.calls[0][2]![1].onPress!;
  await act(async () => {confirm(); confirm();});
  expect(service.issue).toHaveBeenCalledTimes(1);
  expect(service.issue).toHaveBeenCalledWith('token', {branchId: branch.id, scope: 'student_custody', targetUserId: 'principal-one', requestedDays: 7});
  alert.mockRestore();
});

test('revoke requires reason and confirmation, then uses current business revision', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await mount();
  await act(async () => button('Open grant for Synthetic Principal').props.onPress());
  expect(output()).toContain('Synthetic grant');
  await act(async () => tree.root.findByProps({accessibilityLabel: 'Revocation reason'}).props.onChangeText('Valid synthetic reason'));
  await act(async () => button('Revoke grant').props.onPress());
  expect(alert).toHaveBeenCalledTimes(1);
  await act(async () => alert.mock.calls[0][2]![1].onPress!());
  expect(service.revoke).toHaveBeenCalledWith('token', grant.id,
    {branchId: branch.id, scope: 'student_custody', expectedRevision: 1, reason: 'Valid synthetic reason'});
  alert.mockRestore();
});

test('conflict conceals stale detail and requests a fresh list', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  service.revoke.mockRejectedValue(new ApiError(409, 'conflict'));
  await mount();
  await act(async () => button('Open grant for Synthetic Principal').props.onPress());
  await act(async () => tree.root.findByProps({accessibilityLabel: 'Revocation reason'}).props.onChangeText('Valid synthetic reason'));
  await act(async () => button('Revoke grant').props.onPress());
  await act(async () => alert.mock.calls[0][2]![1].onPress!());
  expect(output()).toContain('This grant changed');
  expect(output()).not.toContain('Grant detail');
  expect(service.list).toHaveBeenCalledTimes(2);
  alert.mockRestore();
});

test('Branch switch and account switch discard stale protected responses', async () => {
  let resolveOld!: (value: {success: true; data: typeof grant[]}) => void;
  const pending = new Promise<{success: true; data: typeof grant[]}>(resolve => {resolveOld = resolve;});
  const other = {...branch, id: 'branch-two', name: 'Other Branch'};
  service.capabilities.mockResolvedValue({success: true, data: {maxValidityDays: 30, branches: [branch, other]}});
  service.list.mockImplementation((_token, selected) => selected === branch.id ? pending : Promise.resolve({success: true, data: []}));
  await mount();
  await act(async () => button('Select Other Branch').props.onPress());
  expect(service.list).toHaveBeenCalledWith('token', other.id, 'student_custody');
  expect(button('Open grant for Synthetic Principal')).toBeUndefined();
  await act(async () => resolveOld({success: true, data: [grant]}));
  expect(button('Open grant for Synthetic Principal')).toBeUndefined();
  mockAuth = {user: {id: 'next-admin', role: 'super_admin'}, accessToken: 'next-token'};
  service.capabilities.mockRejectedValue(new ApiError(403, 'denied'));
  await act(async () => tree.update(<Screen />));
  expect(output()).not.toContain('Other Branch');
  expect(output()).toContain('not permitted');
});
