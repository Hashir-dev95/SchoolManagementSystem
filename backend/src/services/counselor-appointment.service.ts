import { createHash } from 'node:crypto';
import mongoose, { Types, type ClientSession } from 'mongoose';
import Branch from '../models/branch';
import Session from '../models/session';
import User from '../models/user';
import Student from '../models/student';
import { StudentEnrollment } from '../models/studentEnrollment';
import { hasStaffAppointmentHistoryCapacity, StaffAppointment, StaffSelfServiceReceipt, type StaffAppointmentHistoryEventInput } from '../models/staffSelfService';
import { CounselorAppointmentAssignment } from '../models/counselorAppointmentAssignment';
import { ROLE_PERMISSIONS } from '../constants/rolePermissions';
import { PERMISSIONS, type Permission } from '../constants/permissions';
import { verifyAccessToken, type JwtPayload } from './jwt.service';
import { notifyAppointmentParty } from './parent-appointment.service';
import { syncAppointmentReminders } from './appointment-reminders.service';
import { schoolDateTime, schoolTimezone, scheduleDate } from './school-date.service';
import { objectBody, objectIdField, RequestContractError, textField } from '../utils/request-validation';

const concealed = () => new RequestContractError(404, 'Appointment is unavailable or outside your scope');
const conflict = (message: string) => new RequestContractError(409, message);
type Scope = { actorId: string; branchId: string };
const owner = (scope: Scope) => ({ branchId: scope.branchId, teacherId: scope.actorId, staffRole: 'counselor' });
const fingerprint = (action: string, value: unknown) => createHash('sha256').update(JSON.stringify({ action, value })).digest('hex');
const operation = (value: unknown) => {
  const result = textField(value, 'operation ID', 100, 12);
  if (!/^[A-Za-z0-9_-]+$/.test(result)) throw new RequestContractError(400, 'Invalid operation ID');
  return result;
};
const revision = (value: unknown) => {
  if (!Number.isSafeInteger(value) || Number(value) < 1) throw new RequestContractError(400, 'Invalid revision');
  return Number(value);
};
function allowed(permission: Permission) {
  if (!ROLE_PERMISSIONS.counselor.includes(permission)) throw new RequestContractError(403, 'Counselor appointment action is not permitted');
}
async function scopeFor(identity: JwtPayload | undefined, permission: Permission, token: string): Promise<Scope> {
  allowed(permission);
  if (!identity) throw new RequestContractError(401, 'Authentication required');
  const decoded = verifyAccessToken(token);
  if (decoded.userId !== identity.userId || decoded.role !== 'counselor' || identity.role !== 'counselor') throw new RequestContractError(401, 'Authentication changed');
  const login = await Session.findOne().where('token').equals(token).where('userId').equals(identity.userId).where('role').equals('counselor').where('isRevoked').equals(false).read('primary').select('_id');
  if (!login) throw new RequestContractError(401, 'Session is unavailable');
  const actor = await User.findById(objectIdField(identity.userId, 'authenticated user ID')).select('_id role branchId isActive').read('primary').lean();
  if (!actor || !actor.isActive || actor.role !== 'counselor' || identity.role !== 'counselor') throw new RequestContractError(403, 'Counselor scope is required');
  const branchId = String(actor.branchId ?? '');
  const branch = await Branch.findOne().where('_id').equals(branchId).where('isActive').equals(true).select('_id').read('primary').lean();
  if (!branch) throw concealed();
  return { actorId: String(actor._id), branchId };
}
async function fence(session: ClientSession, collection: string, value: unknown) {
  const id = objectIdField(String(value), 'authority reference');
  const result = await mongoose.connection.collection(collection).updateOne({ _id: new Types.ObjectId(id) }, { $inc: { __v: 1 } }, { session });
  if (!result.matchedCount) throw concealed();
}
async function currentAssignment(session: ClientSession | undefined, branchId: string, counselorId: string, studentId: unknown, enrollmentId: unknown) {
  const student = objectIdField(String(studentId), 'student ID');
  const enrollment = objectIdField(String(enrollmentId), 'enrollment ID');
  const assignment = await CounselorAppointmentAssignment.findOne().where('branchId').equals(branchId).where('counselorId').equals(counselorId).where('studentId').equals(student).where('enrollmentId').equals(enrollment).where('status').equals('active').session(session ?? null).read('primary');
  const currentEnrollment = await StudentEnrollment.findOne().where('_id').equals(enrollment).where('branchId').equals(branchId).where('studentId').equals(student).where('status').equals('active').where('effectiveFrom').lte(Date.now()).where('effectiveTo').equals(null).session(session ?? null).read('primary');
  const pupil = await Student.findOne().where('_id').equals(student).where('branchId').equals(branchId).session(session ?? null).read('primary').select('_id userId');
  const counselor = await User.findOne().where('_id').equals(counselorId).where('branchId').equals(branchId).where('role').equals('counselor').where('isActive').equals(true).session(session ?? null).read('primary').select('_id');
  if (!assignment || !currentEnrollment || !pupil || !counselor) throw concealed();
  const studentAccount = await User.findOne().where('_id').equals(String(pupil.userId)).where('role').equals('student').where('isActive').equals(true).session(session ?? null).read('primary').select('fullName');
  if (!studentAccount) throw concealed();
  return { assignment, enrollment: currentEnrollment, student: { id: String(pupil.id), fullName: studentAccount.fullName }, counselor };
}
async function scopeAssignmentWrite(session: ClientSession, branchId: string, counselorId: string, row: { studentId?: unknown; enrollmentId?: unknown }) {
  if (!row.studentId || !row.enrollmentId) return undefined;
  const current = await currentAssignment(session, branchId, counselorId, row.studentId, row.enrollmentId);
  await fence(session, CounselorAppointmentAssignment.collection.name, current.assignment._id);
  await fence(session, StudentEnrollment.collection.name, current.enrollment._id);
  await fence(session, Student.collection.name, current.student.id);
  return current;
}
async function withCounselor<T>(identity: JwtPayload | undefined, token: string, permission: Permission, write: (session: ClientSession, scope: Scope) => Promise<T>) {
  const initial = await scopeFor(identity, permission, token);
  const dbSession = await mongoose.startSession();
  try {
    return await dbSession.withTransaction(async () => {
      allowed(permission);
      const decoded = verifyAccessToken(token);
      if (decoded.userId !== initial.actorId || decoded.role !== 'counselor' || identity?.userId !== initial.actorId || identity.role !== 'counselor') throw new RequestContractError(401, 'Authentication changed');
      const login = await Session.collection.updateOne({ token, userId: new Types.ObjectId(initial.actorId), role: 'counselor', isRevoked: false }, { $inc: { __v: 1 } }, { session: dbSession });
      if (!login.matchedCount) throw new RequestContractError(401, 'Session is unavailable');
      await fence(dbSession, User.collection.name, initial.actorId);
      await fence(dbSession, Branch.collection.name, initial.branchId);
      const current = await scopeFor(identity, permission, token);
      if (current.actorId !== initial.actorId || current.branchId !== initial.branchId) throw concealed();
      const result = await write(dbSession, current);
      allowed(permission);
      const finalActor = await User.findOne().where('_id').equals(initial.actorId).where('branchId').equals(initial.branchId).where('role').equals('counselor').where('isActive').equals(true).read('primary').select('_id').lean();
      if (!finalActor) throw concealed();
      verifyAccessToken(token);
      return result;
    }, { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } finally { await dbSession.endSession(); }
}
function range(raw: Record<string, unknown>) {
  const date = scheduleDate(raw.date);
  const time = (value: unknown) => {
    if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new RequestContractError(400, 'Use HH:mm for meeting times');
    return value;
  };
  const startTime = time(raw.startTime); const endTime = time(raw.endTime);
  if (startTime >= endTime) throw new RequestContractError(400, 'Meeting end must be after its start');
  return { date, startTime, endTime };
}
function future(value: { date: string; startTime: string }) {
  const now = schoolDateTime();
  if (value.date < now.date || value.date === now.date && value.startTime <= now.time) throw conflict('Choose a future meeting time');
}
async function noOverlap(session: ClientSession, scope: Scope, value: ReturnType<typeof range>, except?: unknown) {
  const existing = await StaffAppointment.collection.findOne({
    branchId: new Types.ObjectId(scope.branchId), teacherId: new Types.ObjectId(scope.actorId), staffRole: 'counselor',
    ...(except ? { _id: { $ne: new Types.ObjectId(String(except)) } } : {}),
    status: { $in: ['available', 'confirmed'] }, date: value.date,
    startTime: { $lt: value.endTime }, endTime: { $gt: value.startTime },
  }, { session, projection: { _id: 1 } });
  if (existing) throw conflict('This time overlaps another offered slot or meeting');
}
async function receipt(session: ClientSession, scope: Scope, op: string, fp: string) {
  const row = await StaffSelfServiceReceipt.findOne().where('teacherId').equals(scope.actorId).where('clientOperationId').equals(op).session(session);
  if (row && (String(row.branchId) !== scope.branchId || row.fingerprint !== fp)) throw conflict('Operation ID was already used for a different request');
  return row;
}
async function saveReceipt(session: ClientSession, scope: Scope, op: string, fp: string, resultId: unknown) {
  await new StaffSelfServiceReceipt({ branchId: scope.branchId, teacherId: scope.actorId, clientOperationId: op, fingerprint: fp, resultId }).save({ session });
}
async function dto(row: NonNullable<Awaited<ReturnType<typeof StaffAppointment.findOne>>>, scope: Scope) {
  let studentName: string | null = null;
  let parentReason: string | null = null;
  if (row.studentId && row.enrollmentId) {
    const current = await currentAssignment(undefined, scope.branchId, scope.actorId, row.studentId, row.enrollmentId);
    studentName = current.student.fullName;
    parentReason = row.parentReason ?? null;
  }
  return {
    appointmentId: String(row._id), title: row.title, date: row.date, startTime: row.startTime, endTime: row.endTime,
    status: row.status, revision: row.revision, staffRole: 'counselor' as const,
    studentName, parentReason, privateFollowUp: row.privateFollowUp ?? null,
    history: row.history.filter(item => item.action !== 'private_followup_updated').map(item => ({ action: item.action, date: item.date, startTime: item.startTime, endTime: item.endTime, createdAt: item.createdAt })),
  };
}
async function ownedRow(session: ClientSession | undefined, scope: Scope, id: unknown) {
  const row = await StaffAppointment.findOne().where('branchId').equals(scope.branchId).where('teacherId').equals(scope.actorId).where('staffRole').equals('counselor').where('_id').equals(objectIdField(String(id), 'appointment ID')).select('+parentReason +privateFollowUp').session(session ?? null).read('primary');
  if (!row) throw concealed();
  if (row.studentId && row.enrollmentId) await currentAssignment(session, scope.branchId, scope.actorId, row.studentId, row.enrollmentId);
  return row;
}
export async function listCounselorAppointments(identity: JwtPayload | undefined, token: string, id?: unknown) {
  const scope = await scopeFor(identity, PERMISSIONS.COUNSELOR_APPOINTMENTS_VIEW, token);
  const query = StaffAppointment.find().where('branchId').equals(scope.branchId).where('teacherId').equals(scope.actorId).where('staffRole').equals('counselor');
  if (id !== undefined) query.where('_id').equals(objectIdField(id, 'appointment ID'));
  const rows = await query.select('+parentReason +privateFollowUp').sort({ date: -1, startTime: -1 }).limit(id === undefined ? 501 : 1).read('primary');
  if (id === undefined && rows.length > 500) throw conflict('Appointment history exceeds the safe display limit');
  const items = [];
  for (const row of rows) {
    try { items.push(await dto(row, scope)); }
    catch (error) { if (id !== undefined || !(error instanceof RequestContractError && error.status === 404)) throw error; }
  }
  if (id !== undefined && !items.length) throw concealed();
  return { items, timezone: schoolTimezone(), today: schoolDateTime().date, time: schoolDateTime().time };
}
export async function offerCounselorSlot(identity: JwtPayload | undefined, token: string, raw: unknown) {
  const body = objectBody(raw, ['title', 'date', 'startTime', 'endTime', 'clientOperationId']);
  const slot = range(body); const title = textField(body.title, 'meeting title', 120, 3); const op = operation(body.clientOperationId); const fp = fingerprint('offer', { title, ...slot });
  return withCounselor(identity, token, PERMISSIONS.COUNSELOR_APPOINTMENTS_MANAGE_OWN, async (session, scope) => {
    const prior = await receipt(session, scope, op, fp);
    if (prior) { const replay = await ownedRow(session, scope, prior.resultId); return dto(replay, scope); }
    future(slot); await noOverlap(session, scope, slot);
    const offeredEvent = { action: 'offered' as const, ...slot, createdAt: new Date(), actorUserId: scope.actorId };
    if (!hasStaffAppointmentHistoryCapacity(0, offeredEvent, 'ordinary')) throw conflict('Appointment history event is invalid');
    const row = await new StaffAppointment({ ...owner(scope), title, ...slot, status: 'available', revision: 1, history: [offeredEvent] }).save({ session });
    await saveReceipt(session, scope, op, fp, row._id);
    return dto(row, scope);
  });
}
export async function changeCounselorAppointment(identity: JwtPayload | undefined, token: string, idValue: unknown, action: 'reschedule' | 'cancel' | 'complete' | 'no-show' | 'correct-no-show' | 'private-follow-up', raw: unknown) {
  const permittedFields = action === 'reschedule' ? ['date', 'startTime', 'endTime'] : action === 'no-show' || action === 'correct-no-show' ? ['reason'] : action === 'private-follow-up' ? ['privateFollowUp'] : [];
  const body = objectBody(raw, [...permittedFields, 'revision', 'clientOperationId']);
  const id = objectIdField(idValue, 'appointment ID'); const expected = revision(body.revision); const op = operation(body.clientOperationId);
  const next = action === 'reschedule' ? range(body) : undefined;
  const reason = action === 'no-show' || action === 'correct-no-show' ? textField(body.reason, 'reason', 500, 3) : undefined;
  const privateFollowUp = action === 'private-follow-up' ? textField(body.privateFollowUp, 'private follow-up', 2000, 0) : undefined;
  const fp = fingerprint(action, { id, expected, next, reason, privateFollowUp });
  return withCounselor(identity, token, PERMISSIONS.COUNSELOR_APPOINTMENTS_MANAGE_OWN, async (session, scope) => {
    const row = await ownedRow(session, scope, id);
    if (row.studentId && row.enrollmentId) await scopeAssignmentWrite(session, scope.branchId, scope.actorId, row);
    const prior = await receipt(session, scope, op, fp);
    if (prior) return dto(row, scope);
    if (row.revision !== expected) throw conflict('Appointment changed. Reload before trying again');
    const editable = action === 'correct-no-show'
      ? row.status === 'no_show'
      : action === 'private-follow-up'
        ? row.status === 'completed'
        : ['available', 'confirmed'].includes(row.status);
    if (!editable) throw conflict('This appointment is no longer editable');
    if (action === 'reschedule') { future(row); future(next!); await noOverlap(session, scope, next!, row._id); Object.assign(row, next); }
    else if (action === 'cancel') { future(row); row.status = 'cancelled'; }
    else if (action === 'complete' || action === 'no-show') {
      const now = schoolDateTime();
      if (row.status !== 'confirmed' || row.date > now.date || row.date === now.date && row.endTime > now.time) throw conflict('Only a finished confirmed appointment can be updated');
      row.status = action === 'complete' ? 'completed' : 'no_show';
    } else if (action === 'correct-no-show') row.status = 'no_show_corrected';
    else {
      const now = schoolDateTime();
      if (row.status !== 'completed' || row.date > now.date || row.date === now.date && row.endTime > now.time) throw conflict('Private follow-up is available only after a completed appointment');
      row.privateFollowUp = privateFollowUp;
    }
    const historyAction: StaffAppointmentHistoryEventInput['action'] = action === 'private-follow-up'
      ? 'private_followup_updated'
      : action === 'correct-no-show'
        ? 'no_show_corrected'
        : action === 'reschedule'
          ? 'rescheduled'
          : action === 'cancel'
            ? 'cancelled'
            : action === 'complete'
              ? 'completed'
              : 'no_show';
    const historyEvent: StaffAppointmentHistoryEventInput = { action: historyAction, date: row.date, startTime: row.startTime, endTime: row.endTime, createdAt: new Date(), actorUserId: new Types.ObjectId(scope.actorId), ...(reason ? { reason } : {}) };
    const historyTransition = action === 'no-show' ? 'no-show' : ['cancel', 'complete', 'correct-no-show'].includes(action) ? 'terminal' : 'ordinary';
    if (!hasStaffAppointmentHistoryCapacity(row.history.length, historyEvent, historyTransition)) throw conflict('Appointment history capacity requires a terminal action or supported archive');
    row.revision += 1;
    row.history.push(historyEvent);
    await row.save({ session });
    await saveReceipt(session, scope, op, fp, row._id);
    if (action !== 'private-follow-up') await syncAppointmentReminders(session, row);
    if (row.parentUserId && row.enrollmentId && ['cancel', 'reschedule', 'no-show'].includes(action)) {
      const event = action === 'reschedule' ? 'appointment_rescheduled' : action === 'no-show' ? 'appointment_no_show' : 'appointment_cancelled';
      try { await notifyAppointmentParty(session, row, row.parentUserId, 'parent', event); }
      catch (error) { if (!(error instanceof RequestContractError && [403, 404].includes(error.status))) throw error; }
      await notifyAppointmentParty(session, row, row.teacherId, 'counselor', event);
    }
    return dto(row, scope);
  });
}
