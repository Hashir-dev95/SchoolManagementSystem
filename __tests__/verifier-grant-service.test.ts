import {apiClient} from '../src/services/api/apiClient';
import {verifierGrantService} from '../src/services/admin/verifierGrantService';

jest.mock('../src/services/api/apiClient', () => ({apiClient: {request: jest.fn()}}));
const request = apiClient.request as jest.Mock;
beforeEach(() => {request.mockReset().mockResolvedValue({success: true, data: []});});

test('typed reads use only the canonical scoped verifier-grant routes', async () => {
  await verifierGrantService.capabilities('token');
  await verifierGrantService.eligiblePrincipals('token', 'branch', 'student_custody', 'cursor');
  await verifierGrantService.list('token', 'branch', 'collector_identity', 'cursor');
  await verifierGrantService.detail('token', 'branch', 'student_custody', 'grant');
  expect(request.mock.calls.map(call => call[0])).toEqual([
    '/admin/verifier-grants/capabilities',
    '/admin/verifier-grants/eligible-principals?branchId=branch&scope=student_custody&beforeId=cursor',
    '/admin/verifier-grants?branchId=branch&scope=collector_identity&beforeId=cursor',
    '/admin/verifier-grants/grant?branchId=branch&scope=student_custody',
  ]);
  expect(request.mock.calls.every(call => call[1].token === 'token')).toBe(true);
});

test('issue and revoke send only canonical payloads with the current expected revision', async () => {
  const issue = {branchId: 'branch', scope: 'student_custody' as const, targetUserId: 'principal', requestedDays: 7};
  const revoke = {branchId: 'branch', scope: 'student_custody' as const, expectedRevision: 3, reason: 'Synthetic revocation'};
  await verifierGrantService.issue('token', issue);
  await verifierGrantService.revoke('token', 'grant', revoke);
  expect(request.mock.calls).toEqual([
    ['/admin/verifier-grants', {token: 'token', method: 'POST', body: issue}],
    ['/admin/verifier-grants/grant/revoke', {token: 'token', method: 'POST', body: revoke}],
  ]);
});
