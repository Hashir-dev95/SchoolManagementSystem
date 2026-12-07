import { apiClient } from '../api/apiClient';

export type EarlyExitPolicyAction = 'prepare' | 'read' | 'approve' | 'activate';
export type EarlyExitPolicyStatus = 'draft' | 'pending_approval' | 'approved' | 'active' | 'withdrawn';
export type EarlyExitPolicyConfiguration = {
  separationOfDuties: 'required';
  authority: 'administrative_only';
};
export type EarlyExitPolicyBranch = { id: string; name: string; code: string; actions: EarlyExitPolicyAction[] };
export type EarlyExitPolicyRevision = {
  id: string; branchId: string; policyId: string; revision: number;
  scope: 'early_exit_administrative_decisions'; status: EarlyExitPolicyStatus;
  configuration: EarlyExitPolicyConfiguration; configurationDigest: string;
  createdBy: string; approvedBy: string | null; approvedAt: string | null;
  activatedBy: string | null; activatedAt: string | null;
  schoolAuthorizationBindingAvailable: boolean;
};
export type EarlyExitPolicyDetail = EarlyExitPolicyRevision & {
  history: { revision: number; actorId: string; action: string; reason: string; at: string }[];
};
type Envelope<T> = { success: true; data: T };
const root = '/admin/early-exit-policies';
const config: EarlyExitPolicyConfiguration = { separationOfDuties: 'required', authority: 'administrative_only' };
export const earlyExitPolicyService = {
  capabilities: (token: string) => apiClient.request<Envelope<{ branches: EarlyExitPolicyBranch[] }>>(`${root}/capabilities`, { token }),
  list: (token: string, branchId: string) => apiClient.request<Envelope<EarlyExitPolicyRevision[]>>(`${root}?branchId=${encodeURIComponent(branchId)}`, { token }),
  detail: (token: string, branchId: string, policyId: string) => apiClient.request<Envelope<EarlyExitPolicyDetail>>(`${root}/${encodeURIComponent(policyId)}?branchId=${encodeURIComponent(branchId)}`, { token }),
  prepare: (token: string, input: { branchId: string; reason: string }) => apiClient.request<Envelope<EarlyExitPolicyRevision>>(root, { token, method: 'POST', body: { ...input, configuration: config } }),
  action: (token: string, policyId: string, action: 'submit' | 'withdraw' | 'approve' | 'activate', input: { branchId: string; expectedRevision: number; reason: string }) => apiClient.request<Envelope<EarlyExitPolicyRevision>>(`${root}/${encodeURIComponent(policyId)}/actions/${action}`, { token, method: 'POST', body: input }),
};
