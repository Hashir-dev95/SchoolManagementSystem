import {ApiError, apiClient} from '../api/apiClient';
import {pickupOperationId} from '../parent/pickupAuthorizationService';
import type {StagedEvidenceFile} from './evidenceFileService';

export type CustodyState = 'draft'|'submitted'|'changes_requested'|'review_completed'|'withdrawn'|'revoked'|'invalidated';
export type EvidenceType = 'application/pdf'|'image/png'|'image/jpeg';
export type EvidenceSummary = Readonly<{evidenceId: string; revision: number; contentType: EvidenceType; byteLength: number; attachedAt: string}>;
export type HistoryEntry = Readonly<{revision: number; action: string; state: CustodyState; reason: string; at: string}>;
export type CustodyRecord = Readonly<{id: string; branchId: string; studentId: string; enrollmentId: string; academicPeriodId: string; classId: string; sectionId: string; state: CustodyState; revision: number; summary: string; createdAt: string; updatedAt: string; evidence: readonly EvidenceSummary[]}>;
export type CollectorRecord = CustodyRecord & Readonly<{pickupPersonId: string; pickupAuthorizationId: string; submissionCycle: number}>;
export type RecordDetail<T extends CustodyRecord = CustodyRecord> = Readonly<{record: T; history: readonly HistoryEntry[]}>;
export type VerificationEntry = Readonly<{id:string; recordId:string; branchId:string; studentId:string; enrollmentId:string; recordRevision:number; revision:number; action:'decision'|'revoked'|'invalidated'; outcome:'verified'|'not_verified'|null; policyRevision:number; reason:string; reviewerId:string; evidence:readonly Readonly<{evidenceId:string;revision:number}>[]; at:string; validUntil:string|null}>;
export type VerificationDetail = Readonly<{recordId:string; recordRevision:number; status:'verified'|'not_verified'|'revoked'|'invalidated'|'expired'|'evidence_unavailable'|null; actions:readonly ('decision'|'revoked'|'invalidated')[]; history:readonly VerificationEntry[]}>;
export type CollectorIdentityVerificationEntry = Readonly<{id:string; recordId:string; recordRevision:number; identityRevision:number; revision:number; action:'decision'|'revoked'|'invalidated'; outcome:'verified'|'not_verified'|null; policyRevision:number; reason:string; reviewerId:string; evidence:readonly Readonly<{evidenceId:string;revision:number}>[]; at:string; validUntil:string|null}>;
export type CollectorIdentityVerificationDetail = Readonly<{recordId:string; recordRevision:number; identityRevision:number; status:'verified'|'not_verified'|'revoked'|'invalidated'|'expired'|'evidence_unavailable'|null; actions:readonly ('decision'|'revoked'|'invalidated')[]; history:readonly CollectorIdentityVerificationEntry[]}>;
export type FormalVerificationDetail = VerificationDetail|CollectorIdentityVerificationDetail;
export type RecordPage<T extends CustodyRecord = CustodyRecord> = Readonly<{items: readonly T[]; nextCursor: string|null}>;
export type EvidenceDto = Readonly<{evidenceId: string; domain: 'custody'; purpose: 'verification'; status: 'intent'|'quarantined'|'available'|'failed'|'deletion_pending'|'deleted'; contentType: EvidenceType|null; byteLength: number|null; revision: number; createdAt: string; updatedAt: string}>;
export type RecordKind = 'student'|'collector';
export type AdminAction = 'request_changes'|'complete_review'|'revoke'|'invalidate';
export function custodyStateLabel(state: CustodyState) {
  if (state === 'review_completed') return 'Administrative review completed';
  if (state === 'submitted') return 'Submitted for administrative review';
  return state.replaceAll('_', ' ');
}

const call = async <T>(token: string, path: string, method: 'GET'|'POST'|'PATCH' = 'GET', body?: unknown) => {
  const response = await apiClient.request<{success: boolean; data: T}>(path, {token, method, ...(body === undefined ? {} : {body})});
  if (!response.success || response.data === undefined) throw new Error('The server did not confirm this custody operation.');
  return response.data;
};
const parentStudentPath = (studentId: string, enrollmentId: string) => `/parent/me/children/${encodeURIComponent(studentId)}/custody-records?enrollmentId=${encodeURIComponent(enrollmentId)}`;
const parentCollectorPath = (authorizationId: string) => `/parent/me/pickup-authorizations/${encodeURIComponent(authorizationId)}/collector-verification-records`;
const principalPath = (kind: RecordKind, scopeId?: string, enrollmentId?: string) => kind === 'student'
  ? `/principal/custody-records?studentId=${encodeURIComponent(scopeId ?? '')}&enrollmentId=${encodeURIComponent(enrollmentId ?? '')}`
  : `/principal/collector-verification-records?authorizationId=${encodeURIComponent(scopeId ?? '')}`;
const withPage = (path: string, cursor?: string|null) => `${path}${path.includes('?') ? '&' : '?'}limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
const op = () => pickupOperationId();

export const custodyRecordService = {
  operationId: op,
  parentStudent: {
    list: (token: string, studentId: string, enrollmentId: string, cursor?: string|null) => call<RecordPage>(token, withPage(parentStudentPath(studentId, enrollmentId), cursor)),
    detail: (token: string, studentId: string, recordId: string) => call<RecordDetail>(token, `/parent/me/children/${encodeURIComponent(studentId)}/custody-records/${encodeURIComponent(recordId)}`),
    create: (token: string, studentId: string, enrollmentId: string, summary: string, operationId = op()) => call<CustodyRecord>(token, `/parent/me/children/${encodeURIComponent(studentId)}/custody-records`, 'POST', {enrollmentId, summary, operationId}),
    edit: (token: string, studentId: string, recordId: string, revision: number, summary: string, operationId = op()) => call<CustodyRecord>(token, `/parent/me/children/${encodeURIComponent(studentId)}/custody-records/${encodeURIComponent(recordId)}`, 'PATCH', {expectedRevision: revision, operationId, summary, reason: 'Parent draft update'}),
    action: (token: string, studentId: string, recordId: string, action: 'submit'|'withdraw', revision: number, operationId = op()) => call<CustodyRecord>(token, `/parent/me/children/${encodeURIComponent(studentId)}/custody-records/${encodeURIComponent(recordId)}/actions/${action}`, 'POST', {expectedRevision: revision, operationId, reason: action === 'submit' ? 'Parent submitted for administrative review' : 'Parent withdrew the request'}),
  },
  parentCollector: {
    list: (token: string, authorizationId: string, cursor?: string|null) => call<RecordPage<CollectorRecord>>(token, withPage(parentCollectorPath(authorizationId), cursor)),
    detail: (token: string, authorizationId: string, recordId: string) => call<RecordDetail<CollectorRecord>>(token, `${parentCollectorPath(authorizationId)}/${encodeURIComponent(recordId)}`),
    create: (token: string, authorizationId: string, summary: string, operationId = op()) => call<CollectorRecord>(token, parentCollectorPath(authorizationId), 'POST', {summary, operationId}),
    edit: (token: string, authorizationId: string, recordId: string, revision: number, summary: string, operationId = op()) => call<CollectorRecord>(token, `${parentCollectorPath(authorizationId)}/${encodeURIComponent(recordId)}`, 'PATCH', {expectedRevision: revision, operationId, summary, reason: 'Parent draft update'}),
    action: (token: string, authorizationId: string, recordId: string, action: 'submit'|'withdraw', revision: number, operationId = op()) => call<CollectorRecord>(token, `${parentCollectorPath(authorizationId)}/${encodeURIComponent(recordId)}/actions/${action}`, 'POST', {expectedRevision: revision, operationId, reason: action === 'submit' ? 'Parent submitted for administrative review' : 'Parent withdrew the request'}),
  },
  principal: {
    list: (token: string, kind: RecordKind, scopeId: string, enrollmentId?: string, cursor?: string|null) => call<RecordPage<CustodyRecord|CollectorRecord>>(token, withPage(principalPath(kind, scopeId, enrollmentId), cursor)),
    detail: (token: string, kind: RecordKind, recordId: string) => call<RecordDetail<CustodyRecord|CollectorRecord>>(token, `${kind === 'student' ? '/principal/custody-records' : '/principal/collector-verification-records'}/${encodeURIComponent(recordId)}`),
    action: (token: string, kind: RecordKind, recordId: string, action: AdminAction, revision: number, reason: string, operationId = op()) => call<CustodyRecord|CollectorRecord>(token, `${kind === 'student' ? '/principal/custody-records' : '/principal/collector-verification-records'}/${encodeURIComponent(recordId)}/actions/${action}`, 'POST', {expectedRevision: revision, operationId, reason}),
    verification: (token: string, kind: RecordKind, recordId: string) => call<FormalVerificationDetail>(token, `/principal/${kind === 'student' ? 'custody-records' : 'collector-verification-records'}/${encodeURIComponent(recordId)}/verification`),
    decideVerification: (token: string, kind: RecordKind, recordId: string, expectedRecordRevision: number, action: 'decision'|'revoked'|'invalidated', reason: string, outcome?: 'verified'|'not_verified', operationId = op()) => call<VerificationEntry|CollectorIdentityVerificationEntry>(token, `/principal/${kind === 'student' ? 'custody-records' : 'collector-verification-records'}/${encodeURIComponent(recordId)}/verification`, 'POST', {expectedRecordRevision, operationId, action, ...(outcome ? {outcome} : {}), reason}),
  },
  uploadEvidence: async (token: string, kind: RecordKind, scopeId: string, recordId: string, contentType: EvidenceType, bytes: ArrayBuffer|Blob, operationId = op()) => {
    const byteLength = bytes instanceof ArrayBuffer ? bytes.byteLength : bytes.size;
    if (byteLength < 1 || byteLength > 10_000_000) throw new ApiError(400, 'Choose a file up to 10 MB.');
    const base = kind === 'student' ? `/parent/me/children/${encodeURIComponent(scopeId)}/custody-records` : `${parentCollectorPath(scopeId)}`;
    const result = await apiClient.request<{success: boolean; data: EvidenceDto}>(`${base}/${encodeURIComponent(recordId)}/evidence`, {method: 'POST', token, body: bytes, rawBody: true, headers: {'Content-Type': contentType, 'Idempotency-Key': operationId}});
    if (!result.success || !result.data) throw new Error('The server did not confirm evidence upload.');
    return result.data;
  },
  uploadEvidenceFile: async (token: string, kind: RecordKind, scopeId: string, recordId: string, contentType: EvidenceType, file: StagedEvidenceFile, operationId: string, options: {signal?: AbortSignal; onProgress?: (sent: number, total: number) => void} = {}) => {
    if (file.byteLength < 1 || file.byteLength > 10_000_000) throw new ApiError(400, 'Choose a file up to 10 MB.');
    const base = kind === 'student' ? `/parent/me/children/${encodeURIComponent(scopeId)}/custody-records` : parentCollectorPath(scopeId);
    const result = await apiClient.requestFile<{success: boolean; data?: EvidenceDto}>(`${base}/${encodeURIComponent(recordId)}/evidence`, {
      token, path: file.path, contentType, idempotencyKey: operationId, ...options,
    });
    if (!result.success || !result.data) throw new Error('The server did not confirm evidence upload.');
    return result.data;
  },
  associateEvidence: (token: string, kind: RecordKind, scopeId: string, recordId: string, evidenceId: string, revision: number, operationId = op()) => {
    const base = kind === 'student' ? `/parent/me/children/${encodeURIComponent(scopeId)}/custody-records` : parentCollectorPath(scopeId);
    return call<CustodyRecord|CollectorRecord>(token, `${base}/${encodeURIComponent(recordId)}/evidence-associations`, 'POST', {evidenceId, expectedRevision: revision, operationId});
  },
};

export function custodyErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Your session ended. Sign in again to continue.';
    if (error.status === 403) return 'This action is not available for your current school permissions.';
    if (error.status === 404) return 'This record is unavailable in the current scope.';
    if (error.status === 409) return 'The record changed. Refresh it and review before trying again.';
    if (error.status === 503) return 'Protected evidence services are currently unavailable. Draft records remain available where permitted.';
    if (error.status === 400) return 'Some information is invalid. Review the fields and try again.';
  }
  return 'The request could not be completed. Check your connection and retry.';
}
