import { apiClient } from '../src/services/api/apiClient';
import { custodyPolicyService } from '../src/services/admin/custodyPolicyService';
jest.mock('../src/services/api/apiClient', () => ({
  apiClient: { request: jest.fn() },
}));
const request = apiClient.request as jest.Mock;
beforeEach(() =>
  request.mockReset().mockResolvedValue({ success: true, data: [] }),
);
test('typed custody policy methods use canonical authenticated API contracts', async () => {
  const configuration = {
    separationOfDuties: 'required' as const,
    validityDays: 30,
  };
  await custodyPolicyService.capabilities('t');
  await custodyPolicyService.list('t', 'b');
  await custodyPolicyService.detail('t', 'b', 'p');
  await custodyPolicyService.prepare('t', {
    branchId: 'b',
    configuration,
    reason: 'Synthetic policy preparation',
  });
  await custodyPolicyService.action('t', 'p', 'approve', {
    branchId: 'b',
    expectedRevision: 4,
    reason: 'Synthetic approval decision',
    approvalReference: 'SCHOOL-REF',
  });
  await custodyPolicyService.action('t', 'p', 'activate', {
    branchId: 'b',
    expectedRevision: 4,
    reason: 'Independent activation decision',
  });
  expect(request.mock.calls.map(c => [c[0], c[1].method, c[1].body])).toEqual([
    ['/admin/custody-policies/capabilities', undefined, undefined],
    ['/admin/custody-policies?branchId=b', undefined, undefined],
    ['/admin/custody-policies/p?branchId=b', undefined, undefined],
    [
      '/admin/custody-policies',
      'POST',
      { branchId: 'b', configuration, reason: 'Synthetic policy preparation' },
    ],
    [
      '/admin/custody-policies/p/actions/approve',
      'POST',
      {
        branchId: 'b',
        expectedRevision: 4,
        reason: 'Synthetic approval decision',
        approvalReference: 'SCHOOL-REF',
      },
    ],
    [
      '/admin/custody-policies/p/actions/activate',
      'POST',
      {
        branchId: 'b',
        expectedRevision: 4,
        reason: 'Independent activation decision',
      },
    ],
  ]);
  expect(request.mock.calls.every(c => c[1].token === 't')).toBe(true);
});
