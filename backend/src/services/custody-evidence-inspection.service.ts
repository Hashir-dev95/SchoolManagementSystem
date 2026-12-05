import {CustodyEvidenceAccessAudit} from '../models/custodyEvidenceAccessAudit';
import {ProtectedEvidence} from '../models/protectedEvidence';
import {StudentCustodyRecordEvidence} from '../models/studentCustodyRecord';
import {CollectorVerificationRecordEvidence} from '../models/collectorVerificationRecord';
import {studentCustodyRecordService} from './student-custody-record.service';
import {collectorVerificationRecordService} from './collector-verification-record.service';
import {protectedEvidenceRuntime} from './protected-evidence-runtime';
import type {EvidenceActor, EvidenceAuthorizationRequest} from './protected-evidence.service';

export type InspectionKind = 'student' | 'collector';
export class EvidenceInspectionError extends Error {
  constructor(readonly code: 'denied' | 'unavailable' | 'service_unavailable') { super(code); }
}
const deny = (code: EvidenceInspectionError['code']): never => { throw new EvidenceInspectionError(code); };
const oid = /^[a-f\d]{24}$/i;
const evidencePattern = /^[a-f0-9]{32}$/;

function configured(actorId: string, branchId: string, kind: InspectionKind) {
  const raw = process.env.CUSTODY_EVIDENCE_INSPECTION_AUTHORITY_JSON;
  if (!raw || raw.length > 32_000) return false;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length > 500) return false;
    const rows = parsed.map(value => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
      const row = value as Record<string, unknown>;
      if (Object.keys(row).sort().join(',') !== 'branchId,collectorVerification,principalUserId,studentCustody' ||
        typeof row.principalUserId !== 'string' || !oid.test(row.principalUserId) ||
        typeof row.branchId !== 'string' || !oid.test(row.branchId) ||
        typeof row.studentCustody !== 'boolean' || typeof row.collectorVerification !== 'boolean') throw new Error();
      return row;
    });
    if (new Set(rows.map(row => `${String(row.principalUserId).toLowerCase()}:${String(row.branchId).toLowerCase()}`)).size !== rows.length) return false;
    return rows.some(row => String(row.principalUserId).toLowerCase() === actorId.toLowerCase() &&
      String(row.branchId).toLowerCase() === branchId.toLowerCase() &&
      row[kind === 'student' ? 'studentCustody' : 'collectorVerification'] === true);
  } catch { return false; }
}

function retentionDays() {
  const raw = process.env.CUSTODY_EVIDENCE_ACCESS_AUDIT_RETENTION_DAYS;
  if (!raw || !/^[1-9]\d{0,4}$/.test(raw) || Number(raw) > 36500) deny('service_unavailable');
  return Number(raw);
}
function evidenceExpiry(createdAt: Date, policyRef: string) {
  const configuredRef = process.env.CUSTODY_EVIDENCE_RETENTION_POLICY_REF;
  const raw = process.env.CUSTODY_EVIDENCE_RETENTION_DAYS;
  if (!configuredRef || configuredRef !== policyRef || !raw || !/^[1-9]\d{0,4}$/.test(raw) || Number(raw) > 36500) deny('service_unavailable');
  return createdAt.getTime() + Number(raw) * 86_400_000;
}

export async function recordEvidenceAccess(input: {requestId: string; actor: EvidenceActor; kind: InspectionKind; recordId: string; evidenceId: string; outcome: 'authorized_attempt' | 'response_finished' | 'connection_closed' | 'denied' | 'unavailable'}) {
  const now = new Date();
  await CustodyEvidenceAccessAudit.create({requestId: input.requestId, actorId: input.actor.userId, branchId: input.actor.branchId,
    recordId: input.recordId, evidenceId: input.evidenceId, kind: input.kind, outcome: input.outcome,
    at: now, expiresAt: new Date(now.getTime() + retentionDays() * 86_400_000)});
}

export async function inspectCustodyEvidence(input: {requestId: string; actor: EvidenceActor; kind: InspectionKind; recordId: string; evidenceId: string}) {
  if (!oid.test(input.recordId) || !evidencePattern.test(input.evidenceId)) deny('unavailable');
  if (!protectedEvidenceRuntime) throw new EvidenceInspectionError('service_unavailable');
  const authorize = async (request: EvidenceAuthorizationRequest) => {
    if (request.action !== 'read' || request.domain !== 'custody' || request.purpose !== 'verification' ||
      request.ownerType !== 'student' || request.resourceId !== input.recordId || request.actorId !== input.actor.userId ||
      request.branchId !== input.actor.branchId || !configured(input.actor.userId, input.actor.branchId, input.kind)) return false;
    try {
      const detail = input.kind === 'student'
        ? await studentCustodyRecordService.read({actor: input.actor, recordId: input.recordId})
        : await collectorVerificationRecordService.read({actor: input.actor, recordId: input.recordId});
      return detail.record.branchId === request.branchId && detail.record.studentId === request.ownerId &&
        detail.record.evidence.some(item => item.evidenceId === input.evidenceId);
    } catch { return false; }
  };
  if (!configured(input.actor.userId, input.actor.branchId, input.kind)) deny('denied');
  const initial = await (input.kind === 'student'
    ? studentCustodyRecordService.read({actor: input.actor, recordId: input.recordId})
    : collectorVerificationRecordService.read({actor: input.actor, recordId: input.recordId}));
  const association = initial.record.evidence.find(item => item.evidenceId === input.evidenceId);
  if (!association) deny('unavailable');
  const bound = input.kind === 'student'
    ? await StudentCustodyRecordEvidence.findOne({recordId: input.recordId, evidenceId: input.evidenceId, branchId: input.actor.branchId}).lean()
    : await CollectorVerificationRecordEvidence.findOne({recordId: input.recordId, evidenceId: input.evidenceId, branchId: input.actor.branchId}).lean();
  if (!bound) throw new EvidenceInspectionError('unavailable');
  const result = await protectedEvidenceRuntime.readAvailable({actor: input.actor, evidenceId: input.evidenceId, authorize});
  try {
    const current = await ProtectedEvidence.findOne({evidenceId: input.evidenceId, branchId: input.actor.branchId}).lean();
    if (!current || current.status !== 'available' || current.scanStatus !== 'clean' || current.scanDigest !== current.sha256 ||
      current.revision !== result.metadata.revision || current.sha256 !== bound.evidenceDigest ||
      String(current._id) !== String(bound.evidenceObjectId) || current.revision !== bound.evidenceRevision ||
      current.detectedContentType !== bound.contentType || current.byteLength !== bound.byteLength ||
      evidenceExpiry(current.createdAt, current.retentionPolicyRef) <= Date.now() || !await authorize({
        action: 'read', actorId: input.actor.userId, branchId: input.actor.branchId, domain: 'custody', purpose: 'verification',
        ownerType: 'student', ownerId: initial.record.studentId, resourceId: input.recordId,
      })) deny('unavailable');
    await recordEvidenceAccess({requestId: input.requestId, actor: input.actor, kind: input.kind, recordId: input.recordId, evidenceId: input.evidenceId, outcome: 'authorized_attempt'});
    return {content: result.content, contentType: result.contentType};
  } catch (error) { result.content.fill(0); throw error; }
}
