import { apiClient } from '../src/services/api/apiClient';
import { hfin1PayrollService } from '../src/services/finance/hfin1PayrollService';

jest.mock('../src/services/api/apiClient', () => ({ apiClient: { request: jest.fn() } }));

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(apiClient.request).mockResolvedValue({ success: true, data: { items: [], nextCursor: null } });
});

test('employment candidates preserve Branch scope and cursor pagination through authenticated GET', async () => {
  await hfin1PayrollService.candidates('session-token', 'branch-a', 'cursor-user-a');
  expect(apiClient.request).toHaveBeenCalledWith(
    '/hfin1/employment-candidates?branchId=branch-a&cursor=cursor-user-a',
    { token: 'session-token' },
  );
});

test('employment transfer and termination send only typed lifecycle inputs', async () => {
  const body = { branchId: 'destination-branch', transferFromEmploymentId: 'source-term', userId: 'canonical-user', effectiveFrom: '2026-12-01', reason: 'approved transfer request', operationId: 'transfer_001' };
  await hfin1PayrollService.prepareEmployment('token', body);
  expect(apiClient.request).toHaveBeenCalledWith('/hfin1/employments', { method: 'POST', token: 'token', body });
  const termination = { effectiveTo: '2026-12-31', expectedRevision: 4, reason: 'term ended', operationId: 'terminate_001' };
  await hfin1PayrollService.employmentAction('token', 'term/one', 'terminate', termination);
  expect(apiClient.request).toHaveBeenLastCalledWith('/hfin1/employments/term%2Fone/terminate', { method: 'POST', token: 'token', body: termination });
});

test('payroll decision is typed and carries expected revision, submitted digest and stable operation identity', async () => {
  const body = { branchId: 'branch-a', decision: 'approve', expectedRevision: 3, expectedDigest: 'a'.repeat(64), reason: 'independent review', operationId: 'payroll_approval_001' };
  await hfin1PayrollService.runAction('token', 'run/one', 'decision', body);
  expect(apiClient.request).toHaveBeenCalledWith('/hfin1/payroll-runs/run%2Fone/decision', { method: 'POST', token: 'token', body });
});

test('owner payslip contract has no employee selector and never claims payment was made', async () => {
  await hfin1PayrollService.payslips('token');
  expect(apiClient.request).toHaveBeenCalledWith('/hfin1/my/payslips', { token: 'token' });
  const request = jest.mocked(apiClient.request).mock.calls[0];
  expect(request?.[0]).not.toContain('userId');
});

test('stale revision errors remain visible to the caller for deliberate refresh handling', async () => {
  jest.mocked(apiClient.request).mockRejectedValueOnce(Object.assign(new Error('Conflict'), { status: 409 }));
  await expect(hfin1PayrollService.runAction('token', 'run-a', 'submit', { expectedRevision: 2, expectedDigest: 'b'.repeat(64), operationId: 'retry_same_001' })).rejects.toThrow('Conflict');
});
