import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { Types } from 'mongoose';
import { state, parentState, parentHttp, oid } from './helpers/parent-workspace.fixture';
import { apiHttp } from './helpers/student-workspace.fixture';
import User from '../src/models/user';
import Session from '../src/models/session';
import TeacherAssignment from '../src/models/teacherAssignment';
import Subject from '../src/models/subject';
import { StudentEnrollment } from '../src/models/studentEnrollment';
import {
  StaffAppointment,
  ParentAppointmentReceipt,
  STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT,
} from '../src/models/staffSelfService';
import { Notification } from '../src/models/notification';
import { generateAccessToken } from '../src/services/jwt.service';
import { registerSession } from '../src/services/session.service';
import { addScheduleDays } from '../src/services/school-date.service';
import { ensureStaffSelfServiceIndexes } from '../src/models/staffSelfService';
import { ensureTeacherNotificationIndexes } from '../src/services/teacher-notification.service';
import { ParentStudentLink } from '../src/models/parentStudentLink';
import { AppointmentReminder } from '../src/models/appointmentReminder';
import { processDueAppointmentReminders } from '../src/services/appointment-reminders.service';
import { PeriodAttendanceRecord } from '../src/models/periodAttendance';

const route = () => `/children/${String(state.student._id)}/appointments`;
let teacher: { _id: Types.ObjectId; token: string; id: string }, otherTeacher: { _id: Types.ObjectId; token: string; id: string };
let subjectId: Types.ObjectId;
const teacherRoot = '/teacher/self-service';
const http = (path = '', body?: unknown, token = parentState.token) => parentHttp(route() + path, token, body);
const op = (id: string, extra: Record<string, unknown> = {}) => ({ revision: 1, clientOperationId: id, reason: 'Discuss current learning progress', ...extra });
const boundedHistory = (length: number, actorId: string, date: string) => Array.from({ length }, (_, index) => ({
  action: index === 0 ? 'offered' : 'rescheduled',
  date,
  startTime: '10:00',
  endTime: '10:30',
  createdAt: new Date(1_700_000_000_000 + index),
  actorUserId: actorId,
}));

before(async () => {
  await ensureStaffSelfServiceIndexes();
  await ensureTeacherNotificationIndexes();
});

async function teacherActor(name: string, email: string) {
  const user = await User.create({ fullName: name, email, password: 'synthetic-password', role: 'teacher', branchId: state.branch._id, isActive: true });
  const token = generateAccessToken(String(user._id), 'teacher');
  await registerSession(String(user._id), token, 'teacher');
  return { _id: user._id, id: String(user._id), token };
}

async function principalActor() {
  const user = await User.create({ fullName: 'Synthetic Principal', email: `principal-${oid()}@test.invalid`, password: 'synthetic-password', role: 'principal', branchId: state.branch._id, isActive: true });
  const token = generateAccessToken(String(user._id), 'principal');
  await registerSession(String(user._id), token, 'principal');
  return { user, token };
}

async function availableSlot(actor = teacher, extra: Record<string, unknown> = {}) {
  return StaffAppointment.create({
    branchId: state.branch._id,
    teacherId: String(actor._id),
    title: 'Learning progress meeting',
    date: addScheduleDays(state.today, 3),
    startTime: '10:00',
    endTime: '10:30',
    status: 'available',
    revision: 1,
    history: [{ action: 'offered', date: addScheduleDays(state.today, 3), startTime: '10:00', endTime: '10:30', createdAt: new Date() }],
    ...extra,
  });
}

async function setupAssignedTeacher() {
  teacher = await teacherActor('Assigned Teacher', `assigned-${oid()}@test.invalid`);
  otherTeacher = await teacherActor('Unassigned Teacher', `unassigned-${oid()}@test.invalid`);
  subjectId = (await Subject.create({ name: 'Mathematics', branchId: state.branch._id }))._id;
  await TeacherAssignment.create({ branchId: state.branch._id, teacherId: teacher._id, classId: state.cls._id, sectionId: state.section._id, subjectId, validFrom: new Date(Date.now() - 86400000), isActive: true, createdBy: parentState.verifier._id, updatedBy: parentState.verifier._id });
}

test('Parent sees only currently assigned Teacher slots and books the exact verified child idempotently', async () => {
  await setupAssignedTeacher();
  const slot = await availableSlot();
  const hidden = await availableSlot(otherTeacher, { startTime: '11:00', endTime: '11:30' });
  const list = await http();
  assert.equal(list.status, 200, JSON.stringify(list.json));
  assert.deepEqual(list.json.data.items.map((item: { appointmentId: string }) => item.appointmentId), [String(slot._id)]);
  const payload = op('parent_book_operation_0001');
  const booked = await http(`/${slot._id}/book`, payload);
  assert.equal(booked.status, 200, JSON.stringify(booked.json));
  assert.equal(booked.json.data.status, 'confirmed');
  assert.equal(await StaffAppointment.countDocuments({ _id: slot._id, studentId: state.student._id, parentUserId: parentState.parent._id, enrollmentId: state.enrollment._id }), 1);
  assert.equal(JSON.stringify(booked.json).includes('privateFollowUp'), false);
  assert.equal(JSON.stringify(booked.json).includes('Private'), false);
  const replay = await http(`/${slot._id}/book`, payload);
  assert.equal(replay.status, 200, JSON.stringify(replay.json));
  assert.equal(replay.json.data.appointmentId, booked.json.data.appointmentId);
  assert.equal((await http(`/${slot._id}/book`, { ...payload, reason: 'Changed reason' })).status, 409);
  assert.equal(await ParentAppointmentReceipt.countDocuments({ parentUserId: parentState.parent._id }), 1);
  assert.equal(await Notification.countDocuments({ sourceId: slot._id }), 2);
  const inbox = await apiHttp('/notifications/me', parentState.token);
  assert.equal(inbox.status, 200);
  assert.equal(inbox.json.data.items.length, 1);
  assert.equal(inbox.json.data.items[0].deepLink.targetId, String(slot._id));
  assert.equal((await apiHttp(`/notifications/${inbox.json.data.items[0].notificationId}`, parentState.token)).status, 200);
  assert.equal((await apiHttp(`/notifications/${inbox.json.data.items[0].notificationId}/read`, parentState.token, { clientOperationId: 'ptm_read_operation_0001' })).status, 200);
  const teacherInbox = await apiHttp('/notifications/me', teacher.token);
  assert.equal(teacherInbox.status, 200);
  assert.equal(teacherInbox.json.data.total, 1);
  assert.ok(!JSON.stringify(inbox.json).includes('Discuss current learning progress'));
  assert.ok(!JSON.stringify(inbox.json).includes('Assigned Teacher'));
  assert.equal(await StaffAppointment.countDocuments({ _id: hidden._id, status: 'available' }), 1);
});

test('parallel Parent bookings of one slot serialize to one winner and one notification pair', async () => {
  await setupAssignedTeacher();
  const slot = await availableSlot();
  await ParentStudentLink.create({ parentUserId: parentState.otherParent._id, studentId: state.student._id, branchId: state.branch._id, relationship: 'mother', status: 'verified', isActive: true, createdBy: parentState.verifier._id, verifiedBy: parentState.verifier._id, verifiedAt: new Date() });
  const [a, b] = await Promise.all([
    http(`/${slot._id}/book`, op('parallel_parent_operation_001')),
    http(`/${slot._id}/book`, op('parallel_parent_operation_002'), parentState.otherToken),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  assert.equal(await StaffAppointment.countDocuments({ _id: slot._id, status: 'confirmed' }), 1);
  assert.equal(await Notification.countDocuments({ sourceId: slot._id, eventType: 'appointment_booked' }), 2);
});

test('inactive subject authority cannot expose or book a Teacher appointment slot', async () => {
  await setupAssignedTeacher();
  const slot = await availableSlot();
  await Subject.updateOne({ _id: subjectId }, { $set: { isActive: false } });
  const list = await http();
  assert.equal(list.status, 200, JSON.stringify(list.json));
  assert.equal(list.json.data.items.some((item: { appointmentId: string }) => item.appointmentId === String(slot._id)), false);
  const attempted = await http(`/${slot._id}/book`, op('inactive_subject_booking_0001'));
  assert.equal(attempted.status, 404);
  assert.equal(await StaffAppointment.countDocuments({ _id: slot._id, status: 'available', revision: 1 }), 1);
});

test('Parent availability is bounded to the advertised future school-date window', async () => {
  await setupAssignedTeacher();
  await availableSlot(teacher, { date: addScheduleDays(state.today, 90), startTime: '10:00', endTime: '10:30' });
  const beyondWindow = await availableSlot(teacher, { date: addScheduleDays(state.today, 91), startTime: '11:00', endTime: '11:30' });
  const list = await http();
  assert.equal(list.status, 200, JSON.stringify(list.json));
  assert.equal(list.json.data.availabilityThrough, addScheduleDays(state.today, 90));
  assert.equal(list.json.data.items.some((item: { appointmentId: string }) => item.appointmentId === String(beyondWindow._id)), false);
});

test('foreign Branch slots and non-Parent roles remain concealed', async () => {
  await setupAssignedTeacher();
  const foreignTeacher = await teacherActor('Foreign Branch Teacher', `foreign-${oid()}@test.invalid`);
  await User.updateOne({ _id: foreignTeacher._id }, { $set: { branchId: state.foreign._id } });
  const foreignSlot = await availableSlot(foreignTeacher, { branchId: state.foreign._id, startTime: '12:00', endTime: '12:30' });
  const list = await http();
  assert.equal(list.status, 200);
  assert.equal(list.json.data.items.some((item: { appointmentId: string }) => item.appointmentId === String(foreignSlot._id)), false);
  assert.equal((await http(`/${foreignSlot._id}/book`, op('foreign_branch_booking_001'))).status, 404);
  assert.equal((await apiHttp(`/parent/me/children/${state.student._id}/appointments`, '')).status, 401);
  assert.equal((await apiHttp(`/parent/me/children/${state.student._id}/appointments`, state.token)).status, 403);
  assert.equal(await StaffAppointment.countDocuments({ _id: foreignSlot._id, status: 'available', revision: 1 }), 1);
});

test('withdrawn current enrollment denies a new booking and leaves the Teacher slot unchanged', async () => {
  await setupAssignedTeacher();
  const slot = await availableSlot();
  await StudentEnrollment.updateOne({ _id: state.enrollment._id }, { $set: { status: 'withdrawn', effectiveTo: new Date() } });
  const result = await http(`/${slot._id}/book`, op('withdrawn_enrollment_booking_001'));
  assert.equal(result.status, 403);
  assert.equal(await StaffAppointment.countDocuments({ _id: slot._id, status: 'available', revision: 1 }), 1);
  assert.equal(await Notification.countDocuments({ sourceId: slot._id }), 0);
});

test('Parent cancellation is revision fenced, idempotent, historical, and releases the slot interval', async () => {
  await setupAssignedTeacher();
  const slot = await availableSlot();
  const booked = await http(`/${slot._id}/book`, op('parent_cancel_book_operation_001'));
  assert.equal(booked.status, 200, JSON.stringify(booked.json));
  const cancel = { revision: 2, clientOperationId: 'parent_cancel_operation_0001' };
  const result = await http(`/${slot._id}/cancel`, cancel);
  assert.equal(result.status, 200, JSON.stringify(result.json));
  assert.equal(result.json.data.status, 'cancelled');
  assert.ok(result.json.data.history.some((entry: { action: string }) => entry.action === 'parent_cancelled'));
  const replay = await http(`/${slot._id}/cancel`, cancel);
  assert.equal(replay.status, 200);
  const offered = await apiHttp(teacherRoot + '/appointments/slots', teacher.token, { title: 'Replacement time', date: addScheduleDays(state.today, 3), startTime: '10:00', endTime: '10:30', clientOperationId: 'teacher_reoffer_operation_001' });
  assert.equal(offered.status, 200, JSON.stringify(offered.json));
  assert.equal(await Notification.countDocuments({ sourceId: slot._id }), 4);
});

test('Parent booking, cancellation and replacement rescheduling honor shared history capacity atomically', async () => {
  await setupAssignedTeacher();

  const fullAvailable = await availableSlot();
  const availableDate = String(fullAvailable.date);
  await StaffAppointment.updateOne({ _id: fullAvailable._id }, { $set: { history: boundedHistory(STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT, teacher.id, availableDate) } });
  const beforeBooking = await StaffAppointment.findById(fullAvailable._id).lean();
  const deniedBooking = await http(`/${fullAvailable._id}/book`, op('parent_capacity_booking_denied_01'));
  assert.equal(deniedBooking.status, 409);
  const afterBooking = await StaffAppointment.findById(fullAvailable._id).lean();
  assert.equal(afterBooking?.status, beforeBooking?.status);
  assert.equal(afterBooking?.revision, beforeBooking?.revision);
  assert.deepEqual(afterBooking?.history, beforeBooking?.history);
  assert.equal(await ParentAppointmentReceipt.countDocuments({ clientOperationId: 'parent_capacity_booking_denied_01' }), 0);
  assert.equal(await Notification.countDocuments({ sourceId: fullAvailable._id }), 0);
  assert.equal(await AppointmentReminder.countDocuments({ appointmentId: fullAvailable._id }), 0);

  const cancelAtCapacity = await availableSlot(teacher, { startTime: '11:00', endTime: '11:30' });
  const bookedForCancel = await http(`/${cancelAtCapacity._id}/book`, op('parent_capacity_cancel_book_01'));
  assert.equal(bookedForCancel.status, 200, JSON.stringify(bookedForCancel.json));
  await StaffAppointment.updateOne({ _id: cancelAtCapacity._id }, { $set: { history: boundedHistory(STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT, teacher.id, String(cancelAtCapacity.date)), revision: 2 } });
  const cancelPayload = { revision: 2, clientOperationId: 'parent_capacity_cancel_01' };
  const cancelled = await http(`/${cancelAtCapacity._id}/cancel`, cancelPayload);
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
  assert.equal(cancelled.json.data.history.length, STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT + 1);
  const cancelReplay = await http(`/${cancelAtCapacity._id}/cancel`, cancelPayload);
  assert.equal(cancelReplay.status, 200, JSON.stringify(cancelReplay.json));
  assert.equal((await StaffAppointment.findById(cancelAtCapacity._id))?.history.length, STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT + 1);
  assert.equal(await ParentAppointmentReceipt.countDocuments({ clientOperationId: cancelPayload.clientOperationId }), 1);
  const cancelConflict = await http(`/${cancelAtCapacity._id}/cancel`, { ...cancelPayload, revision: 3 });
  assert.equal(cancelConflict.status, 409);

  const original = await availableSlot(teacher, { startTime: '12:00', endTime: '12:30' });
  const replacement = await availableSlot(teacher, { date: addScheduleDays(state.today, 5), startTime: '13:00', endTime: '13:30' });
  assert.equal((await http(`/${original._id}/book`, op('parent_capacity_reschedule_book_01'))).status, 200);
  await StaffAppointment.updateOne({ _id: original._id }, { $set: { history: boundedHistory(STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT, teacher.id, String(original.date)), revision: 2 } });
  const reschedulePayload = { revision: 2, replacementAppointmentId: String(replacement._id), clientOperationId: 'parent_capacity_reschedule_01' };
  const rescheduled = await http(`/${original._id}/reschedule`, reschedulePayload);
  assert.equal(rescheduled.status, 200, JSON.stringify(rescheduled.json));
  const oldRow = await StaffAppointment.findById(original._id).lean();
  const newRow = await StaffAppointment.findById(replacement._id).lean();
  assert.equal(oldRow?.status, 'cancelled');
  assert.equal(oldRow?.history.length, STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT + 1);
  assert.equal(newRow?.status, 'confirmed');
  assert.equal(newRow?.history.length, 2);
  const replay = await http(`/${original._id}/reschedule`, reschedulePayload);
  assert.equal(replay.status, 200, JSON.stringify(replay.json));
  assert.equal((await StaffAppointment.findById(original._id))?.history.length, STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT + 1);
  assert.equal((await StaffAppointment.findById(replacement._id))?.history.length, 2);
  assert.equal(await ParentAppointmentReceipt.countDocuments({ clientOperationId: reschedulePayload.clientOperationId }), 1);
  assert.equal(await Notification.countDocuments({ sourceId: replacement._id, eventType: 'appointment_booked' }), 2);
});

test('Teacher private follow-up remains excluded from Parent appointment reads and history', async () => {
  await setupAssignedTeacher();
  const slot = await availableSlot();
  assert.equal((await http(`/${slot._id}/book`, op('private_note_booking_001'))).status, 200);
  const note = await apiHttp(`${teacherRoot}/appointments/${slot._id}/private-follow-up`, teacher.token, {
    revision: 2,
    clientOperationId: 'teacher_private_note_operation_001',
    privateFollowUp: 'PRIVATE STAFF ONLY: discuss classroom support plan',
  });
  assert.equal(note.status, 200, JSON.stringify(note.json));
  assert.equal(note.json.data.privateFollowUp, 'PRIVATE STAFF ONLY: discuss classroom support plan');
  const parent = await http();
  assert.equal(parent.status, 200, JSON.stringify(parent.json));
  assert.equal(JSON.stringify(parent.json).includes('PRIVATE STAFF ONLY'), false);
  assert.equal(JSON.stringify(parent.json).includes('privateFollowUp'), false);
  assert.equal(JSON.stringify(parent.json).includes('private_followup_updated'), false);
});

test('guessed child, unassigned Teacher slot, stale revision, and revoked link/session are concealed or denied', async () => {
  await setupAssignedTeacher();
  const eligible = await availableSlot();
  const unassigned = await availableSlot(otherTeacher, { startTime: '11:00', endTime: '11:30' });
  assert.equal((await http('', undefined, parentState.otherToken)).status, 403);
  assert.equal((await http(`/${state.otherStudent._id}`)).status, 403);
  assert.equal((await apiHttp(`/parent/me/children/${state.student._id}/appointments`, state.token)).status, 403);
  assert.equal((await http(`/${eligible._id}/book`, { ...op('forged_scope_operation_001'), parentUserId: parentState.otherParent._id })).status, 400);
  assert.equal((await apiHttp(`/parent/me/children/${state.student._id}/appointments/${unassigned._id}/book`, parentState.token, op('unassigned_parent_operation_001'))).status, 404);
  assert.equal((await http(`/${eligible._id}/book`, { ...op('stale_parent_operation_001'), revision: 2 })).status, 409);
  await ParentStudentLink.updateOne({ _id: parentState.link._id }, { $set: { status: 'revoked', isActive: false, revokedAt: new Date() } });
  assert.equal((await http()).status, 403);
  await ParentStudentLink.updateOne({ _id: parentState.link._id }, { $set: { status: 'verified', isActive: true, revokedAt: null } });
  await Session.updateMany({ userId: parentState.parent._id }, { $set: { isRevoked: true } });
  assert.equal((await http(`/${eligible._id}/book`, op('revoked_session_operation_001'))).status, 401);
  assert.equal(await StaffAppointment.countDocuments({ _id: eligible._id, status: 'available' }), 1);
});

test('revoked Parent-child authority conceals existing appointment notifications before inbox totals', async () => {
  await setupAssignedTeacher();
  const slot = await availableSlot();
  const booked = await http(`/${slot._id}/book`, op('notification_parent_operation_001'));
  assert.equal(booked.status, 200, JSON.stringify(booked.json));
  assert.equal((await apiHttp('/notifications/me', parentState.token)).json.data.total, 1);
  await ParentStudentLink.updateOne({ _id: parentState.link._id }, { $set: { status: 'revoked', isActive: false, revokedAt: new Date() } });
  const concealed = await apiHttp('/notifications/me', parentState.token);
  assert.equal(concealed.status, 200);
  assert.equal(concealed.json.data.total, 0);
  assert.equal(concealed.json.data.unread, 0);
  assert.equal(concealed.json.data.items.length, 0);
});

test('notification authorization is rechecked for detail and mark-read after relationship revocation', async () => {
  await setupAssignedTeacher();
  const slot = await availableSlot();
  assert.equal((await http(`/${slot._id}/book`, op('notification_revoke_operation_001'))).status, 200);
  const inbox = await apiHttp('/notifications/me', parentState.token);
  const id = inbox.json.data.items[0].notificationId;
  await ParentStudentLink.updateOne({ _id: parentState.link._id }, { $set: { status: 'revoked', isActive: false, revokedAt: new Date() } });
  assert.equal((await apiHttp(`/notifications/${id}`, parentState.token)).status, 404);
  assert.equal((await apiHttp(`/notifications/${id}/read`, parentState.token, { clientOperationId: 'ptm_read_revoked_0001' })).status, 404);
});

test('notification conflict aborts appointment, receipt and notification writes atomically', async () => {
  await setupAssignedTeacher();
  const slot = await availableSlot();
  await Notification.create({
    recipientUserId: parentState.parent._id,
    recipientRole: 'parent',
    branchId: state.branch._id,
    sourceType: 'staff_appointment',
    sourceId: slot._id,
    sourceRevision: 2,
    eventType: 'appointment_booked',
    category: 'communication',
    title: 'Conflicting fixture event',
    body: 'Synthetic',
    deepLinkType: 'staff_appointment',
    deepLinkTargetId: slot._id,
    deepLinkScopeId: state.student._id,
    deepLinkEnrollmentId: state.enrollment._id,
    priority: 'normal',
    availableAt: new Date(),
    operationId: `synthetic_${oid()}`,
    fingerprint: 'deliberately-conflicting-synthetic-fingerprint',
  });
  const result = await http(`/${slot._id}/book`, op('atomic_parent_operation_001'));
  assert.equal(result.status, 409);
  const unchanged = await StaffAppointment.findById(slot._id).select('+parentReason +privateFollowUp');
  assert.equal(unchanged?.status, 'available');
  assert.equal(unchanged?.revision, 1);
  assert.equal(unchanged?.parentUserId, undefined);
  assert.equal(unchanged?.parentReason, undefined);
  assert.equal(await ParentAppointmentReceipt.countDocuments({ parentUserId: parentState.parent._id }), 0);
  assert.equal(await Notification.countDocuments({ sourceId: slot._id, recipientUserId: teacher._id }), 0);
});

test('Principal availability is Branch-scoped, Parent-bookable, and visible only through the participating Principal API', async () => {
  const { user: principal, token } = await principalActor();
  const date = addScheduleDays(state.today, 4);
  const created = await apiHttp('/principal/appointments/slots', token, { title: 'Principal family meeting', date, startTime: '12:00', endTime: '12:30', clientOperationId: 'principal_ptm_offer_operation_01' });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  assert.equal(created.json.data.staffRole, 'principal');
  const row = await StaffAppointment.findById(created.json.data.appointmentId);
  assert.equal(String(row?.teacherId), String(principal._id));
  assert.equal(row?.staffRole, 'principal');
  const list = await http();
  assert.equal(list.status, 200, JSON.stringify(list.json));
  assert.ok(list.json.data.items.some((item: { appointmentId: string; staffRole: string }) => item.appointmentId === String(row?._id) && item.staffRole === 'principal'));
  const booked = await http(`/${row?._id}/book`, op('principal_slot_parent_book_01'));
  assert.equal(booked.status, 200, JSON.stringify(booked.json));
  assert.equal(booked.json.data.status, 'confirmed');
  assert.equal(await Notification.countDocuments({ sourceId: row?._id, recipientUserId: principal._id, eventType: 'appointment_booked' }), 1);
  const principalList = await apiHttp('/principal/appointments', token);
  assert.equal(principalList.status, 200, JSON.stringify(principalList.json));
  assert.equal(principalList.json.data.items.length, 1);
  assert.equal((await apiHttp(`/principal/appointments/${oid()}`, token)).status, 404);
  const wrongRoleActor = await teacherActor('Wrong-role Teacher', `wrong-role-${oid()}@test.invalid`);
  assert.equal((await apiHttp('/principal/appointments', wrongRoleActor.token)).status, 403);
  await StaffAppointment.updateOne({ _id: row?._id }, { $set: { date: addScheduleDays(state.today, -1), startTime: '10:00', endTime: '10:30' } });
  const noShow = await apiHttp(`/principal/appointments/${row?._id}/no-show`, token, { revision: 2, clientOperationId: 'principal_no_show_operation_01', reason: 'Meeting was not attended' });
  assert.equal(noShow.status, 200, JSON.stringify(noShow.json));
  assert.equal(noShow.json.data.status, 'no_show');
  const correction = await apiHttp(`/principal/appointments/${row?._id}/correct-no-show`, token, { revision: 3, clientOperationId: 'principal_no_show_correction_01', reason: 'The meeting did take place' });
  assert.equal(correction.status, 200, JSON.stringify(correction.json));
  assert.equal(correction.json.data.status, 'no_show_corrected');
});

test('Principal rescheduling is blocked at ordinary history capacity while authorized cancellation remains available', async () => {
  const { user: principal, token } = await principalActor();
  const wrongRole = await teacherActor('Capacity wrong-role Teacher', `capacity-wrong-role-${oid()}@test.invalid`);
  const date = addScheduleDays(state.today, 4);
  const offered = await apiHttp('/principal/appointments/slots', token, { title: 'Capacity-bound Principal meeting', date, startTime: '12:00', endTime: '12:30', clientOperationId: 'principal_capacity_offer_01' });
  assert.equal(offered.status, 200, JSON.stringify(offered.json));
  const appointmentId = offered.json.data.appointmentId;
  assert.equal((await http(`/${appointmentId}/book`, op('principal_capacity_parent_book_01'))).status, 200);
  await StaffAppointment.updateOne({ _id: appointmentId }, { $set: { history: boundedHistory(STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT, String(principal._id), date), revision: 2 } });

  const stateBefore = await StaffAppointment.findById(appointmentId).lean();
  const unauthorized = await apiHttp(`/principal/appointments/${appointmentId}/cancel`, wrongRole.token, { revision: 2, clientOperationId: 'principal_capacity_wrong_role_01' });
  assert.equal(unauthorized.status, 403);
  const deniedReschedule = await apiHttp(`/principal/appointments/${appointmentId}/reschedule`, token, { revision: 2, date: addScheduleDays(state.today, 5), startTime: '14:00', endTime: '14:30', clientOperationId: 'principal_capacity_reschedule_denied_01' });
  assert.equal(deniedReschedule.status, 409);
  const afterDenied = await StaffAppointment.findById(appointmentId).lean();
  assert.equal(afterDenied?.status, stateBefore?.status);
  assert.equal(afterDenied?.revision, stateBefore?.revision);
  assert.deepEqual(afterDenied?.history, stateBefore?.history);

  const cancelled = await apiHttp(`/principal/appointments/${appointmentId}/cancel`, token, { revision: 2, clientOperationId: 'principal_capacity_cancel_01' });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
  assert.equal(cancelled.json.data.status, 'cancelled');
  assert.equal(cancelled.json.data.history.length, STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT + 1);
});

test('Principal appointment reads conceal another Branch even for an active Principal session', async () => {
  const local = await principalActor();
  const foreign = await User.create({ fullName: 'Foreign Principal', email: `foreign-principal-${oid()}@test.invalid`, password: 'synthetic-password', role: 'principal', branchId: state.foreign._id, isActive: true });
  const foreignToken = generateAccessToken(String(foreign._id), 'principal');
  await registerSession(String(foreign._id), foreignToken, 'principal');
  const date = addScheduleDays(state.today, 6);
  const row = await StaffAppointment.create({
    branchId: state.foreign._id, teacherId: foreign._id, staffRole: 'principal', title: 'Foreign Branch meeting',
    date, startTime: '13:00', endTime: '13:30', status: 'available', revision: 1,
    history: [{ action: 'offered', date, startTime: '13:00', endTime: '13:30', createdAt: new Date(), actorUserId: foreign._id }],
  });
  assert.equal((await apiHttp(`/principal/appointments/${row._id}`, local.token)).status, 404);
  const foreignDetail = await apiHttp(`/principal/appointments/${row._id}`, foreignToken);
  assert.equal(foreignDetail.status, 200, JSON.stringify(foreignDetail.json));
  assert.equal(foreignDetail.json.data.appointmentId, String(row._id));
  const foreignList = await apiHttp('/principal/appointments', foreignToken);
  assert.equal(foreignList.status, 200, JSON.stringify(foreignList.json));
  assert.deepEqual(foreignList.json.data.items.map((item: { appointmentId: string }) => item.appointmentId), [String(row._id)]);
});

test('Parent rescheduling atomically preserves the old booking and confirms an eligible replacement with stable replay', async () => {
  const previous = process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES;
  process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES = '60';
  try {
  await setupAssignedTeacher();
  const original = await availableSlot();
  const replacement = await availableSlot(teacher, { date: addScheduleDays(state.today, 5), startTime: '11:00', endTime: '11:30' });
  assert.equal((await http(`/${original._id}/book`, op('parent_resched_initial_book_01'))).status, 200);
  const request = { revision: 2, replacementAppointmentId: String(replacement._id), clientOperationId: 'parent_atomic_reschedule_0001' };
  const changed = await http(`/${original._id}/reschedule`, request);
  assert.equal(changed.status, 200, JSON.stringify(changed.json));
  assert.equal(changed.json.data.appointmentId, String(replacement._id));
  const oldRow = await StaffAppointment.findById(original._id);
  const newRow = await StaffAppointment.findById(replacement._id);
  assert.equal(oldRow?.status, 'cancelled');
  assert.equal(oldRow?.history.at(-1)?.action, 'parent_cancelled');
  assert.equal(newRow?.status, 'confirmed');
  assert.equal(String(newRow?.parentUserId), String(parentState.parent._id));
  assert.equal(String(newRow?.enrollmentId), String(state.enrollment._id));
  const replay = await http(`/${original._id}/reschedule`, request);
  assert.equal(replay.status, 200, JSON.stringify(replay.json));
  assert.equal(replay.json.data.appointmentId, String(replacement._id));
  assert.equal(await ParentAppointmentReceipt.countDocuments({ clientOperationId: request.clientOperationId }), 1);
  assert.equal(await Notification.countDocuments({ sourceId: replacement._id, eventType: 'appointment_booked' }), 2);
  assert.equal(await AppointmentReminder.countDocuments({ appointmentId: original._id, status: 'cancelled' }), 2);
  assert.equal(await AppointmentReminder.countDocuments({ appointmentId: replacement._id, status: 'pending' }), 2);
  } finally {
    if (previous === undefined) delete process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES;
    else process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES = previous;
  }
});

test('Parent rescheduling rejects an unavailable replacement without changing the original booking', async () => {
  await setupAssignedTeacher();
  const original = await availableSlot();
  const replacement = await availableSlot(teacher, { date: addScheduleDays(state.today, 5), startTime: '11:00', endTime: '11:30' });
  assert.equal((await http(`/${original._id}/book`, op('parent_resched_failure_book_01'))).status, 200);
  await StaffAppointment.updateOne({ _id: replacement._id }, { $set: { status: 'cancelled', revision: 2 } });
  const result = await http(`/${original._id}/reschedule`, { revision: 2, replacementAppointmentId: String(replacement._id), clientOperationId: 'parent_resched_unavailable_01' });
  assert.equal(result.status, 409);
  const unchanged = await StaffAppointment.findById(original._id);
  assert.equal(unchanged?.status, 'confirmed');
  assert.equal(unchanged?.revision, 2);
  assert.equal(String(unchanged?.parentUserId), String(parentState.parent._id));
  assert.equal(await ParentAppointmentReceipt.countDocuments({ clientOperationId: 'parent_resched_unavailable_01' }), 0);
});

test('durable reminders recover from persisted due work, deliver once under concurrent processors, and exclude private meeting reasons', async () => {
  const previous = process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES;
  process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES = '1440,60';
  try {
    await setupAssignedTeacher();
    const slot = await availableSlot();
    const booked = await http(`/${slot._id}/book`, op('parent_reminder_book_01'));
    assert.equal(booked.status, 200, JSON.stringify(booked.json));
    const pending = await AppointmentReminder.find({ appointmentId: slot._id, status: 'pending' }).sort({ dueAt: 1 });
    assert.equal(pending.length, 4);
    assert.deepEqual([...new Set(pending.map(item => item.leadMinutes))].sort((a,b) => b-a), [1440, 60]);
    const deliverAt = pending[pending.length - 1]!.dueAt;
    const results = await Promise.all([processDueAppointmentReminders(deliverAt), processDueAppointmentReminders(deliverAt)]);
    assert.ok(results.every(value => value.processed >= 0));
    assert.equal(await AppointmentReminder.countDocuments({ appointmentId: slot._id, status: 'delivered' }), 4);
    const reminders = await Notification.find({ sourceId: slot._id, eventType: /^appointment_reminder_/ });
    assert.equal(reminders.length, 4);
    assert.ok(reminders.every(item => !JSON.stringify(item.toJSON()).includes('Discuss current learning progress')));
    await processDueAppointmentReminders(new Date(deliverAt.getTime() + 60_000));
    assert.equal(await Notification.countDocuments({ sourceId: slot._id, eventType: /^appointment_reminder_/ }), 4);
  } finally {
    if (previous === undefined) delete process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES;
    else process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES = previous;
  }
});

test('cancellation suppresses persisted appointment reminders and revoked Parent authority suppresses protected delivery', async () => {
  const previous = process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES;
  process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES = '60';
  try {
    await setupAssignedTeacher();
    const slot = await availableSlot();
    assert.equal((await http(`/${slot._id}/book`, op('parent_reminder_cancel_book_01'))).status, 200);
    const pending = await AppointmentReminder.find({ appointmentId: slot._id, status: 'pending' });
    assert.equal(pending.length, 2);
    const due = pending[0]!.dueAt;
    assert.equal((await http(`/${slot._id}/cancel`, { revision: 2, clientOperationId: 'parent_reminder_cancel_0001' })).status, 200);
    assert.equal(await AppointmentReminder.countDocuments({ appointmentId: slot._id, status: 'cancelled' }), 2);
    await processDueAppointmentReminders(new Date(due.getTime() + 1));
    assert.equal(await Notification.countDocuments({ sourceId: slot._id, eventType: /^appointment_reminder_/ }), 0);

    const next = await availableSlot(teacher, { date: addScheduleDays(state.today, 6), startTime: '11:00', endTime: '11:30' });
    assert.equal((await http(`/${next._id}/book`, op('parent_reminder_revoke_book_01'))).status, 200);
    const reminders = await AppointmentReminder.find({ appointmentId: next._id, status: 'pending' });
    await ParentStudentLink.updateOne({ _id: parentState.link._id }, { $set: { status: 'revoked', isActive: false, revokedAt: new Date() } });
    await processDueAppointmentReminders(new Date(reminders[0]!.dueAt.getTime() + 1));
    assert.equal(await AppointmentReminder.countDocuments({ appointmentId: next._id, recipientRole: 'parent', status: 'cancelled' }), 1);
    assert.equal(await Notification.countDocuments({ sourceId: next._id, recipientUserId: parentState.parent._id, eventType: /^appointment_reminder_/ }), 0);
  } finally {
    if (previous === undefined) delete process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES;
    else process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES = previous;
  }
});

test('Teacher no-show requires the meeting end, records an attributed correction, and never mutates attendance', async () => {
  await setupAssignedTeacher();
  const slot = await availableSlot();
  assert.equal((await http(`/${slot._id}/book`, op('parent_no_show_book_0001'))).status, 200);
  const beforeAttendance = await PeriodAttendanceRecord.countDocuments({});
  const path = `${teacherRoot}/appointments/${slot._id}/no-show`;
  const premature = await apiHttp(path, teacher.token, { revision: 2, clientOperationId: 'teacher_no_show_early_0001', reason: 'Meeting not attended' });
  assert.equal(premature.status, 409);
  await StaffAppointment.updateOne({ _id: slot._id }, { $set: { date: addScheduleDays(state.today, -1), startTime: '10:00', endTime: '10:30' } });
  const result = await apiHttp(path, teacher.token, { revision: 2, clientOperationId: 'teacher_no_show_valid_0001', reason: 'Meeting was not attended' });
  assert.equal(result.status, 200, JSON.stringify(result.json));
  assert.equal(result.json.data.status, 'no_show');
  const afterNoShow = await StaffAppointment.findById(slot._id).select('+history.reason');
  assert.equal(afterNoShow?.history.at(-1)?.action, 'no_show');
  assert.equal(String(afterNoShow?.history.at(-1)?.actorUserId), String(teacher._id));
  assert.equal(afterNoShow?.history.at(-1)?.reason, 'Meeting was not attended');
  const revisionAfter = afterNoShow?.revision;
  const replay = await apiHttp(path, teacher.token, { revision: 2, clientOperationId: 'teacher_no_show_valid_0001', reason: 'Meeting was not attended' });
  assert.equal(replay.status, 200);
  assert.equal((await StaffAppointment.findById(slot._id))?.revision, revisionAfter);
  const incorrectReplay = await apiHttp(path, teacher.token, { revision: 2, clientOperationId: 'teacher_no_show_valid_0001', reason: 'Changed reason' });
  assert.equal(incorrectReplay.status, 409);
  const corrected = await apiHttp(`${teacherRoot}/appointments/${slot._id}/correct-no-show`, teacher.token, { revision: 3, clientOperationId: 'teacher_no_show_correct_0001', reason: 'The meeting did take place' });
  assert.equal(corrected.status, 200, JSON.stringify(corrected.json));
  assert.equal(corrected.json.data.status, 'no_show_corrected');
  const finalRow = await StaffAppointment.findById(slot._id).select('+history.reason');
  assert.deepEqual(finalRow?.history.slice(-2).map(item => item.action), ['no_show', 'no_show_corrected']);
  assert.equal(String(finalRow?.history.at(-1)?.actorUserId), String(teacher._id));
  assert.equal(await PeriodAttendanceRecord.countDocuments({}), beforeAttendance);
  const parentView = await http();
  assert.equal(parentView.status, 200);
  assert.ok(parentView.json.data.items.some((item: { appointmentId: string; status: string }) => item.appointmentId === String(slot._id) && item.status === 'no_show_corrected'));
});
