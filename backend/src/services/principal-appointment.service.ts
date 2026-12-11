import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { hasStaffAppointmentHistoryCapacity, StaffAppointment, StaffSelfServiceReceipt } from '../models/staffSelfService';
import Student from '../models/student';
import User from '../models/user';
import { PERMISSIONS, type Permission } from '../constants/permissions';
import { ROLE_PERMISSIONS } from '../constants/rolePermissions';
import type { JwtPayload } from './jwt.service';
import { currentAcademicActor, requireActiveAcademicBranch } from './teacher-scope.service';
import { withPrincipalWriteAuthority } from './principal-write-access.service';
import { notifyAppointmentParty } from './parent-appointment.service';
import { syncAppointmentReminders } from './appointment-reminders.service';
import { schoolDateTime, schoolTimezone, scheduleDate } from './school-date.service';
import { objectBody, objectIdField, RequestContractError, textField } from '../utils/request-validation';

const concealed = () => new RequestContractError(404, 'Appointment is unavailable or outside your scope');
const conflict = (message: string) => new RequestContractError(409, message);
const operation = (value: unknown) => {
  const result = textField(value, 'operation ID', 100, 12);
  if (!/^[A-Za-z0-9_-]+$/.test(result)) throw new RequestContractError(400, 'Invalid operation ID');
  return result;
};
const revision = (value: unknown) => {
  if (!Number.isSafeInteger(value) || Number(value) < 1) throw new RequestContractError(400, 'Invalid revision');
  return Number(value);
};
const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const requirePermission = (permission: Permission) => {
  if (!ROLE_PERMISSIONS.principal.includes(permission)) throw new RequestContractError(403, 'Principal appointment action is not permitted');
};

async function actorScope(identity: JwtPayload | undefined, permission: Permission) {
  requirePermission(permission);
  const actor = await currentAcademicActor(identity);
  if (actor.role !== 'principal') throw new RequestContractError(403, 'Principal scope is required');
  const branchId = await requireActiveAcademicBranch(actor.branchId?.toString());
  return { actorId: String(actor._id), branchId };
}

function range(input: Record<string, unknown>) {
  const date = scheduleDate(input.date);
  const time = (value: unknown) => {
    if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new RequestContractError(400, 'Use HH:mm for meeting times');
    return value;
  };
  const startTime = time(input.startTime), endTime = time(input.endTime);
  if (startTime >= endTime) throw new RequestContractError(400, 'Meeting end must be after its start');
  return { date, startTime, endTime };
}
const requireFuture = (slot: { date: string; startTime: string }) => {
  const now = schoolDateTime();
  if (slot.date < now.date || slot.date === now.date && slot.startTime <= now.time) throw conflict('Choose a future meeting time');
};

async function dto(row: NonNullable<Awaited<ReturnType<typeof StaffAppointment.findOne>>>, branchId: string) {
  const actor = await User.findOne().where('_id').equals(String(row.teacherId)).where('branchId').equals(branchId).where('role').equals('principal').where('isActive').equals(true).read('primary').select('fullName').lean();
  if (!actor || row.staffRole !== 'principal') throw concealed();
  const student = row.studentId ? await Student.findOne().where('_id').equals(String(row.studentId)).where('branchId').equals(branchId).read('primary').select('userId').lean() : null;
  const studentUser = student?.userId ? await User.findOne().where('_id').equals(String(student.userId)).where('branchId').equals(branchId).where('role').equals('student').where('isActive').equals(true).read('primary').select('fullName').lean() : null;
  return {
    appointmentId: String(row._id), staffName: actor.fullName, staffRole: 'principal' as const,
    title: row.title, date: row.date, startTime: row.startTime, endTime: row.endTime,
    status: row.status, revision: row.revision, studentName: studentUser?.fullName ?? null,
    parentReason: row.parentReason ?? null,
    history: row.history.map(item => ({ action: item.action, date: item.date, startTime: item.startTime, endTime: item.endTime, createdAt: item.createdAt })),
  };
}

export async function listPrincipalAppointments(identity: JwtPayload | undefined, id?: unknown) {
  const scope = await actorScope(identity, PERMISSIONS.PRINCIPAL_APPOINTMENTS_VIEW);
  const rows = await StaffAppointment.find({ branchId: scope.branchId, teacherId: scope.actorId, staffRole: 'principal', ...(id === undefined ? {} : { _id: objectIdField(id, 'appointment ID') }) })
    .select('+parentReason').read('primary').sort({ date: 1, startTime: 1 }).limit(501);
  if (id !== undefined && !rows.length) throw concealed();
  return { items: await Promise.all(rows.map(row => dto(row, scope.branchId))), timezone: schoolTimezone(), today: schoolDateTime().date };
}

export async function getPrincipalAppointment(identity: JwtPayload | undefined, id: unknown) {
  const result = await listPrincipalAppointments(identity, id);
  return result.items[0]!;
}

export async function offerPrincipalAppointment(identity: JwtPayload | undefined, token: string, raw: unknown) {
  const body = objectBody(raw, ['title', 'date', 'startTime', 'endTime', 'clientOperationId']);
  const slot = range(body), title = textField(body.title, 'meeting title', 120, 3), op = operation(body.clientOperationId);
  const fp = fingerprint({ action: 'principal_offer', title, slot });
  const scope = await actorScope(identity, PERMISSIONS.PRINCIPAL_APPOINTMENTS_MANAGE_OWN);
  return withPrincipalWriteAuthority({ actorId: scope.actorId, branchId: scope.branchId, token }, PERMISSIONS.PRINCIPAL_APPOINTMENTS_MANAGE_OWN, async session => {
    const prior = await StaffSelfServiceReceipt.findOne({ teacherId: scope.actorId, clientOperationId: op }).session(session);
    if (prior) {
      if (prior.fingerprint !== fp || String(prior.branchId) !== scope.branchId) throw conflict('Operation ID was already used for a different request');
      const replay = await StaffAppointment.findOne({ _id: prior.resultId, branchId: scope.branchId, teacherId: scope.actorId, staffRole: 'principal' }).select('+parentReason').session(session);
      if (!replay) throw concealed();
      return dto(replay, scope.branchId);
    }
    requireFuture(slot);
    if (await StaffAppointment.exists({ branchId: scope.branchId, teacherId: scope.actorId, staffRole: 'principal', status: { $in: ['available', 'confirmed'] }, date: slot.date, startTime: { $lt: slot.endTime }, endTime: { $gt: slot.startTime } }).session(session)) throw conflict('This time overlaps another Principal appointment');
    const offeredEvent = { action: 'offered' as const, ...slot, createdAt: new Date(), actorUserId: new Types.ObjectId(scope.actorId) };
    if (!hasStaffAppointmentHistoryCapacity(0, offeredEvent, 'ordinary')) throw conflict('Appointment history event is invalid');
    const [row] = await StaffAppointment.create([{ branchId: scope.branchId, teacherId: scope.actorId, staffRole: 'principal', title, ...slot, status: 'available', revision: 1, history: [offeredEvent] }], { session });
    await StaffSelfServiceReceipt.create([{ branchId: scope.branchId, teacherId: scope.actorId, clientOperationId: op, fingerprint: fp, resultId: row!._id }], { session });
    return dto(row!, scope.branchId);
  });
}

export async function changePrincipalAppointment(identity: JwtPayload | undefined, token: string, id: unknown, action: 'cancel' | 'reschedule' | 'complete' | 'no-show' | 'correct-no-show', raw: unknown) {
  const allowed = action === 'reschedule' ? ['date', 'startTime', 'endTime'] : action === 'no-show' || action === 'correct-no-show' ? ['reason'] : [];
  const body = objectBody(raw, [...allowed, 'revision', 'clientOperationId']);
  const expected = revision(body.revision), op = operation(body.clientOperationId), appointmentId = objectIdField(id, 'appointment ID');
  const nextRange = action === 'reschedule' ? range(body) : undefined;
  const reason = action === 'no-show' || action === 'correct-no-show' ? textField(body.reason, action === 'no-show' ? 'no-show reason' : 'correction reason', 500, 3) : undefined;
  const fp = fingerprint({ action, appointmentId, expected, nextRange, reason });
  const scope = await actorScope(identity, PERMISSIONS.PRINCIPAL_APPOINTMENTS_MANAGE_OWN);
  return withPrincipalWriteAuthority({ actorId: scope.actorId, branchId: scope.branchId, token }, PERMISSIONS.PRINCIPAL_APPOINTMENTS_MANAGE_OWN, async session => {
    const prior = await StaffSelfServiceReceipt.findOne({ teacherId: scope.actorId, clientOperationId: op }).session(session);
    if (prior) {
      if (prior.fingerprint !== fp || String(prior.branchId) !== scope.branchId) throw conflict('Operation ID was already used for a different request');
      const replay = await StaffAppointment.findOne({ _id: prior.resultId, branchId: scope.branchId, teacherId: scope.actorId, staffRole: 'principal' }).select('+parentReason').session(session);
      if (!replay) throw concealed();
      return dto(replay, scope.branchId);
    }
    const row = await StaffAppointment.findOne({ _id: appointmentId, branchId: scope.branchId, teacherId: scope.actorId, staffRole: 'principal' }).select('+parentReason').session(session);
    if (!row) throw concealed();
    if (row.revision !== expected) throw conflict('Appointment changed. Reload before trying again');
    if (action === 'cancel') {
      if (row.status !== 'confirmed' || !row.parentUserId) throw conflict('Only a booked future appointment can be cancelled');
      requireFuture(row); row.status = 'cancelled';
    } else if (action === 'reschedule') {
      if (row.status !== 'confirmed' || !row.parentUserId) throw conflict('Only a booked appointment can be rescheduled');
      requireFuture(row); requireFuture(nextRange!);
      if (await StaffAppointment.exists({ _id: { $ne: row._id }, branchId: scope.branchId, teacherId: scope.actorId, staffRole: 'principal', status: { $in: ['available', 'confirmed'] }, date: nextRange!.date, startTime: { $lt: nextRange!.endTime }, endTime: { $gt: nextRange!.startTime } }).session(session)) throw conflict('This time overlaps another Principal appointment');
      Object.assign(row, nextRange);
    } else if (action === 'correct-no-show') {
      if (row.status !== 'no_show') throw conflict('Only a no-show appointment can be corrected');
      row.status = 'no_show_corrected';
    } else {
      const now = schoolDateTime();
      if (row.status !== 'confirmed' || row.date > now.date || row.date === now.date && row.endTime > now.time) throw conflict('Only a finished confirmed appointment may be completed or recorded as no-show');
      row.status = action === 'complete' ? 'completed' : 'no_show';
    }
    const historyEvent = { action: action === 'no-show' ? 'no_show' as const : action === 'correct-no-show' ? 'no_show_corrected' as const : row.status, date: row.date, startTime: row.startTime, endTime: row.endTime, createdAt: new Date(), actorUserId: new Types.ObjectId(scope.actorId), ...(reason ? { reason } : {}) };
    const historyTransition = action === 'no-show' ? 'no-show' : action === 'reschedule' ? 'ordinary' : 'terminal';
    if (!hasStaffAppointmentHistoryCapacity(row.history.length, historyEvent, historyTransition)) throw conflict('Appointment history capacity requires a terminal action or supported archive');
    row.revision++;
    row.history.push(historyEvent);
    await row.save({ session });
    await StaffSelfServiceReceipt.create([{ branchId: scope.branchId, teacherId: scope.actorId, clientOperationId: op, fingerprint: fp, resultId: row._id }], { session });
    await syncAppointmentReminders(session, row);
    if (row.parentUserId && ['cancel', 'reschedule'].includes(action)) {
      try { await notifyAppointmentParty(session, row, row.parentUserId, 'parent', action === 'reschedule' ? 'appointment_rescheduled' : 'appointment_cancelled'); }
      catch (error) { if (!(error instanceof RequestContractError && [403, 404].includes(error.status))) throw error; }
      await notifyAppointmentParty(session, row, row.teacherId, 'principal', action === 'reschedule' ? 'appointment_rescheduled' : 'appointment_cancelled');
    }
    return dto(row, scope.branchId);
  });
}
