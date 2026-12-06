import { apiClient } from '../api/apiClient';

export type PolicyAction = 'prepare' | 'read' | 'approve' | 'activate';
export type PolicyConfiguration = {
  separationOfDuties: 'required' | 'not_configured';
  validityDays: number | null;
};
export type PolicyBranch = {
  id: string;
  name: string;
  code: string;
  actions: PolicyAction[];
};
export type PolicyCapabilities = { branches: PolicyBranch[] };
export type PolicyState =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'active'
  | 'withdrawn';
export interface PolicyRevision {
  id: string;
  branchId: string;
  policyId: string;
  revision: number;
  status: PolicyState;
  configuration: PolicyConfiguration;
  createdBy: string;
  approvedBy: string | null;
  approvedAt: string | null;
  activatedBy: string | null;
  activatedAt: string | null;
  approvalReference: string | null;
}
export interface PolicyHistory {
  revision: number;
  actorId: string;
  action: string;
  reason: string;
  at: string;
}
export interface PolicyDetail extends PolicyRevision {
  history: PolicyHistory[];
}
type Envelope<T> = { success: true; data: T };
const root = '/admin/custody-policies';
export const custodyPolicyService = {
  capabilities: (token: string) =>
    apiClient.request<Envelope<PolicyCapabilities>>(`${root}/capabilities`, {
      token,
    }),
  list: (token: string, branchId: string) =>
    apiClient.request<Envelope<PolicyRevision[]>>(
      `${root}?branchId=${encodeURIComponent(branchId)}`,
      { token },
    ),
  detail: (token: string, branchId: string, policyId: string) =>
    apiClient.request<Envelope<PolicyDetail>>(
      `${root}/${encodeURIComponent(policyId)}?branchId=${encodeURIComponent(
        branchId,
      )}`,
      { token },
    ),
  prepare: (
    token: string,
    input: {
      branchId: string;
      configuration: PolicyConfiguration;
      reason: string;
    },
  ) =>
    apiClient.request<Envelope<PolicyRevision>>(root, {
      token,
      method: 'POST',
      body: input,
    }),
  action: (
    token: string,
    policyId: string,
    action: 'submit' | 'withdraw' | 'approve' | 'activate',
    input: {
      branchId: string;
      expectedRevision: number;
      reason: string;
      approvalReference?: string;
    },
  ) =>
    apiClient.request<Envelope<PolicyRevision>>(
      `${root}/${encodeURIComponent(policyId)}/actions/${action}`,
      { token, method: 'POST', body: input },
    ),
};
