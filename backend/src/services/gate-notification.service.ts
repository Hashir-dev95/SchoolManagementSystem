import { type ClientSession, Types } from 'mongoose';
import User from '../models/user';
import { ParentStudentLink } from '../models/parentStudentLink';
import { StudentEnrollment } from '../models/studentEnrollment';
import { GateEvent } from '../models/gateEvent';
import { Notification } from '../models/notification';
import { resolveVerifiedParentChild } from './parent-scope.service';
import { communicationFence } from './teacher-communication-access.service';
import { RequestContractError } from '../utils/request-validation';
type Scope = {
  _id: Types.ObjectId;
  branchId: Types.ObjectId;
  studentId: Types.ObjectId;
  enrollmentId: Types.ObjectId;
  type: string;
};
async function permitted(
  event: Scope,
  parentId: Types.ObjectId,
  session: ClientSession,
) {
  const actor = await User.findOne({ role: 'parent', isActive: true })
    .where('_id')
    .equals(parentId)
    .where('branchId')
    .equals(event.branchId)
    .session(session)
    .lean();
  if (!actor) return false;
  try {
    const proof = await resolveVerifiedParentChild(
      { actor, branchId: String(event.branchId) },
      String(event.studentId),
      session,
    );
    if (String(proof.scope.enrollment._id) !== String(event.enrollmentId))
      return false;
    for (const [collection, id] of [
      [User.collection.name, String(actor._id)],
      [User.collection.name, String(proof.link.verifiedBy)],
      [ParentStudentLink.collection.name, String(proof.link._id)],
      [StudentEnrollment.collection.name, String(event.enrollmentId)],
    ])
      await communicationFence(session, collection, id);
    return true;
  } catch (error) {
    if (error instanceof RequestContractError) return false;
    throw error;
  }
}
export async function publishGateNotification(
  event: Scope,
  session: ClientSession,
) {
  if (!session.inTransaction())
    throw new Error('Gate notification requires its source transaction');
  const links = await ParentStudentLink.find({
    studentId: event.studentId,
    branchId: event.branchId,
    status: 'verified',
    isActive: true,
  })
    .session(session)
    .lean();
  for (const parentId of [
    ...new Map(
      links.map(link => [String(link.parentUserId), link.parentUserId]),
    ).values(),
  ]) {
    if (!(await permitted(event, parentId, session))) continue;
    await new Notification({
      recipientUserId: parentId,
      recipientRole: 'parent',
      branchId: event.branchId,
      sourceType: 'gate_event',
      sourceId: event._id,
      sourceRevision: 1,
      eventType: event.type,
      category: 'system',
      title: 'A school observation was updated',
      body: 'Open the school app to view information available to your account.',
      deepLinkType: 'gate_event',
      deepLinkTargetId: event._id,
      deepLinkScopeId: event.studentId,
      deepLinkEnrollmentId: event.enrollmentId,
      priority: 'normal',
      availableAt: new Date(),
      operationId: 'gate:' + event._id + ':' + parentId,
      fingerprint: 'gate:' + event._id + ':' + parentId,
    }).save({ session });
  }
}
export async function authorizeGateNotification(
  row: {
    sourceType: string;
    sourceId: Types.ObjectId;
    sourceRevision: number;
    recipientRole: string;
    recipientUserId: Types.ObjectId;
    branchId: Types.ObjectId;
    eventType: string;
    deepLinkType?: string;
    deepLinkTargetId?: Types.ObjectId | null;
    deepLinkScopeId?: Types.ObjectId | null;
    deepLinkEnrollmentId?: Types.ObjectId | null;
  },
  session: ClientSession,
) {
  if (row.sourceType !== 'gate_event') return true;
  if (
    !session.inTransaction() ||
    row.recipientRole !== 'parent' ||
    row.sourceRevision !== 1
  )
    return false;
  const event = await GateEvent.findById(row.sourceId).session(session).lean();
  if (
    !event ||
    String(event.branchId) !== String(row.branchId) ||
    event.type !== row.eventType ||
    row.deepLinkType !== 'gate_event' ||
    String(row.deepLinkTargetId) !== String(event._id) ||
    String(row.deepLinkScopeId) !== String(event.studentId) ||
    String(row.deepLinkEnrollmentId) !== String(event.enrollmentId)
  )
    return false;
  return permitted(event, row.recipientUserId, session);
}
