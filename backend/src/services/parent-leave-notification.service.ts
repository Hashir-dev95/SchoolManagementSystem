import { communicationFence } from './teacher-communication-access.service';
import { ParentStudentLink } from '../models/parentStudentLink';
import { StudentEnrollment } from '../models/studentEnrollment';
import { type ClientSession, Types } from 'mongoose';
import User from '../models/user';
import {
  ParentLeaveApplication,
  type ParentLeaveDocument,
} from '../models/parentLeaveApplication';
import { Notification } from '../models/notification';
import { resolveVerifiedParentChild } from './parent-scope.service';
import { RequestContractError } from '../utils/request-validation';
const events = ['approved', 'rejected', 'changes_requested'];
async function permitted(row: ParentLeaveDocument, tx: ClientSession) {
  const actor = await User.findOne({ isActive: true, role: 'parent' })
    .where('_id')
    .equals(row.requesterId)
    .where('branchId')
    .equals(row.branchId)
    .session(tx)
    .lean();
  if (!actor) return false;
  try {
    const proof = await resolveVerifiedParentChild(
      { actor, branchId: String(row.branchId) },
      String(row.studentId),
      tx,
    );
    for (const [collection, id] of [
      [User.collection.name, String(actor._id)],
      [User.collection.name, String(proof.link.verifiedBy)],
      [ParentStudentLink.collection.name, String(proof.link._id)],
      [StudentEnrollment.collection.name, String(row.enrollmentId)],
    ])
      await communicationFence(tx, collection, id);
    return (
      String(proof.scope.enrollment._id) === String(row.enrollmentId) &&
      String(proof.link._id) === String(row.parentStudentLinkId)
    );
  } catch (error) {
    if (error instanceof RequestContractError) return false;
    throw error;
  }
}
export async function publishLeaveDecision(
  row: ParentLeaveDocument,
  tx: ClientSession,
) {
  if (!tx.inTransaction() || !events.includes(row.state))
    throw new Error('Leave notice requires a decision transaction');
  if (!(await permitted(row, tx))) return;
  await new Notification({
    recipientUserId: row.requesterId,
    recipientRole: 'parent',
    branchId: row.branchId,
    sourceType: 'parent_leave_application',
    sourceId: row._id,
    sourceRevision: row.revision,
    eventType: row.state,
    category: 'system',
    title: 'A leave request was updated',
    body: 'Open the school app to view the decision available to your account.',
    deepLinkType: 'parent_leave_application',
    deepLinkTargetId: row._id,
    deepLinkScopeId: row.studentId,
    deepLinkEnrollmentId: row.enrollmentId,
    priority: 'normal',
    availableAt: new Date(),
    operationId: 'leave:' + row._id + ':' + row.revision,
    fingerprint: 'leave:' + row._id + ':' + row.revision,
  }).save({ session: tx });
}
export async function authorizeLeaveNotification(
  n: {
    sourceType: string;
    sourceId: Types.ObjectId;
    sourceRevision: number;
    recipientUserId: Types.ObjectId;
    recipientRole: string;
    branchId: Types.ObjectId;
    eventType: string;
    deepLinkType?: string;
    deepLinkTargetId?: Types.ObjectId | null;
    deepLinkScopeId?: Types.ObjectId | null;
    deepLinkEnrollmentId?: Types.ObjectId | null;
  },
  tx: ClientSession,
) {
  if (n.sourceType !== 'parent_leave_application') return true;
  if (
    !tx.inTransaction() ||
    n.recipientRole !== 'parent' ||
    !events.includes(n.eventType)
  )
    return false;
  const row = await ParentLeaveApplication.findById(n.sourceId).session(tx);
  if (
    !row ||
    String(row.requesterId) !== String(n.recipientUserId) ||
    String(row.branchId) !== String(n.branchId) ||
    n.deepLinkType !== 'parent_leave_application' ||
    String(n.deepLinkTargetId) !== String(row._id) ||
    String(n.deepLinkScopeId) !== String(row.studentId) ||
    String(n.deepLinkEnrollmentId) !== String(row.enrollmentId) ||
    !row.history.some(
      e => e.revision === n.sourceRevision && e.action === n.eventType,
    )
  )
    return false;
  return permitted(row, tx);
}
