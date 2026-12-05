import {apiClient} from '../api/apiClient';

export type VerifierScope = 'student_custody' | 'collector_identity';
export type GrantAction = 'issue' | 'read' | 'revoke';
export interface GrantCategory {scope: VerifierScope; actions: GrantAction[]}
export interface GrantBranch {id: string; name: string; code: string; categories: GrantCategory[]}
export interface GrantCapabilities {maxValidityDays: number; branches: GrantBranch[]}
export interface EligiblePrincipal {id: string; name: string}
export interface VerifierGrant {
  id: string; userId: string; principalName: string | null; branchId: string; scope: VerifierScope;
  revision: number; status: 'active' | 'revoked'; validFrom: string; validUntil: string;
  createdBy: string; revokedBy: string | null; revokedAt: string | null;
}
export interface GrantHistoryEvent {revision: number; actorId: string; action: 'created' | 'revoked'; reason: string; at: string}
export interface VerifierGrantDetail extends VerifierGrant {history: GrantHistoryEvent[]}
type Envelope<T> = {success: true; data: T};
const root = '/admin/verifier-grants';
const selection = (branchId: string, scope: VerifierScope) => `branchId=${encodeURIComponent(branchId)}&scope=${encodeURIComponent(scope)}`;

export const verifierGrantService = {
  capabilities: (token: string) => apiClient.request<Envelope<GrantCapabilities>>(`${root}/capabilities`, {token}),
  eligiblePrincipals: (token: string, branchId: string, scope: VerifierScope, beforeId?: string) =>
    apiClient.request<Envelope<EligiblePrincipal[]>>(`${root}/eligible-principals?${selection(branchId, scope)}${beforeId ? `&beforeId=${encodeURIComponent(beforeId)}` : ''}`, {token}),
  list: (token: string, branchId: string, scope: VerifierScope, beforeId?: string) =>
    apiClient.request<Envelope<VerifierGrant[]>>(`${root}?${selection(branchId, scope)}${beforeId ? `&beforeId=${encodeURIComponent(beforeId)}` : ''}`, {token}),
  detail: (token: string, branchId: string, scope: VerifierScope, grantId: string) =>
    apiClient.request<Envelope<VerifierGrantDetail>>(`${root}/${encodeURIComponent(grantId)}?${selection(branchId, scope)}`, {token}),
  issue: (token: string, input: {branchId: string; scope: VerifierScope; targetUserId: string; requestedDays: number}) =>
    apiClient.request<Envelope<VerifierGrant>>(root, {token, method: 'POST', body: input}),
  revoke: (token: string, grantId: string, input: {branchId: string; scope: VerifierScope; expectedRevision: number; reason: string}) =>
    apiClient.request<Envelope<VerifierGrant>>(`${root}/${encodeURIComponent(grantId)}/revoke`, {token, method: 'POST', body: input}),
};
