import { createHash } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import mongoose, { Types, type ClientSession, type Document } from 'mongoose';
import User from '../models/user';
import Session from '../models/session';
import Branch from '../models/branch';
import { StudentEnrollment, activeEnrollmentFilter } from '../models/studentEnrollment';
import { StudentCustodyRecord, StudentCustodyRecordEvidence, StudentCustodyRecordEvent } from '../models/studentCustodyRecord';
import { StudentCustodyVerification } from '../models/studentCustodyVerification';
import { CustodyPolicyRevision } from '../models/custodyPolicyRevision';
import { CustodyVerifierGrant } from '../models/custodyVerifierGrant';
import { ProtectedEvidence } from '../models/protectedEvidence';
import { parseCustodyPolicyConfiguration } from './custody-policy-foundation.service';
import { authorizeStudentCustodyRecord } from './student-custody-record.trusted-dependencies';
import type { CustodyRecordActor } from './student-custody-record.service';
import { communicationFence } from './teacher-communication-access.service';
import { readStudentCustodyEvidence } from './student-custody-record.trusted-dependencies';
import { publishCustodyRecordEvent, publishCustodySafetyAlert } from './custody-safety-notification.service';

type WritePermit = { document: Document; session: ClientSession; consumed: boolean };
const permits = new AsyncLocalStorage<WritePermit>();
/** @internal Model hook consumes a single exact-document, transaction-bound permit. */
export function consumeStudentCustodyVerificationWritePermit(document: Document, session: ClientSession | null) {
  const permit = permits.getStore();
  if (!permit || permit.consumed || permit.document !== document || permit.session !== session || !session?.inTransaction()) return false;
  permit.consumed = true;
  return true;
}
/** @internal Allows the model's native collection guard only inside its exact authorized save. */
export function hasStudentCustodyVerificationWriteContext(modelName: string) {
  const permit = permits.getStore();
  return Boolean(permit && permit.document.constructor && (permit.document.constructor as {modelName?:string}).modelName === modelName && permit.session.inTransaction());
}
async function persist(document: Document, session: ClientSession) {
  if (!session.inTransaction() || document.$session() !== session || !document.isNew) throw new Error('Verification persistence requires one transaction-scoped append');
  return permits.run({ document, session, consumed: false }, () => document.save({ session }));
}

export class StudentCustodyVerificationError extends Error {
  constructor(readonly code: 'invalid_request'|'not_found'|'unauthorized'|'conflict'|'evidence_unavailable'|'policy_unavailable'|'grant_unavailable') { super(code); this.name = 'StudentCustodyVerificationError'; }
}
const fail = (code: ConstructorParameters<typeof StudentCustodyVerificationError>[0]): never => { throw new StudentCustodyVerificationError(code); };
function required<T>(value: T | null | undefined, code: ConstructorParameters<typeof StudentCustodyVerificationError>[0]): T {
  if (value === null || value === undefined) throw new StudentCustodyVerificationError(code);
  return value;
}
const validId = (value: string) => /^[a-f\d]{24}$/i.test(value) && new Types.ObjectId(value).toHexString() === value.toLowerCase();
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const opPattern = /^[A-Za-z0-9._:-]{12,128}$/;
type Action = 'decision'|'revoked'|'invalidated'|'read_verification';
type Outcome = 'verified'|'not_verified';
type Input = Readonly<{ actor: CustodyRecordActor; recordId: string; expectedRecordRevision: number; operationId: string; action: Action; outcome?: Outcome; reason: string }>;

async function run<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => work(session), { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } catch (error) {
    if (error instanceof mongoose.Error.VersionError || (error && typeof error === 'object' && 'code' in error && [11000, 112].includes(Number((error as {code:unknown}).code)))) fail('conflict');
    throw error;
  } finally { await session.endSession(); }
}

async function liveActor(actor: CustodyRecordActor, tx: ClientSession) {
  if (!validId(actor.userId) || !validId(actor.branchId) || !validId(actor.sessionId)) fail('unauthorized');
  for (const [collection, id] of [[User.collection.name, actor.userId], [Branch.collection.name, actor.branchId], [Session.collection.name, actor.sessionId]]) await communicationFence(tx, collection, id);
  const [user, login, branch] = await Promise.all([
    User.findById(actor.userId).session(tx).read('primary').lean(),
    Session.findById(actor.sessionId).session(tx).read('primary').lean(),
    Branch.findOne({ _id: actor.branchId, isActive: true }).session(tx).read('primary').lean(),
  ]);
  const currentUser = required(user, 'unauthorized');
  if (!currentUser.isActive || currentUser.role !== 'principal' || String(currentUser.branchId) !== actor.branchId || !login || login.isRevoked || String(login.userId) !== actor.userId || login.role !== currentUser.role || !branch) fail('unauthorized');
  return currentUser;
}

async function currentAuthority(input: Input, tx: ClientSession, readOnly = false) {
  const user = await liveActor(input.actor, tx);
  const record = required(await StudentCustodyRecord.findOne({ _id: input.recordId, branchId: input.actor.branchId }).session(tx).read('primary').lean(), 'not_found');
  for (const [collection, id] of [[StudentCustodyRecord.collection.name, input.recordId], [StudentEnrollment.collection.name, String(record.enrollmentId)]]) await communicationFence(tx, collection, id);
  required(await StudentEnrollment.findOne({ _id: record.enrollmentId, studentId: record.studentId, branchId: record.branchId, ...activeEnrollmentFilter(), effectiveTo: null }).session(tx).read('primary').lean(), 'not_found');
  const reviewAction = input.action === 'decision' ? 'verify' : input.action === 'revoked' ? 'revoke_verification' : input.action === 'invalidated' ? 'invalidate_verification' : 'read';
  const authorized = await authorizeStudentCustodyRecord({ action: reviewAction, actorId: input.actor.userId, actorRole: user.role, branchId: input.actor.branchId, studentId: String(record.studentId), enrollmentId: String(record.enrollmentId), recordId: input.recordId, session: tx });
  if (!authorized) fail('unauthorized');
  if (!readOnly && record.state !== 'review_completed') fail('conflict');
  const [policy, grant, events] = await Promise.all([
    CustodyPolicyRevision.findOne({ branchId: input.actor.branchId, status: 'active' }).select('+history').session(tx).read('primary').lean(),
    CustodyVerifierGrant.findOne({ userId: input.actor.userId, branchId: input.actor.branchId, scope: 'student_custody', status: 'active' }).select('+history').session(tx).read('primary').lean(),
    StudentCustodyRecordEvent.find({ recordId: record._id }).sort({ revision: 1 }).session(tx).lean(),
  ]);
  if (!readOnly && (!policy || !policy.approvalReference?.trim() || !policy.approvedAt || !policy.activatedAt || !policy.activatedBy || !policy.approvedBy)) fail('policy_unavailable');
  const configuration = policy ? parseCustodyPolicyConfiguration(policy.configuration) : null;
  if (!readOnly && (!configuration || configuration.separationOfDuties !== 'required' || !configuration.validityDays)) fail('policy_unavailable');
  const now = new Date();
  if (!readOnly && (!grant || grant.validFrom > now || grant.validUntil <= now)) fail('grant_unavailable');
  // Policy and grant lifecycle writers already fence the same Branch document;
  // this Branch write serializes our decision against approval, activation and revocation
  // without bypassing their protected collection persistence boundary.
  const review = events.find(event => event.action === 'review_completed');
  const policyActors = policy?.history?.map(event => event.actorId) ?? [];
  const grantActors = grant?.history?.map(event => event.actorId) ?? [];
  const separated = Boolean(policy && grant && policyActors.length > 0 && grantActors.length > 0 && [record.createdBy, policy.createdBy, policy.approvedBy, policy.activatedBy, grant.createdBy, ...policyActors, ...grantActors, review?.actorId].every(id => id && String(id) !== input.actor.userId));
  if (!readOnly && !separated) fail('unauthorized');
  return { user, record, policy, grant, configuration, separated };
}

async function evidenceSnapshot(input: Input, tx: ClientSession, record: Record<string, any>) {
  const associations = await StudentCustodyRecordEvidence.find({ recordId: record._id }).sort({ attachedAt: 1 }).session(tx).lean();
  if (!associations.length) fail('evidence_unavailable');
  const snapshots = [];
  for (const association of associations) {
    await communicationFence(tx, ProtectedEvidence.collection.name, String(association.evidenceObjectId));
    const current = await ProtectedEvidence.findOne({ _id: association.evidenceObjectId, evidenceId: association.evidenceId, branchId: record.branchId, domain: 'custody', purpose: 'verification', ownerType: 'student', ownerId: record.studentId, resourceId: record._id, uploaderId: association.attachedBy, status: 'available', scanStatus: 'clean', detectedContentType: association.contentType, byteLength: association.byteLength, revision: association.evidenceRevision, sha256: association.evidenceDigest, scanDigest: association.evidenceDigest }).session(tx).read('primary').lean();
    if (!current) fail('evidence_unavailable');
    const result = await readStudentCustodyEvidence({ actor: input.actor, evidenceId: association.evidenceId, authorize: async request => request.action === 'read' && request.actorId === input.actor.userId && request.domain === 'custody' && request.purpose === 'verification' && request.branchId === String(record.branchId) && request.ownerType === 'student' && request.ownerId === String(record.studentId) && request.resourceId === String(record._id) });
    const contentHash = createHash('sha256').update(result.content).digest('hex');
    const length = result.content.length;
    result.content.fill(0);
    if (contentHash !== association.evidenceDigest || length !== association.byteLength || result.metadata.status !== 'available' || result.metadata.revision !== association.evidenceRevision) fail('evidence_unavailable');
    snapshots.push({ evidenceId: association.evidenceId, revision: association.evidenceRevision, digest: association.evidenceDigest });
  }
  return snapshots;
}

function dto(row: any) {
  return Object.freeze({ id: String(row._id), recordId: String(row.recordId), branchId: String(row.branchId), studentId: String(row.studentId), enrollmentId: String(row.enrollmentId), recordRevision: row.recordRevision, revision: row.revision, action: row.action, outcome: row.outcome ?? null, policyRevision: row.policyRevision, reason: row.reason, reviewerId: String(row.reviewerId), evidence: row.evidence.map((item: any) => ({ evidenceId: item.evidenceId, revision: item.revision })), at: row.at, validUntil: row.validUntil ?? null });
}

async function read(input: Readonly<{actor: CustodyRecordActor; recordId: string}>) {
  const tx = await mongoose.startSession();
  try { return await tx.withTransaction(async () => {
    const actor: Input = { ...input, expectedRecordRevision: 1, operationId: 'read-only-operation', action: 'read_verification', reason: 'Read current verification' };
    const { record, policy, grant, separated } = await currentAuthority(actor, tx, true);
    const history = await StudentCustodyVerification.find({ recordId: record._id, branchId: record.branchId }).sort({ revision: 1 }).session(tx).lean();
    const latest = history.at(-1);
    let status: string | null = !latest ? null : latest.action === 'decision' && latest.outcome === 'verified' && latest.validUntil && latest.validUntil <= new Date() ? 'expired' : latest.action === 'decision' ? latest.outcome ?? null : latest.action;
    if (latest?.action === 'decision' && latest.outcome === 'verified') {
      const associations = await StudentCustodyRecordEvidence.find({ recordId: record._id }).session(tx).lean();
      const evidenceStillCurrent = latest.evidence.length > 0 && latest.evidence.every(snapshot => associations.some(association => association.evidenceId === snapshot.evidenceId && association.evidenceRevision === snapshot.revision && association.evidenceDigest === snapshot.digest));
      if (evidenceStillCurrent) {
        for (const snapshot of latest.evidence) {
          const evidence = await ProtectedEvidence.findOne({ evidenceId: snapshot.evidenceId, branchId: record.branchId, resourceId: record._id, ownerId: record.studentId, domain: 'custody', purpose: 'verification', status: 'available', scanStatus: 'clean', revision: snapshot.revision }).select('+sha256 +scanDigest').session(tx).lean();
          if (!evidence || evidence.sha256 !== snapshot.digest || evidence.scanDigest !== snapshot.digest) { status = 'evidence_unavailable'; break; }
        }
      } else status = 'evidence_unavailable';
    }
    const config = policy ? parseCustodyPolicyConfiguration(policy.configuration) : null;
    const validAuthority = Boolean(separated && policy?.status === 'active' && policy.approvalReference?.trim() && policy.approvedBy && policy.activatedBy && config?.separationOfDuties === 'required' && config.validityDays && grant?.status === 'active' && grant.validFrom <= new Date() && grant.validUntil > new Date());
    const actions: string[] = [];
    if (validAuthority && record.state === 'review_completed' && latest?.outcome !== 'verified') {
      const allowed = await authorizeStudentCustodyRecord({ action: 'verify', actorId: input.actor.userId, actorRole: 'principal', branchId: input.actor.branchId, studentId: String(record.studentId), enrollmentId: String(record.enrollmentId), recordId: String(record._id), session: tx });
      if (allowed) actions.push('decision');
    }
    if (validAuthority && latest?.outcome === 'verified' && latest.action === 'decision') {
      for (const [action, value] of [['revoke_verification','revoked'],['invalidate_verification','invalidated']] as const) {
        const allowed = await authorizeStudentCustodyRecord({ action, actorId: input.actor.userId, actorRole: 'principal', branchId: input.actor.branchId, studentId: String(record.studentId), enrollmentId: String(record.enrollmentId), recordId: String(record._id), session: tx });
        if (allowed) actions.push(value);
      }
    }
    return { recordId: String(record._id), recordRevision: record.revision, status, actions, history: history.map(dto) };
  }, { readPreference: 'primary', readConcern: { level: 'snapshot' } }); } finally { await tx.endSession(); }
}

async function decide(input: Input) {
  if (!validId(input.recordId) || !Number.isSafeInteger(input.expectedRecordRevision) || input.expectedRecordRevision < 1 || !opPattern.test(input.operationId) || typeof input.reason !== 'string' || input.reason.trim().length < 3 || input.reason.length > 500 || (input.action === 'decision' ? !['verified','not_verified'].includes(String(input.outcome)) : input.outcome !== undefined)) fail('invalid_request');
  const fingerprint = hash({recordId:input.recordId, expectedRecordRevision:input.expectedRecordRevision, action:input.action, outcome:input.outcome ?? null, reason:input.reason.trim()});
  return run(async tx => {
    const authority = await currentAuthority(input, tx);
    const activePolicy = required(authority.policy, 'policy_unavailable');
    const activeGrant = required(authority.grant, 'grant_unavailable');
    const policyConfiguration = required(authority.configuration, 'policy_unavailable');
    const replay = await StudentCustodyVerification.findOne({ reviewerId: input.actor.userId, operationId: input.operationId }).select('+fingerprint').session(tx).lean();
    if (replay) { if (replay.fingerprint !== fingerprint) fail('conflict'); return dto(replay); }
    if (authority.record.revision !== input.expectedRecordRevision) fail('conflict');
    const prior = await StudentCustodyVerification.findOne({ recordId: input.recordId }).sort({ revision: -1 }).session(tx).lean();
    if (input.action === 'decision' && prior?.action === 'decision' && prior.outcome === 'verified') fail('conflict');
    if (input.action !== 'decision' && (!prior || prior.action !== 'decision' || (input.action === 'revoked' && prior.outcome !== 'verified'))) fail('conflict');
    const evidence = await evidenceSnapshot(input, tx, authority.record);
    const finalAuthority = await currentAuthority(input, tx);
    const finalPolicy = required(finalAuthority.policy, 'policy_unavailable');
    const finalGrant = required(finalAuthority.grant, 'grant_unavailable');
    if (finalAuthority.record.revision !== input.expectedRecordRevision || String(finalPolicy._id) !== String(activePolicy._id) || String(finalGrant._id) !== String(activeGrant._id)) fail('conflict');
    const now = new Date();
    const document = new StudentCustodyVerification({ recordId: authority.record._id, branchId: authority.record.branchId, studentId: authority.record.studentId, enrollmentId: authority.record.enrollmentId, recordRevision: authority.record.revision, revision: (prior?.revision ?? 0) + 1, action: input.action, ...(input.outcome ? {outcome:input.outcome} : {}), policyId: activePolicy._id, policyRevision: activePolicy.revision, grantId: activeGrant._id, grantRevision: activeGrant.revision, reviewerId: input.actor.userId, reason: input.reason.trim(), evidence, operationId: input.operationId, fingerprint, at: now, validUntil: input.action === 'decision' && input.outcome === 'verified' ? new Date(now.getTime() + policyConfiguration.validityDays! * 86_400_000) : null });
    document.$session(tx);
    await persist(document, tx);
    await publishCustodyRecordEvent({ kind: 'student', record: authority.record, event: `verification_${document.action}`, revision: document.revision, actorId: input.actor.userId, session: tx });
    if (input.action === 'revoked' || input.action === 'invalidated') await publishCustodySafetyAlert({ kind: 'student', record: authority.record, event: input.action, revision: document.revision, session: tx });
    const commitAuthority = await currentAuthority(input, tx);
    if (commitAuthority.record.revision !== input.expectedRecordRevision || !commitAuthority.separated || String(required(commitAuthority.policy, 'policy_unavailable')._id) !== String(activePolicy._id) || String(required(commitAuthority.grant, 'grant_unavailable')._id) !== String(activeGrant._id)) fail('conflict');
    return dto(document);
  });
}

export const studentCustodyVerificationService = Object.freeze({ read, decide });
