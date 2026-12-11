import { createHash } from 'node:crypto';
import mongoose, { Types, type ClientSession } from 'mongoose';
import Branch from '../models/branch';
import { Notification } from '../models/notification';
import { hasStaffAppointmentHistoryCapacity, ParentAppointmentReceipt, StaffAppointment } from '../models/staffSelfService';
import Session from '../models/session';
import { StudentEnrollment } from '../models/studentEnrollment';
import Student from '../models/student';
import SchoolClass from '../models/schoolClass';
import Section from '../models/section';
import Subject from '../models/subject';
import { AcademicPeriod } from '../models/academicPeriod';
import TeacherAssignment from '../models/teacherAssignment';
import User from '../models/user';
import { parentActor, resolveVerifiedParentChild } from './parent-scope.service';
import { verifyAccessToken, type JwtPayload } from './jwt.service';
import { addScheduleDays, schoolDateTime, schoolTimezone } from './school-date.service';
import { objectBody, objectIdField, textField, RequestContractError } from '../utils/request-validation';
import { syncAppointmentReminders } from './appointment-reminders.service';
import { CounselorAppointmentAssignment } from '../models/counselorAppointmentAssignment';

const unavailable = () => new RequestContractError(404, 'Appointment is unavailable or outside your scope');
const conflict = (message: string) => new RequestContractError(409, message);
const PARENT_APPOINTMENT_LOOKAHEAD_DAYS = 90;
const MAX_PARENT_APPOINTMENT_ITEMS = 500;
const operation = (value: unknown) => {
  const id = textField(value, 'operation ID', 100, 12);
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new RequestContractError(400, 'Invalid operation ID');
  return id;
};
const revision = (value: unknown) => {
  if (!Number.isSafeInteger(value) || Number(value) < 1) throw new RequestContractError(400, 'Invalid revision');
  return Number(value);
};
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function fence(session: ClientSession, collection: string, id: unknown) {
  const result = await mongoose.connection.collection(collection).updateOne(
    { _id: new Types.ObjectId(objectIdField(String(id), 'authority reference')) },
    { $inc: { __v: 1 } },
    { session },
  );
  if (!result.matchedCount) throw unavailable();
}

async function currentParentScope(identity: JwtPayload | undefined, studentId: unknown, session?: ClientSession) {
  const parent = await parentActor(identity);
  const child = await resolveVerifiedParentChild(parent, studentId, session);
  return { parent, child };
}

async function withParentAppointment<T>(
  identity: JwtPayload | undefined,
  token: string,
  studentId: unknown,
  write: (session: ClientSession, scope: Awaited<ReturnType<typeof currentParentScope>>) => Promise<T>,
) {
  const initial = await currentParentScope(identity, studentId);
  const parentId = String(initial.parent.actor._id);
  if (identity?.role !== 'parent' || identity.userId !== parentId) throw new RequestContractError(401, 'Authentication changed');
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      const decoded = verifyAccessToken(token);
      if (decoded.userId !== parentId || decoded.role !== 'parent') throw new RequestContractError(401, 'Authentication changed');
      const login = await Session.collection.updateOne(
        { token, userId: new Types.ObjectId(parentId), role: 'parent', isRevoked: false },
        { $inc: { __v: 1 } },
        { session },
      );
      if (!login.matchedCount) throw new RequestContractError(401, 'Session is unavailable');
      for (const [collection, id] of [
        [User.collection.name, parentId],
        [Branch.collection.name, initial.parent.branchId],
        ['parentstudentlinks', initial.child.link._id],
        [Student.collection.name, initial.child.scope.student._id],
        [StudentEnrollment.collection.name, initial.child.scope.enrollment._id],
        [SchoolClass.collection.name, initial.child.scope.enrollment.classId],
        [Section.collection.name, initial.child.scope.enrollment.sectionId],
        [AcademicPeriod.collection.name, initial.child.scope.enrollment.academicPeriodId],
        [User.collection.name, initial.child.scope.student.userId],
        [User.collection.name, initial.child.link.verifiedBy],
      ] as const) await fence(session, collection, id);
      const current = await currentParentScope(identity, studentId, session);
      if (
        String(current.parent.actor._id) !== parentId ||
        String(current.parent.branchId) !== String(initial.parent.branchId) ||
        String(current.child.link._id) !== String(initial.child.link._id) ||
        String(current.child.scope.enrollment._id) !== String(initial.child.scope.enrollment._id)
      ) throw unavailable();
      const result = await write(session, current);
      const final = await currentParentScope(identity, studentId, session);
      if (
        String(final.child.link._id) !== String(current.child.link._id) ||
        String(final.child.scope.enrollment._id) !== String(current.child.scope.enrollment._id)
      ) throw unavailable();
      verifyAccessToken(token);
      return result;
    }, { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } finally {
    await session.endSession();
  }
}

const future = (row: { date: string; startTime: string }) => {
  const now = schoolDateTime();
  if (row.date < now.date || (row.date === now.date && row.startTime <= now.time)) throw conflict('This appointment time has passed');
};
const recipientRoleForStaff = (role: string | undefined): 'teacher' | 'principal' | 'counselor' =>
  role === 'principal' ? 'principal' : role === 'counselor' ? 'counselor' : 'teacher';
const childEnrollment = (scope: Awaited<ReturnType<typeof currentParentScope>>) => ({
  classId: scope.child.scope.enrollment.classId,
  sectionId: scope.child.scope.enrollment.sectionId,
  _id: scope.child.scope.enrollment._id,
  studentId: scope.child.scope.student._id,
});

async function eligibleAssignment(
  session: ClientSession,
  branchId: string,
  enrollment: { classId: unknown; sectionId: unknown; _id?: unknown; studentId?: unknown },
  teacherId: unknown,
) {
  const now = new Date();
  const assignments = await TeacherAssignment.find()
    .where('branchId').equals(branchId)
    .where('teacherId').equals(String(teacherId))
    .where('classId').equals(String(enrollment.classId))
    .where('sectionId').equals(String(enrollment.sectionId))
    .where('isActive').equals(true)
    .where('validFrom').lte(now.getTime())
    .or([{ validUntil: null }, { validUntil: { $gt: now } }])
    .session(session).read('primary');
  const activeSubjects = new Set((await Subject.find({
    _id: { $in: assignments.map(item => item.subjectId) },
    branchId,
    isActive: true,
  }).select('_id').session(session).read('primary').lean()).map(item => String(item._id)));
  const assignment = assignments.find(item => activeSubjects.has(String(item.subjectId)));
  if (!assignment) throw unavailable();
  await fence(session, TeacherAssignment.collection.name, assignment._id);
  const teacher = await User.findOne().where('_id').equals(String(teacherId)).where('role').equals('teacher').where('branchId').equals(branchId).where('isActive').equals(true).session(session).read('primary').select('fullName');
  if (!teacher) throw unavailable();
  await fence(session, User.collection.name, teacher.id);
  return { assignment, teacher };
}

async function eligibleAppointmentStaff(
  session: ClientSession,
  branchId: string,
  enrollment: { classId: unknown; sectionId: unknown; _id?: unknown; studentId?: unknown },
  staffId: unknown,
  staffRole?: string,
) {
  if (staffRole === 'principal') {
    const principal = await User.findOne().where('_id').equals(String(staffId)).where('branchId').equals(branchId).where('role').equals('principal').where('isActive').equals(true).session(session).read('primary').select('fullName');
    if (!principal) throw unavailable();
    await fence(session, User.collection.name, String(staffId));
    return { assignment: undefined, teacher: principal };
  }
  if (staffRole === 'counselor') {
    if (!enrollment.studentId || !enrollment._id) throw unavailable();
    const [counselor, currentEnrollment, assignment] = await Promise.all([
      User.findOne().where('_id').equals(String(staffId)).where('branchId').equals(branchId).where('role').equals('counselor').where('isActive').equals(true).session(session).read('primary').select('_id'),
      StudentEnrollment.findOne().where('_id').equals(String(enrollment._id)).where('studentId').equals(String(enrollment.studentId)).where('branchId').equals(branchId).where('status').equals('active').where('effectiveFrom').lte(Date.now()).where('effectiveTo').equals(null).session(session).read('primary').select('_id'),
      CounselorAppointmentAssignment.findOne().where('branchId').equals(branchId).where('counselorId').equals(String(staffId)).where('studentId').equals(String(enrollment.studentId)).where('enrollmentId').equals(String(enrollment._id)).where('status').equals('active').session(session).read('primary'),
    ]);
    if (!counselor || !currentEnrollment || !assignment) throw unavailable();
    await fence(session, CounselorAppointmentAssignment.collection.name, assignment._id);
    await fence(session, User.collection.name, staffId);
    await fence(session, StudentEnrollment.collection.name, currentEnrollment._id);
    return { assignment: undefined, teacher: counselor };
  }
  return eligibleAssignment(session, branchId, enrollment, staffId);
}

async function appointmentDto(
  row: NonNullable<Awaited<ReturnType<typeof StaffAppointment.findOne>>>,
  parentName: string,
) {
  const staffRole = row.staffRole === 'principal' ? 'principal' : row.staffRole === 'counselor' ? 'counselor' : 'teacher';
  const teacher = await User.findOne().where('_id').equals(String(row.teacherId)).where('role').equals(staffRole).where('branchId').equals(String(row.branchId)).where('isActive').equals(true).select('fullName').read('primary').lean();
  if (!teacher) throw unavailable();
  const now = schoolDateTime();
  const isFuture = row.date > now.date || (row.date === now.date && row.startTime > now.time);
  return {
    appointmentId: String(row._id),
    teacherName: teacher.fullName,
    staffName: teacher.fullName,
    staffRole,
    title: row.title,
    date: row.date,
    startTime: row.startTime,
    endTime: row.endTime,
    status: row.status,
    revision: row.revision,
    parentReason: row.parentReason ?? null,
    history: row.history.filter(item => item.action !== 'private_followup_updated').map(item => ({
      action: item.action,
      date: item.date,
      startTime: item.startTime,
      endTime: item.endTime,
      createdAt: item.createdAt,
    })),
    canCancel: row.status === 'confirmed' && String(row.parentUserId) === parentName && row.enrollmentId != null && isFuture,
    canReschedule: row.status === 'confirmed' && String(row.parentUserId) === parentName && row.enrollmentId != null && isFuture,
  };
}

export async function listParentAppointments(identity: JwtPayload | undefined, studentId: unknown) {
  const { parent, child } = await currentParentScope(identity, studentId);
  const now = new Date();
  const today = schoolDateTime().date;
  const availabilityThrough = addScheduleDays(today, PARENT_APPOINTMENT_LOOKAHEAD_DAYS);
  const assignments = await TeacherAssignment.find({
    branchId: parent.branchId,
    classId: child.scope.enrollment.classId,
    sectionId: child.scope.enrollment.sectionId,
    isActive: true,
    validFrom: { $lte: now },
    $or: [{ validUntil: null }, { validUntil: { $gt: now } }],
  }).select('teacherId subjectId').read('primary').lean();
  const activeSubjectIds = new Set((await Subject.find({
    _id: { $in: assignments.map(item => item.subjectId) },
    branchId: parent.branchId,
    isActive: true,
  }).select('_id').read('primary').lean()).map(item => String(item._id)));
  const assignedTeacherIds = [...new Set(assignments
    .filter(item => activeSubjectIds.has(String(item.subjectId)))
    .map(item => String(item.teacherId)))];
  const teacherIds = (await User.find().where('_id').in(assignedTeacherIds).where('branchId').equals(parent.branchId).where('role').equals('teacher').where('isActive').equals(true)
    .select('_id').read('primary').lean()).map(item => String(item._id));
  const principalIds = (await User.find().where('branchId').equals(parent.branchId).where('role').equals('principal').where('isActive').equals(true).select('_id').read('primary').lean()).map(item => String(item._id));
  const counselorAssignments = await CounselorAppointmentAssignment.find({ branchId: parent.branchId, studentId: child.scope.student._id, enrollmentId: child.scope.enrollment._id, status: 'active' }).select('counselorId').read('primary').lean();
  const counselorIds = (await User.find().where('_id').in(counselorAssignments.map(item => item.counselorId)).where('branchId').equals(parent.branchId).where('role').equals('counselor').where('isActive').equals(true).select('_id').read('primary').lean()).map(item => String(item._id));
  const available = teacherIds.length || principalIds.length || counselorIds.length
    ? await StaffAppointment.find({ branchId: parent.branchId, $or: [
      { staffRole: 'teacher', teacherId: { $in: teacherIds } },
      { staffRole: { $exists: false }, teacherId: { $in: teacherIds } },
      { staffRole: 'principal', teacherId: { $in: principalIds } },
      { staffRole: 'counselor', teacherId: { $in: counselorIds } },
    ], status: 'available', date: { $gte: today, $lte: availabilityThrough } }).select('+parentReason').sort({ date: 1, startTime: 1 }).limit(MAX_PARENT_APPOINTMENT_ITEMS + 1).read('primary')
    : [];
  if (available.length > MAX_PARENT_APPOINTMENT_ITEMS) throw conflict('Appointment availability exceeds the safe display limit');
  const own = await StaffAppointment.find({
    branchId: parent.branchId,
    studentId: child.scope.student._id,
    parentUserId: parent.actor._id,
    enrollmentId: child.scope.enrollment._id,
  }).select('+parentReason').sort({ date: -1, startTime: -1 }).limit(MAX_PARENT_APPOINTMENT_ITEMS).read('primary');
  const availableIds = new Set(available.map(item => String(item._id)));
  const rows = [...available, ...own.filter(item => !availableIds.has(String(item._id)))];
  const items = [];
  for (const row of rows) {
    if (row.status === 'available') {
      try { future(row); } catch { continue; }
    }
    items.push(await appointmentDto(row, String(parent.actor._id)));
  }
  return { items, student: { studentId: String(child.scope.student._id), enrollmentId: String(child.scope.enrollment._id), className: child.scope.schoolClass.name, sectionName: child.scope.section.name }, timezone: schoolTimezone(), today, availabilityThrough };
}

async function priorReceipt(session: ClientSession, parentId: unknown, op: string, fp: string) {
  const prior = await ParentAppointmentReceipt.findOne().where('parentUserId').equals(String(parentId)).where('clientOperationId').equals(op).session(session);
  if (prior && prior.fingerprint !== fp) throw conflict('Operation ID was already used for a different request');
  return prior;
}
async function saveReceipt(session: ClientSession, row: NonNullable<Awaited<ReturnType<typeof StaffAppointment.findOne>>>, parentId: unknown, op: string, fp: string) {
  await ParentAppointmentReceipt.create([{ branchId: new Types.ObjectId(String(row.branchId)), teacherId: new Types.ObjectId(String(row.teacherId)), parentUserId: new Types.ObjectId(objectIdField(String(parentId), 'Parent ID')), clientOperationId: op, fingerprint: fp, resultId: new Types.ObjectId(String(row._id)) }], { session });
}

export async function notifyAppointmentParty(session: ClientSession, row: NonNullable<Awaited<ReturnType<typeof StaffAppointment.findOne>>>, recipientId: unknown, role: 'parent' | 'teacher' | 'principal' | 'counselor', eventType: string) {
  if (!session.inTransaction()) throw unavailable();
  if (!row.studentId || !row.enrollmentId) return;
  if (role === 'parent') {
    if (String(row.parentUserId) !== String(recipientId)) throw unavailable();
    const scope = await currentParentScope({ userId: String(recipientId), role: 'parent' }, String(row.studentId), session);
    if (String(scope.parent.branchId) !== String(row.branchId) || String(scope.child.scope.enrollment._id) !== String(row.enrollmentId)) throw unavailable();
    for (const [collection, id] of [
      [User.collection.name, recipientId],
      [Branch.collection.name, row.branchId],
      ['parentstudentlinks', scope.child.link._id],
      [Student.collection.name, scope.child.scope.student._id],
      [StudentEnrollment.collection.name, scope.child.scope.enrollment._id],
      [SchoolClass.collection.name, scope.child.scope.enrollment.classId],
      [Section.collection.name, scope.child.scope.enrollment.sectionId],
      [AcademicPeriod.collection.name, scope.child.scope.enrollment.academicPeriodId],
      [User.collection.name, scope.child.link.verifiedBy],
    ] as const) await fence(session, collection, id);
    const rechecked = await currentParentScope({ userId: String(recipientId), role: 'parent' }, String(row.studentId), session);
    if (String(rechecked.child.link._id) !== String(scope.child.link._id) || String(rechecked.child.scope.enrollment._id) !== String(row.enrollmentId)) throw unavailable();
  } else if (role === 'teacher') {
    if (row.staffRole === 'principal' || String(row.teacherId) !== String(recipientId)) throw unavailable();
    await eligibleAssignment(session, String(row.branchId), { classId: row.classId, sectionId: row.sectionId }, recipientId);
  } else if (role === 'principal') {
    if (row.staffRole !== 'principal' || String(row.teacherId) !== String(recipientId)) throw unavailable();
    const principal = await User.findOne().where('_id').equals(String(recipientId)).where('branchId').equals(String(row.branchId)).where('role').equals('principal').where('isActive').equals(true).session(session).read('primary').select('_id');
    if (!principal) throw unavailable();
    await fence(session, User.collection.name, String(recipientId));
  } else {
    if (row.staffRole !== 'counselor' || String(row.teacherId) !== String(recipientId) || !row.studentId || !row.enrollmentId) throw unavailable();
    await eligibleAppointmentStaff(session, String(row.branchId), { classId: row.classId, sectionId: row.sectionId, studentId: row.studentId, _id: row.enrollmentId }, recipientId, 'counselor');
  }
  const availableAt = new Date();
  const content = {
    recipientUserId: new Types.ObjectId(objectIdField(String(recipientId), 'recipient')),
    recipientRole: role,
    branchId: row.branchId,
    sourceType: 'staff_appointment' as const,
    sourceId: row._id,
    sourceRevision: row.revision,
    eventType,
    category: 'communication' as const,
    title: 'Parent-Teacher appointment',
    body: 'An appointment has been updated. Open the School-App to review the current details.',
    deepLinkType: 'staff_appointment' as const,
    deepLinkTargetId: row._id,
    deepLinkScopeId: row.studentId,
    deepLinkEnrollmentId: row.enrollmentId,
    priority: 'normal' as const,
    availableAt,
  };
  const fingerprint = hash(content);
  const existing = await Notification.findOne().where('recipientUserId').equals(String(recipientId)).where('sourceType').equals(content.sourceType).where('sourceId').equals(String(row._id)).where('sourceRevision').equals(row.revision).where('eventType').equals(eventType).select('+fingerprint').session(session);
  if (existing) {
    if (existing.fingerprint !== fingerprint) throw conflict('Appointment notification identity conflict');
    return;
  }
  await Notification.create([{ ...content, branchId: new Types.ObjectId(String(row.branchId)), sourceId: new Types.ObjectId(String(row._id)), deepLinkTargetId: new Types.ObjectId(String(row._id)), deepLinkScopeId: new Types.ObjectId(String(row.studentId)), deepLinkEnrollmentId: new Types.ObjectId(String(row.enrollmentId)), operationId: `${eventType}:${row._id}:${row.revision}:${recipientId}`, fingerprint }], { session });
}

export async function bookParentAppointment(
  identity: JwtPayload | undefined,
  token: string,
  studentId: unknown,
  appointmentIdValue: unknown,
  raw: unknown,
) {
  const input = objectBody(raw, ['revision', 'clientOperationId', 'reason']);
  const expected = revision(input.revision), op = operation(input.clientOperationId), reason = textField(input.reason, 'meeting reason', 500, 3);
  const id = objectIdField(appointmentIdValue, 'appointment ID');
  const fp = hash({ action: 'book', id, expected, reason });
  return withParentAppointment(identity, token, studentId, async (session, scope) => {
    const prior = await priorReceipt(session, scope.parent.actor._id, op, fp);
    if (prior) {
      const replay = await StaffAppointment.findOne({ _id: prior.resultId, branchId: scope.parent.branchId, studentId: scope.child.scope.student._id, parentUserId: scope.parent.actor._id }).select('+parentReason').session(session);
      if (!replay) throw unavailable();
      return appointmentDto(replay, String(scope.parent.actor._id));
    }
    const row = await StaffAppointment.findOne({ _id: id, branchId: scope.parent.branchId, status: 'available' }).select('+parentReason').session(session);
    if (!row) {
      // A still-authorized Parent may be told that an eligible slot was just
      // taken, without learning who booked it. Foreign Branch or unassigned
      // Teacher records remain indistinguishable from unavailable IDs.
      const current = await StaffAppointment.findOne({ _id: id, branchId: scope.parent.branchId }).session(session).read('primary');
      if (current?.status === 'confirmed' && String(current.studentId) === String(scope.child.scope.student._id) && String(current.enrollmentId) === String(scope.child.scope.enrollment._id)) {
        await eligibleAppointmentStaff(session, String(scope.parent.branchId), childEnrollment(scope), current.teacherId, current.staffRole);
        throw conflict('This appointment slot is no longer available');
      }
      throw unavailable();
    }
    if (row.revision !== expected) throw conflict('Slot changed. Reload before booking');
    future(row);
    const { teacher } = await eligibleAppointmentStaff(session, String(scope.parent.branchId), childEnrollment(scope), row.teacherId, row.staffRole);
    row.status = 'confirmed';
    row.studentId = scope.child.scope.student._id;
    row.classId = scope.child.scope.enrollment.classId;
    row.sectionId = scope.child.scope.enrollment.sectionId;
    row.subjectId = undefined;
    row.parentUserId = scope.parent.actor._id;
    row.enrollmentId = scope.child.scope.enrollment._id;
    row.parentReason = reason;
    const historyEvent = { action: 'parent_booked' as const, date: row.date, startTime: row.startTime, endTime: row.endTime, createdAt: new Date(), actorUserId: scope.parent.actor._id };
    if (!hasStaffAppointmentHistoryCapacity(row.history.length, historyEvent, 'ordinary')) throw conflict('Appointment history capacity is unavailable');
    row.revision++;
    row.history.push(historyEvent);
    await row.save({ session });
    await saveReceipt(session, row, scope.parent.actor._id, op, fp);
    await notifyAppointmentParty(session, row, scope.parent.actor._id, 'parent', 'appointment_booked');
    await notifyAppointmentParty(session, row, teacher.id, recipientRoleForStaff(row.staffRole), 'appointment_booked');
    await syncAppointmentReminders(session, row);
    return appointmentDto(row, String(scope.parent.actor._id));
  });
}

export async function cancelParentAppointment(
  identity: JwtPayload | undefined,
  token: string,
  studentId: unknown,
  appointmentIdValue: unknown,
  raw: unknown,
) {
  const input = objectBody(raw, ['revision', 'clientOperationId']);
  const expected = revision(input.revision), op = operation(input.clientOperationId), id = objectIdField(appointmentIdValue, 'appointment ID');
  const fp = hash({ action: 'parent_cancel', id, expected });
  return withParentAppointment(identity, token, studentId, async (session, scope) => {
    const prior = await priorReceipt(session, scope.parent.actor._id, op, fp);
    if (prior) {
      const replay = await StaffAppointment.findOne({ _id: prior.resultId, branchId: scope.parent.branchId, studentId: scope.child.scope.student._id, parentUserId: scope.parent.actor._id }).select('+parentReason').session(session);
      if (!replay) throw unavailable();
      return appointmentDto(replay, String(scope.parent.actor._id));
    }
    const row = await StaffAppointment.findOne({ _id: id, branchId: scope.parent.branchId, studentId: scope.child.scope.student._id, parentUserId: scope.parent.actor._id, enrollmentId: scope.child.scope.enrollment._id, status: 'confirmed' }).select('+parentReason').session(session);
    if (!row) throw unavailable();
    if (row.revision !== expected) throw conflict('Appointment changed. Reload before cancelling');
    future(row);
    await eligibleAppointmentStaff(session, String(scope.parent.branchId), childEnrollment(scope), row.teacherId, row.staffRole);
    row.status = 'cancelled';
    const historyEvent = { action: 'parent_cancelled' as const, date: row.date, startTime: row.startTime, endTime: row.endTime, createdAt: new Date(), actorUserId: scope.parent.actor._id };
    if (!hasStaffAppointmentHistoryCapacity(row.history.length, historyEvent, 'terminal')) throw conflict('Appointment history capacity is unavailable');
    row.revision++;
    row.history.push(historyEvent);
    await row.save({ session });
    await saveReceipt(session, row, scope.parent.actor._id, op, fp);
    await notifyAppointmentParty(session, row, scope.parent.actor._id, 'parent', 'appointment_cancelled');
    await notifyAppointmentParty(session, row, row.teacherId, recipientRoleForStaff(row.staffRole), 'appointment_cancelled');
    await syncAppointmentReminders(session, row);
    return appointmentDto(row, String(scope.parent.actor._id));
  });
}

export async function rescheduleParentAppointment(
  identity: JwtPayload | undefined,
  token: string,
  studentId: unknown,
  appointmentIdValue: unknown,
  raw: unknown,
) {
  const input = objectBody(raw, ['revision', 'replacementAppointmentId', 'clientOperationId']);
  const expected = revision(input.revision), op = operation(input.clientOperationId);
  const id = objectIdField(appointmentIdValue, 'appointment ID');
  const replacementId = objectIdField(input.replacementAppointmentId, 'replacement appointment ID');
  if (id === replacementId) throw new RequestContractError(400, 'Choose a different available appointment');
  const fp = hash({ action: 'parent_reschedule', id, replacementId, expected });
  return withParentAppointment(identity, token, studentId, async (session, scope) => {
    const prior = await priorReceipt(session, scope.parent.actor._id, op, fp);
    if (prior) {
      const replay = await StaffAppointment.findOne({
        _id: prior.resultId,
        branchId: scope.parent.branchId,
        studentId: scope.child.scope.student._id,
        parentUserId: scope.parent.actor._id,
        enrollmentId: scope.child.scope.enrollment._id,
      }).select('+parentReason').session(session);
      if (!replay) throw unavailable();
      return appointmentDto(replay, String(scope.parent.actor._id));
    }
    const current = await StaffAppointment.findOne({
      _id: id, branchId: scope.parent.branchId, studentId: scope.child.scope.student._id,
      parentUserId: scope.parent.actor._id, enrollmentId: scope.child.scope.enrollment._id, status: 'confirmed',
    }).select('+parentReason').session(session);
    if (!current) throw unavailable();
    if (current.revision !== expected) throw conflict('Appointment changed. Reload before rescheduling');
    future(current);
    const replacement = await StaffAppointment.findOne({ _id: replacementId, branchId: scope.parent.branchId, status: 'available' }).select('+parentReason').session(session);
    if (!replacement) throw conflict('The replacement time is no longer available');
    future(replacement);
    await eligibleAppointmentStaff(session, String(scope.parent.branchId), childEnrollment(scope), replacement.teacherId, replacement.staffRole);
    await eligibleAppointmentStaff(session, String(scope.parent.branchId), childEnrollment(scope), current.teacherId, current.staffRole);
    const currentHistoryEvent = { action: 'parent_cancelled' as const, date: current.date, startTime: current.startTime, endTime: current.endTime, createdAt: new Date(), actorUserId: scope.parent.actor._id };
    const replacementHistoryEvent = { action: 'parent_booked' as const, date: replacement.date, startTime: replacement.startTime, endTime: replacement.endTime, createdAt: new Date(), actorUserId: scope.parent.actor._id };
    if (!hasStaffAppointmentHistoryCapacity(current.history.length, currentHistoryEvent, 'terminal') ||
      !hasStaffAppointmentHistoryCapacity(replacement.history.length, replacementHistoryEvent, 'ordinary')) throw conflict('Appointment history capacity is unavailable');
    current.status = 'cancelled';
    current.revision++;
    current.history.push(currentHistoryEvent);
    replacement.status = 'confirmed';
    replacement.studentId = scope.child.scope.student._id;
    replacement.classId = scope.child.scope.enrollment.classId;
    replacement.sectionId = scope.child.scope.enrollment.sectionId;
    replacement.subjectId = undefined;
    replacement.parentUserId = scope.parent.actor._id;
    replacement.enrollmentId = scope.child.scope.enrollment._id;
    replacement.parentReason = current.parentReason;
    replacement.revision++;
    replacement.history.push(replacementHistoryEvent);
    await current.save({ session });
    await replacement.save({ session });
    await saveReceipt(session, replacement, scope.parent.actor._id, op, fp);
    await notifyAppointmentParty(session, current, scope.parent.actor._id, 'parent', 'appointment_rescheduled');
    await notifyAppointmentParty(session, current, current.teacherId, recipientRoleForStaff(current.staffRole), 'appointment_rescheduled');
    await notifyAppointmentParty(session, replacement, scope.parent.actor._id, 'parent', 'appointment_booked');
    await notifyAppointmentParty(session, replacement, replacement.teacherId, recipientRoleForStaff(replacement.staffRole), 'appointment_booked');
    await syncAppointmentReminders(session, current);
    await syncAppointmentReminders(session, replacement);
    return appointmentDto(replacement, String(scope.parent.actor._id));
  });
}
