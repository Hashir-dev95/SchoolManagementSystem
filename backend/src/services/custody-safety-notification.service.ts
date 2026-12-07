import { Types, type ClientSession } from 'mongoose';
import User from '../models/user';
import Branch from '../models/branch';
import { Notification } from '../models/notification';
import SafetyAlert from '../models/safetyAlert';
import { StudentCustodyRecord, StudentCustodyRecordEvent } from '../models/studentCustodyRecord';
import { StudentCustodyVerification } from '../models/studentCustodyVerification';
import { CollectorVerificationRecord, CollectorVerificationRecordEvent } from '../models/collectorVerificationRecord';
import { CollectorIdentityVerification } from '../models/collectorIdentityVerification';
import { authorizeStudentCustodyRecord, authorizeCollectorVerificationRecord } from './custody-record-trusted-authorization';
import { communicationFence } from './teacher-communication-access.service';

type Kind = 'student' | 'collector';
type RecordScope = Readonly<{
  _id: Types.ObjectId;
  branchId: Types.ObjectId;
  studentId: Types.ObjectId;
  enrollmentId: Types.ObjectId;
  createdBy?: Types.ObjectId;
  requesterId?: Types.ObjectId;
  pickupPersonId?: Types.ObjectId;
  pickupAuthorizationId?: Types.ObjectId;
  pickupSubmissionId?: Types.ObjectId;
  parentStudentLinkId?: Types.ObjectId;
  personRevision?: number;
  identityFingerprint?: string;
}>;
const adminEvents = new Set(['changes_requested', 'review_completed', 'revoked', 'invalidated']);
const formalEvents = new Set(['decision', 'revoked', 'invalidated']);
const validId = (id: unknown): id is Types.ObjectId => id instanceof Types.ObjectId;

async function authorized(kind: Kind, record: RecordScope, actorId: string, role: 'parent'|'principal', action: string, session: ClientSession) {
  if (!session.inTransaction() || !Types.ObjectId.isValid(actorId)) return false;
  await communicationFence(session, User.collection.name, actorId);
  await communicationFence(session, Branch.collection.name, String(record.branchId));
  const user = await User.find().where('_id').equals(actorId).where('branchId').equals(record.branchId).where('role').equals(role).where('isActive').equals(true).session(session).read('primary').limit(1).lean();
  if (!user) return false;
  if (role === 'parent' && String(kind === 'student' ? record.createdBy : record.requesterId) !== actorId) return false;
  if (kind === 'student') return authorizeStudentCustodyRecord({
    action: action as 'read'|'read_verification', actorId, actorRole: role, branchId: String(record.branchId),
    studentId: String(record.studentId), enrollmentId: String(record.enrollmentId), recordId: String(record._id), session,
  });
  if (!validId(record.pickupPersonId) || !validId(record.pickupAuthorizationId) || !validId(record.pickupSubmissionId) ||
      !validId(record.requesterId) || !validId(record.parentStudentLinkId) || !Number.isSafeInteger(record.personRevision) ||
      typeof record.identityFingerprint !== 'string') return false;
  return authorizeCollectorVerificationRecord({
    action: action as 'read'|'read_identity_verification', actorId, actorRole: role, branchId: String(record.branchId),
    studentId: String(record.studentId), enrollmentId: String(record.enrollmentId), recordId: String(record._id),
    pickupPersonId: String(record.pickupPersonId), pickupAuthorizationId: String(record.pickupAuthorizationId),
    pickupSubmissionId: String(record.pickupSubmissionId), requesterId: String(record.requesterId),
    parentStudentLinkId: String(record.parentStudentLinkId), personRevision: record.personRevision!,
    identityFingerprint: record.identityFingerprint!, session,
  });
}

/** Insert privacy-minimal inbox rows in the source lifecycle transaction. */
export async function publishCustodyRecordEvent(input: {
  kind: Kind; record: RecordScope; event: string; revision: number; actorId: string; session: ClientSession;
}) {
  const { kind, record, event, revision, actorId, session } = input;
  if (!session.inTransaction() || !Number.isSafeInteger(revision) || revision < 1) throw new Error('Custody notification requires its source transaction');
  const formalEvent = event.startsWith('verification_') ? event.slice('verification_'.length) : '';
  if (!adminEvents.has(event) && !formalEvents.has(formalEvent)) return;
  const sourceType = kind === 'student' ? 'student_custody_record' : 'collector_verification_record';
  const deepLinkType = sourceType;
  const linkScopeId = kind === 'student' ? record.studentId : record.pickupAuthorizationId!;
  const common = {
    branchId: record.branchId, sourceType, sourceId: record._id, sourceRevision: revision,
    category: 'system', deepLinkType, deepLinkTargetId: record._id,
    deepLinkScopeId: linkScopeId, deepLinkEnrollmentId: record.enrollmentId,
    priority: 'normal', availableAt: new Date(),
  };
  const deliveries: Array<{ userId: Types.ObjectId; role: 'parent'|'principal'; eventType: string; action: string }> = [];
  if (adminEvents.has(event) && validId(kind === 'student' ? record.createdBy : record.requesterId)) {
    const parentId = (kind === 'student' ? record.createdBy : record.requesterId)!;
    if (await authorized(kind, record, String(parentId), 'parent', 'read', session)) deliveries.push({ userId: parentId, role: 'parent', eventType: `admin_${event}`, action: 'read' });
  }
  if (formalEvents.has(formalEvent)) {
    const principals = await User.find().where('branchId').equals(record.branchId).where('role').equals('principal').where('isActive').equals(true).where('_id').ne(actorId).select('_id').session(session).read('primary').lean();
    const action = kind === 'student' ? 'read_verification' : 'read_identity_verification';
    for (const principal of principals) if (await authorized(kind, record, String(principal._id), 'principal', action, session)) {
      deliveries.push({ userId: principal._id, role: 'principal', eventType: `formal_${formalEvent}`, action });
    }
  }
  for (const item of deliveries) {
    if (!await authorized(kind, record, String(item.userId), item.role, item.action, session)) continue;
    const existing = await Notification.findOne().where('recipientUserId').equals(item.userId).where('sourceType').equals(sourceType).where('sourceId').equals(record._id).where('sourceRevision').equals(revision).where('eventType').equals(item.eventType).session(session).read('primary');
    if (existing) continue;
    const notification = new Notification({
      ...common, recipientUserId: item.userId, recipientRole: item.role,
      eventType: item.eventType,
      title: item.role === 'parent' ? 'A school record was updated' : 'A protected school record needs review',
      body: 'Open the school app to view information available to your account.',
      operationId: `${item.eventType}:${record._id}:${revision}:${item.userId}`,
      fingerprint: `${sourceType}:${record._id}:${revision}:${item.userId}`,
    });
    notification.$session(session);
    await notification.save({ session });
  }
}

/** Formal revocation/invalidation produces a generic administrative alert only. */
export async function publishCustodySafetyAlert(input: {
  kind: Kind; record: RecordScope; event: 'revoked'|'invalidated'; revision: number; session: ClientSession;
}) {
  const { kind, record, event, revision, session } = input;
  if (!session.inTransaction()) throw new Error('Custody alert requires its source transaction');
  const alert = {
    branchId: record.branchId, type: 'custody_exception',
    title: 'Protected custody record needs review',
    description: 'A formal administrative custody record changed. This alert does not describe a physical incident or release status.',
    severity: 'medium', status: 'open', history: [],
    sourceKind: kind, sourceRecordId: record._id, sourceRevision: revision, sourceEvent: event,
  };
  const exists = await SafetyAlert.findOne({ type: 'custody_exception', sourceKind: kind, sourceRecordId: record._id, sourceRevision: revision }).session(session).read('primary');
  if (!exists) await new SafetyAlert(alert).save({ session });
}

/** Reauthorize protected notification links before they enter or open an inbox. */
export async function authorizeCustodyNotification(row: {
  sourceType: string; sourceId: Types.ObjectId; sourceRevision: number; eventType: string; recipientRole: string;
  recipientUserId: Types.ObjectId; branchId: Types.ObjectId;
  deepLinkType?: string; deepLinkTargetId?: Types.ObjectId | null; deepLinkScopeId?: Types.ObjectId | null; deepLinkEnrollmentId?: Types.ObjectId | null;
}, session: ClientSession) {
  if (!session.inTransaction() || !['student_custody_record', 'collector_verification_record'].includes(row.sourceType)) return true;
  const kind: Kind = row.sourceType === 'student_custody_record' ? 'student' : 'collector';
  const record = (kind === 'student'
    ? await StudentCustodyRecord.findById(row.sourceId).where('branchId').equals(row.branchId).session(session).read('primary').lean()
    : await CollectorVerificationRecord.findById(row.sourceId).where('branchId').equals(row.branchId).session(session).read('primary').lean()) as unknown as RecordScope | null;
  if (!record) return false;
  const expectedScope = kind === 'student' ? record.studentId : record.pickupAuthorizationId;
  if (row.deepLinkType !== row.sourceType || String(row.deepLinkTargetId) !== String(record._id) || String(row.deepLinkScopeId) !== String(expectedScope) || String(row.deepLinkEnrollmentId) !== String(record.enrollmentId)) return false;
  if (row.recipientRole === 'parent') {
    const event = row.eventType.startsWith('admin_') ? row.eventType.slice(6) : '';
    if (!adminEvents.has(event) || formalEvents.has(event)) return false;
    const sourceEvent = kind === 'student'
      ? await StudentCustodyRecordEvent.findOne().where('recordId').equals(record._id).where('revision').equals(row.sourceRevision).where('action').equals(event).session(session).read('primary').lean()
      : await CollectorVerificationRecordEvent.findOne().where('recordId').equals(record._id).where('revision').equals(row.sourceRevision).where('action').equals(event).session(session).read('primary').lean();
    if (!sourceEvent) return false;
    return authorized(kind, record, String(row.recipientUserId), 'parent', 'read', session);
  }
  if (row.recipientRole === 'principal') {
    const event = row.eventType.startsWith('formal_') ? row.eventType.slice(7) : '';
    if (!formalEvents.has(event)) return false;
    const sourceEvent = kind === 'student'
      ? await StudentCustodyVerification.findOne().where('recordId').equals(record._id).where('revision').equals(row.sourceRevision).where('action').equals(event).session(session).read('primary').lean()
      : await CollectorIdentityVerification.findOne().where('recordId').equals(record._id).where('revision').equals(row.sourceRevision).where('action').equals(event).session(session).read('primary').lean();
    if (!sourceEvent) return false;
    return authorized(kind, record, String(row.recipientUserId), 'principal', kind === 'student' ? 'read_verification' : 'read_identity_verification', session);
  }
  return false;
}

export async function authorizeCustodySafetyAlert(alert: {
  type: string; sourceKind?: string; sourceRecordId?: Types.ObjectId; sourceRevision?:number; sourceEvent?:'revoked'|'invalidated'; branchId: Types.ObjectId;
}, actorId: string, session: ClientSession) {
  if (alert.type !== 'custody_exception') return true;
  if (!alert.sourceRecordId || !['student', 'collector'].includes(String(alert.sourceKind))) return false;
  const kind = alert.sourceKind as Kind;
  const record = (kind === 'student'
    ? await StudentCustodyRecord.findById(alert.sourceRecordId).where('branchId').equals(alert.branchId).session(session).read('primary').lean()
    : await CollectorVerificationRecord.findById(alert.sourceRecordId).where('branchId').equals(alert.branchId).session(session).read('primary').lean()) as unknown as RecordScope | null;
  if (!record) return false;
  if (!Number.isSafeInteger(alert.sourceRevision) || !alert.sourceEvent) return false;
  const sourceEvent = kind === 'student'
    ? await StudentCustodyVerification.findOne().where('recordId').equals(record._id).where('revision').equals(alert.sourceRevision).where('action').equals(alert.sourceEvent).session(session).read('primary').lean()
    : await CollectorIdentityVerification.findOne().where('recordId').equals(record._id).where('revision').equals(alert.sourceRevision).where('action').equals(alert.sourceEvent).session(session).read('primary').lean();
  if (!sourceEvent) return false;
  return authorized(kind, record, actorId, 'principal', kind === 'student' ? 'read_verification' : 'read_identity_verification', session);
}

export const ensureCustodySafetyNotificationIndexes = async () => Promise.all([Notification.createIndexes(), SafetyAlert.createIndexes()]);
