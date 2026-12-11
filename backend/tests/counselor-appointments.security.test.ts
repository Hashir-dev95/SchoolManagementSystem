import assert from 'node:assert/strict';
import { afterEach, before, test } from 'node:test';
import { Schema, Types } from 'mongoose';
import { oid, parentState, state } from './helpers/parent-workspace.fixture';
import { apiHttp } from './helpers/student-workspace.fixture';
import User from '../src/models/user';
import { StudentEnrollment } from '../src/models/studentEnrollment';
import {
  StaffAppointment,
  STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT,
  STAFF_APPOINTMENT_HISTORY_MAX_EVENTS,
} from '../src/models/staffSelfService';
import { ensureCounselorAppointmentAssignmentIndexes } from '../src/models/counselorAppointmentAssignment';
import { ensureStaffSelfServiceIndexes } from '../src/models/staffSelfService';
import { ensureAppointmentReminderIndexes } from '../src/models/appointmentReminder';
import { ensureTeacherNotificationIndexes } from '../src/services/teacher-notification.service';
import { generateAccessToken } from '../src/services/jwt.service';
import { registerSession } from '../src/services/session.service';
import { addScheduleDays } from '../src/services/school-date.service';
import { ROLE_PERMISSIONS } from '../src/constants/rolePermissions';
import { PERMISSIONS } from '../src/constants/permissions';
import { Notification } from '../src/models/notification';
import { AppointmentReminder } from '../src/models/appointmentReminder';
import { processDueAppointmentReminders } from '../src/services/appointment-reminders.service';

const root = '/counselor/appointments';
const appointmentPath = () => `/parent/me/children/${state.student._id}/appointments`;
const boundedHistory = (length: number, actorId: string, date: string) => Array.from({ length }, (_, index) => ({
  action: index === 0 ? 'offered' : 'rescheduled',
  date,
  startTime: '09:00',
  endTime: '09:30',
  createdAt: new Date(1_700_000_000_000 + index),
  actorUserId: actorId,
}));
const originalCounselorPermissions = [...ROLE_PERMISSIONS.counselor];

before(async () => {
  await ensureStaffSelfServiceIndexes();
  await ensureCounselorAppointmentAssignmentIndexes();
  await ensureAppointmentReminderIndexes();
  await ensureTeacherNotificationIndexes();
});
afterEach(() => { ROLE_PERMISSIONS.counselor = [...originalCounselorPermissions]; });

async function account(role: 'counselor' | 'principal' | 'teacher' | 'super_admin', branchId: Schema.Types.ObjectId | null = state.branch._id) {
  const user = await User.create({ fullName: `Synthetic ${role}`, email: `${role}-${oid()}@test.invalid`, password: 'synthetic-test-password', role, branchId, isActive: true });
  const token = generateAccessToken(String(user._id), role);
  await registerSession(String(user._id), token, role);
  return { user, token };
}

test('Counselor provisioning is explicit, canonical and unavailable to other roles', async () => {
  const parent = parentState;
  const principal = await account('principal');
  const teacher = await account('teacher');
  const noToken = await apiHttp('/admin/counselors/branches', '');
  assert.equal(noToken.status, 401);
  assert.equal((await apiHttp('/admin/counselors/branches', parent.token)).status, 403);
  assert.equal((await apiHttp('/admin/counselors', principal.token, { fullName: 'Wrong Role', email: `wrong-${oid()}@test.invalid`, password: 'synthetic-password-12', branchId: String(state.branch._id) })).status, 403);
  assert.equal((await apiHttp('/admin/counselors', teacher.token, { fullName: 'Wrong Role', email: `wrong2-${oid()}@test.invalid`, password: 'synthetic-password-12', branchId: String(state.branch._id) })).status, 403);
  const superAdmin = await account('super_admin', null);
  const branches = await apiHttp('/admin/counselors/branches', superAdmin.token);
  assert.equal(branches.status, 200, JSON.stringify(branches.json));
  const existingTeacher = await apiHttp('/admin/teachers', superAdmin.token, { fullName: 'Existing Teacher Path', email: `existing-teacher-${oid()}@test.invalid`, password: 'synthetic-password-12', branchId: String(state.branch._id) });
  assert.equal(existingTeacher.status, 201, JSON.stringify(existingTeacher.json));
  assert.equal(existingTeacher.json.data.role, 'teacher');
  const email = `new-counselor-${oid()}@test.invalid`;
  const escalation = await apiHttp('/admin/counselors', superAdmin.token, { fullName: 'Synthetic Counselor', email, password: 'synthetic-password-12', branchId: String(state.branch._id), role: 'principal' });
  assert.equal(escalation.status, 400);
  assert.equal(await User.countDocuments({ email }), 0);
  const result = await apiHttp('/admin/counselors', superAdmin.token, { fullName: 'Synthetic Counselor', email, password: 'synthetic-password-12', branchId: String(state.branch._id) });
  assert.equal(result.status, 201, JSON.stringify(result.json));
  assert.equal(result.json.data.role, 'counselor');
  assert.equal(result.json.data.branchId, String(state.branch._id));
  assert.equal(ROLE_PERMISSIONS.counselor.includes(PERMISSIONS.COUNSELOR_APPOINTMENTS_VIEW), true);
  assert.equal(ROLE_PERMISSIONS.counselor.includes(PERMISSIONS.COUNSELOR_APPOINTMENTS_MANAGE_OWN), true);
  for (const unrelated of [PERMISSIONS.STUDENTS_VIEW, PERMISSIONS.FINANCE_VIEW, PERMISSIONS.TEACHER_ACADEMIC_VIEW, PERMISSIONS.PRINCIPAL_APPOINTMENTS_MANAGE_OWN]) {
    assert.equal(ROLE_PERMISSIONS.counselor.includes(unrelated), false, `Counselor must not inherit ${unrelated}`);
  }
  const created = await User.findById(result.json.data.id).lean();
  assert.equal(created?.role, 'counselor');
  assert.equal(String(created?.branchId), String(state.branch._id));
  assert.equal(await User.countDocuments({ email: result.json.data.email }), 1);
});

test('Counselor availability retries are idempotent and overlapping concurrent slots cannot both persist', async () => {
  const counselor = await account('counselor');
  const payload = { title: 'Same requested slot', date: addScheduleDays(state.today, 8), startTime: '10:00', endTime: '10:30', clientOperationId: 'counselor_idempotent_offer_01' };
  const [first, retry] = await Promise.all([apiHttp(`${root}/slots`, counselor.token, payload), apiHttp(`${root}/slots`, counselor.token, payload)]);
  assert.equal(first.status, 200, JSON.stringify(first.json));
  assert.equal(retry.status, 200, JSON.stringify(retry.json));
  assert.equal(first.json.data.appointmentId, retry.json.data.appointmentId);
  assert.equal(await StaffAppointment.countDocuments({ teacherId: counselor.user._id, staffRole: 'counselor', status: 'available' }), 1);
  const conflict = await apiHttp(`${root}/slots`, counselor.token, { ...payload, title: 'Changed payload', clientOperationId: payload.clientOperationId });
  assert.equal(conflict.status, 409);
  const concurrent = await Promise.all([
    apiHttp(`${root}/slots`, counselor.token, { title: 'Overlapping A', date: addScheduleDays(state.today, 9), startTime: '11:00', endTime: '11:30', clientOperationId: 'counselor_overlap_offer_A01' }),
    apiHttp(`${root}/slots`, counselor.token, { title: 'Overlapping B', date: addScheduleDays(state.today, 9), startTime: '11:15', endTime: '11:45', clientOperationId: 'counselor_overlap_offer_B01' }),
  ]);
  assert.deepEqual(concurrent.map(item => item.status).sort(), [200, 409]);
  assert.equal(await StaffAppointment.countDocuments({ teacherId: counselor.user._id, staffRole: 'counselor', date: addScheduleDays(state.today, 9), status: 'available' }), 1);
});

test('Principal assigns exact current enrollment; Parent discovery and Counselor access stay scoped', async () => {
  const counselor = await account('counselor');
  const principal = await account('principal');
  const wrongBranch = await account('counselor', state.foreign._id);
  const assigned = await apiHttp('/principal/counselor-appointment-assignments', principal.token, { counselorId: String(counselor.user._id), studentId: String(state.student._id), enrollmentId: String(state.enrollment._id) });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.json));
  assert.equal(assigned.json.data.status, 'active');
  const foreignAssignment = await apiHttp('/principal/counselor-appointment-assignments', principal.token, { counselorId: String(wrongBranch.user._id), studentId: String(state.student._id), enrollmentId: String(state.enrollment._id) });
  assert.equal(foreignAssignment.status, 404);
  const slot = await apiHttp(`${root}/slots`, counselor.token, { title: 'Counselor availability', date: addScheduleDays(state.today, 3), startTime: '13:00', endTime: '13:30', clientOperationId: 'counselor_slot_create_001' });
  assert.equal(slot.status, 200, JSON.stringify(slot.json));
  assert.equal(slot.json.data.staffRole, 'counselor');
  const parentList = await apiHttp(appointmentPath(), parentState.token);
  assert.equal(parentList.status, 200, JSON.stringify(parentList.json));
  assert.ok(parentList.json.data.items.some((item: {appointmentId: string; staffRole: string}) => item.appointmentId === slot.json.data.appointmentId && item.staffRole === 'counselor'));
  const booked = await apiHttp(`${appointmentPath()}/${slot.json.data.appointmentId}/book`, parentState.token, { revision: 1, reason: 'Discuss support planning', clientOperationId: 'parent_book_counselor_001' });
  assert.equal(booked.status, 200, JSON.stringify(booked.json));
  const counselorList = await apiHttp(root, counselor.token);
  assert.equal(counselorList.status, 200, JSON.stringify(counselorList.json));
  assert.equal(counselorList.json.data.items.filter((item: {appointmentId: string}) => item.appointmentId === slot.json.data.appointmentId).length, 1);
  assert.equal(JSON.stringify(parentList.json).includes('privateFollowUp'), false);
  assert.equal(JSON.stringify(booked.json).includes('privateFollowUp'), false);
  assert.equal((await apiHttp(root, wrongBranch.token)).status, 200);
  assert.equal((await apiHttp(`${root}/${slot.json.data.appointmentId}`, wrongBranch.token)).status, 404);
  assert.equal((await apiHttp(`${root}/${slot.json.data.appointmentId}`, parentState.token)).status, 403);
  const replacement = await apiHttp(`${root}/slots`, counselor.token, { title: 'Replacement Counselor availability', date: addScheduleDays(state.today, 6), startTime: '14:00', endTime: '14:30', clientOperationId: 'counselor_replacement_slot_01' });
  assert.equal(replacement.status, 200, JSON.stringify(replacement.json));
  const rescheduled = await apiHttp(`${appointmentPath()}/${slot.json.data.appointmentId}/reschedule`, parentState.token, { revision: 2, replacementAppointmentId: replacement.json.data.appointmentId, clientOperationId: 'parent_counselor_reschedule_01' });
  assert.equal(rescheduled.status, 200, JSON.stringify(rescheduled.json));
  assert.equal(rescheduled.json.data.appointmentId, replacement.json.data.appointmentId);
  assert.equal((await StaffAppointment.findById(slot.json.data.appointmentId))?.status, 'cancelled');
  assert.equal((await StaffAppointment.findById(replacement.json.data.appointmentId))?.status, 'confirmed');
  ROLE_PERMISSIONS.counselor = ROLE_PERMISSIONS.counselor.filter(permission => permission !== PERMISSIONS.COUNSELOR_APPOINTMENTS_VIEW);
  assert.equal((await apiHttp(root, counselor.token)).status, 403);
  ROLE_PERMISSIONS.counselor = [...originalCounselorPermissions];
  ROLE_PERMISSIONS.counselor = ROLE_PERMISSIONS.counselor.filter(permission => permission !== PERMISSIONS.COUNSELOR_APPOINTMENTS_MANAGE_OWN);
  const deniedWrite = await apiHttp(`${root}/slots`, counselor.token, { title: 'Denied slot', date: addScheduleDays(state.today, 7), startTime: '16:00', endTime: '16:30', clientOperationId: 'counselor_write_denied_01' });
  assert.equal(deniedWrite.status, 403);
  assert.equal(await StaffAppointment.countDocuments({ teacherId: counselor.user._id, staffRole: 'counselor' }), 2);
  ROLE_PERMISSIONS.counselor = [...originalCounselorPermissions];
  await User.updateOne({ _id: counselor.user._id }, { $set: { isActive: false } });
  assert.equal((await apiHttp(root, counselor.token)).status, 401);
  assert.equal((await StaffAppointment.findById(slot.json.data.appointmentId))?.status, 'cancelled');
});

test('Counselor lifecycle supports revisioned reschedule, no-show correction, completion and private follow-up', async () => {
  const counselor = await account('counselor');
  const principal = await account('principal');
  assert.equal((await apiHttp('/principal/counselor-appointment-assignments', principal.token, { counselorId: String(counselor.user._id), studentId: String(state.student._id), enrollmentId: String(state.enrollment._id) })).status, 200);
  const first = await apiHttp(`${root}/slots`, counselor.token, { title: 'Lifecycle meeting', date: addScheduleDays(state.today, 4), startTime: '09:00', endTime: '09:30', clientOperationId: 'counselor_lifecycle_slot_01' });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  const booked = await apiHttp(`${appointmentPath()}/${first.json.data.appointmentId}/book`, parentState.token, { revision: 1, reason: 'Synthetic meeting reason', clientOperationId: 'parent_counselor_book_002' });
  assert.equal(booked.status, 200, JSON.stringify(booked.json));
  const changed = await apiHttp(`${root}/${first.json.data.appointmentId}/reschedule`, counselor.token, { revision: 2, date: addScheduleDays(state.today, 5), startTime: '10:00', endTime: '10:30', clientOperationId: 'counselor_reschedule_001' });
  assert.equal(changed.status, 200, JSON.stringify(changed.json));
  assert.equal(changed.json.data.revision, 3);
  const pastDate = addScheduleDays(state.today, -1);
  await StaffAppointment.updateOne({ _id: first.json.data.appointmentId }, { $set: { date: pastDate, startTime: '09:00', endTime: '09:30' } });
  const noShow = await apiHttp(`${root}/${first.json.data.appointmentId}/no-show`, counselor.token, { revision: 3, reason: 'Parent did not attend', clientOperationId: 'counselor_no_show_001' });
  assert.equal(noShow.status, 200, JSON.stringify(noShow.json));
  assert.equal(noShow.json.data.status, 'no_show');
  const correction = await apiHttp(`${root}/${first.json.data.appointmentId}/correct-no-show`, counselor.token, { revision: 4, reason: 'Meeting did occur', clientOperationId: 'counselor_no_show_correct_01' });
  assert.equal(correction.status, 200, JSON.stringify(correction.json));
  assert.equal(correction.json.data.status, 'no_show_corrected');
  assert.deepEqual(correction.json.data.history.slice(-2).map((event: {action: string}) => event.action), ['no_show', 'no_show_corrected']);
  assert.equal((await apiHttp(`${root}/${first.json.data.appointmentId}/private-follow-up`, counselor.token, { revision: 5, privateFollowUp: 'Must remain private', clientOperationId: 'counselor_note_invalid_state_01' })).status, 409);

  const second = await apiHttp(`${root}/slots`, counselor.token, { title: 'Completed meeting', date: addScheduleDays(state.today, 6), startTime: '11:00', endTime: '11:30', clientOperationId: 'counselor_lifecycle_slot_02' });
  assert.equal(second.status, 200, JSON.stringify(second.json));
  assert.equal((await apiHttp(`${appointmentPath()}/${second.json.data.appointmentId}/book`, parentState.token, { revision: 1, reason: 'Second synthetic reason', clientOperationId: 'parent_counselor_book_003' })).status, 200);
  await StaffAppointment.updateOne({ _id: second.json.data.appointmentId }, { $set: { date: pastDate, startTime: '09:00', endTime: '09:30' } });
  const completed = await apiHttp(`${root}/${second.json.data.appointmentId}/complete`, counselor.token, { revision: 2, clientOperationId: 'counselor_complete_001' });
  assert.equal(completed.status, 200, JSON.stringify(completed.json));
  const note = await apiHttp(`${root}/${second.json.data.appointmentId}/private-follow-up`, counselor.token, { revision: 3, privateFollowUp: 'Private Counselor follow-up', clientOperationId: 'counselor_private_note_001' });
  assert.equal(note.status, 200, JSON.stringify(note.json));
  assert.equal(note.json.data.privateFollowUp, 'Private Counselor follow-up');
  const changedReplay = await apiHttp(`${root}/${second.json.data.appointmentId}/private-follow-up`, counselor.token, { revision: 3, privateFollowUp: 'Different note', clientOperationId: 'counselor_private_note_001' });
  assert.equal(changedReplay.status, 409);
  const replay = await apiHttp(`${root}/${second.json.data.appointmentId}/private-follow-up`, counselor.token, { revision: 3, privateFollowUp: 'Private Counselor follow-up', clientOperationId: 'counselor_private_note_001' });
  assert.equal(replay.status, 200, JSON.stringify(replay.json));
  assert.equal((await StaffAppointment.findById(second.json.data.appointmentId))?.revision, 4);
  const parentView = await apiHttp(appointmentPath(), parentState.token);
  assert.equal(parentView.status, 200, JSON.stringify(parentView.json));
  assert.equal(JSON.stringify(parentView.json).includes('Private Counselor follow-up'), false);
  assert.equal(JSON.stringify(parentView.json).includes('privateFollowUp'), false);
  const teacher = await account('teacher');
  const teacherView = await apiHttp('/teacher/self-service/appointments', teacher.token);
  assert.equal(teacherView.status, 200, JSON.stringify(teacherView.json));
  assert.equal(teacherView.json.data.items.some((item: {appointmentId: string}) => item.appointmentId === second.json.data.appointmentId), false);
  const principalView = await apiHttp('/principal/appointments', principal.token);
  assert.equal(principalView.status, 200, JSON.stringify(principalView.json));
  assert.equal(principalView.json.data.items.some((item: {appointmentId: string}) => item.appointmentId === second.json.data.appointmentId), false);
  const raw = await StaffAppointment.findById(second.json.data.appointmentId).select('+privateFollowUp +history.reason');
  assert.equal(raw?.privateFollowUp, 'Private Counselor follow-up');
  assert.equal(raw?.history.at(-1)?.reason, undefined);
});

test('Counselor capacity rejects repeatable notes but preserves no-show correction and grandfathered history', async () => {
  const counselor = await account('counselor');
  const pastDate = addScheduleDays(state.today, -1);
  const offer = async (suffix: string, startTime: string) => {
    const result = await apiHttp(`${root}/slots`, counselor.token, {
      title: `Synthetic history boundary ${suffix}`,
      date: addScheduleDays(state.today, 3),
      startTime,
      endTime: `${startTime.slice(0, 2)}:30`,
      clientOperationId: `counselor_capacity_offer_${suffix}_01`,
    });
    assert.equal(result.status, 200, JSON.stringify(result.json));
    return result.json.data.appointmentId as string;
  };

  const availableId = await offer('available-reschedule', '14:00');
  const availableReschedule = await apiHttp(`${root}/${availableId}/reschedule`, counselor.token, {
    revision: 1,
    date: addScheduleDays(state.today, 4),
    startTime: '15:00',
    endTime: '15:30',
    clientOperationId: 'counselor_available_reschedule_01',
  });
  assert.equal(availableReschedule.status, 200, JSON.stringify(availableReschedule.json));
  assert.equal(availableReschedule.json.data.status, 'available');
  assert.equal(availableReschedule.json.data.history.at(-1)?.action, 'rescheduled');

  const noteId = await offer('note', '09:00');
  await StaffAppointment.updateOne({ _id: noteId }, { $set: { date: pastDate, status: 'completed', revision: STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT, history: boundedHistory(STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT, String(counselor.user._id), pastDate) } });
  const beforeNote = await StaffAppointment.findById(noteId).lean();
  const deniedNote = await apiHttp(`${root}/${noteId}/private-follow-up`, counselor.token, {
    revision: STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT,
    privateFollowUp: 'Synthetic private follow-up at capacity',
    clientOperationId: 'counselor_capacity_note_denied_01',
  });
  assert.equal(deniedNote.status, 409);
  const afterNote = await StaffAppointment.findById(noteId).lean();
  assert.equal(afterNote?.revision, beforeNote?.revision);
  assert.equal(afterNote?.status, beforeNote?.status);
  assert.deepEqual(afterNote?.history, beforeNote?.history);

  const replayId = await offer('replay', '10:00');
  await StaffAppointment.updateOne({ _id: replayId }, { $set: { date: pastDate, status: 'completed', revision: STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT - 1, history: boundedHistory(STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT - 1, String(counselor.user._id), pastDate) } });
  const replayPayload = { revision: STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT - 1, privateFollowUp: 'Idempotent synthetic note', clientOperationId: 'counselor_capacity_replay_01' };
  const firstNote = await apiHttp(`${root}/${replayId}/private-follow-up`, counselor.token, replayPayload);
  assert.equal(firstNote.status, 200, JSON.stringify(firstNote.json));
  const persistedAfterFirstNote = await StaffAppointment.findById(replayId).lean();
  assert.equal(persistedAfterFirstNote?.history.length, STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT);
  assert.equal(persistedAfterFirstNote?.history.at(-1)?.action, 'private_followup_updated');
  // Counselor DTO deliberately excludes private-follow-up history events.
  assert.equal(firstNote.json.data.history.length, STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT - 1);
  assert.equal(firstNote.json.data.history.some((item: { action: string }) => item.action === 'private_followup_updated'), false);
  assert.equal(firstNote.json.data.history.some((item: { actorUserId?: string }) => item.actorUserId !== undefined), false);
  const replayedNote = await apiHttp(`${root}/${replayId}/private-follow-up`, counselor.token, replayPayload);
  assert.equal(replayedNote.status, 200, JSON.stringify(replayedNote.json));
  const changedReplay = await apiHttp(`${root}/${replayId}/private-follow-up`, counselor.token, { ...replayPayload, privateFollowUp: 'Conflicting synthetic note' });
  assert.equal(changedReplay.status, 409);
  const persistedAfterReplay = await StaffAppointment.findById(replayId).lean();
  assert.equal(persistedAfterReplay?.history.length, STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT);
  assert.deepEqual(persistedAfterReplay?.history, persistedAfterFirstNote?.history);

  const noShowId = await offer('no-show', '11:00');
  await StaffAppointment.updateOne({ _id: noShowId }, { $set: { date: pastDate, status: 'confirmed', revision: STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT, history: boundedHistory(STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT, String(counselor.user._id), pastDate) } });
  const originalNoShowHistory = (await StaffAppointment.findById(noShowId).select('+history.reason').lean())?.history;
  const noShow = await apiHttp(`${root}/${noShowId}/no-show`, counselor.token, {
    revision: STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT,
    reason: 'Synthetic no-show case',
    clientOperationId: 'counselor_capacity_no_show_01',
  });
  assert.equal(noShow.status, 200, JSON.stringify(noShow.json));
  assert.equal(noShow.json.data.history.length, STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT + 1);
  const correction = await apiHttp(`${root}/${noShowId}/correct-no-show`, counselor.token, {
    revision: STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT + 1,
    reason: 'Synthetic correction',
    clientOperationId: 'counselor_capacity_correction_01',
  });
  assert.equal(correction.status, 200, JSON.stringify(correction.json));
  assert.equal(correction.json.data.history.length, STAFF_APPOINTMENT_HISTORY_MAX_EVENTS);
  const persistedAfterCorrection = await StaffAppointment.findById(noShowId).select('+history.reason').lean();
  assert.deepEqual(
    JSON.parse(JSON.stringify(persistedAfterCorrection?.history.slice(0, STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT))),
    JSON.parse(JSON.stringify(originalNoShowHistory)),
  );
  const expectedPublicHistory = originalNoShowHistory?.map(({ action, date, startTime, endTime, createdAt }) => ({ action, date, startTime, endTime, createdAt }));
  assert.deepEqual(
    JSON.parse(JSON.stringify(correction.json.data.history.slice(0, STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT))),
    JSON.parse(JSON.stringify(expectedPublicHistory)),
  );
  assert.equal(correction.json.data.history.every((item: { actorUserId?: string }) => item.actorUserId === undefined), true);
  assert.equal(correction.json.data.history.every((item: { reason?: string }) => item.reason === undefined), true);
  assert.equal(persistedAfterCorrection?.history.at(-2)?.action, 'no_show');
  assert.equal(String(persistedAfterCorrection?.history.at(-2)?.actorUserId), String(counselor.user._id));
  assert.equal(persistedAfterCorrection?.history.at(-1)?.action, 'no_show_corrected');
  assert.equal(String(persistedAfterCorrection?.history.at(-1)?.actorUserId), String(counselor.user._id));
  const correctionAgain = await apiHttp(`${root}/${noShowId}/correct-no-show`, counselor.token, {
    revision: STAFF_APPOINTMENT_HISTORY_MAX_EVENTS,
    reason: 'Second correction is forbidden',
    clientOperationId: 'counselor_capacity_correction_twice_01',
  });
  assert.equal(correctionAgain.status, 409);

  const legacyId = await offer('legacy', '13:00');
  const legacyLength = STAFF_APPOINTMENT_HISTORY_MAX_EVENTS + 6;
  await StaffAppointment.updateOne({ _id: legacyId }, { $set: { date: pastDate, status: 'confirmed', revision: legacyLength, history: boundedHistory(legacyLength, String(counselor.user._id), pastDate) } });
  const originalLegacyHistory = (await StaffAppointment.findById(legacyId).lean())?.history;
  const legacyNoShow = await apiHttp(`${root}/${legacyId}/no-show`, counselor.token, {
    revision: legacyLength,
    reason: 'Legacy synthetic history boundary',
    clientOperationId: 'counselor_legacy_no_show_01',
  });
  assert.equal(legacyNoShow.status, 200, JSON.stringify(legacyNoShow.json));
  const legacyCorrection = await apiHttp(`${root}/${legacyId}/correct-no-show`, counselor.token, {
    revision: legacyLength + 1,
    reason: 'Legacy correction remains append-only',
    clientOperationId: 'counselor_legacy_correction_01',
  });
  assert.equal(legacyCorrection.status, 200, JSON.stringify(legacyCorrection.json));
  assert.equal(legacyCorrection.json.data.history.length, legacyLength + 2);
  assert.deepEqual(JSON.parse(JSON.stringify(legacyCorrection.json.data.history.slice(0, legacyLength))), JSON.parse(JSON.stringify(originalLegacyHistory)));
  assert.equal(legacyCorrection.json.data.status, 'no_show_corrected');
});

test('revoked Counselor assignment and enrollment conceal appointments and inbox content', async () => {
  const counselor = await account('counselor');
  const principal = await account('principal');
  const assigned = await apiHttp('/principal/counselor-appointment-assignments', principal.token, { counselorId: String(counselor.user._id), studentId: String(state.student._id), enrollmentId: String(state.enrollment._id) });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.json));
  const slot = await apiHttp(`${root}/slots`, counselor.token, { title: 'Revocation meeting', date: addScheduleDays(state.today, 4), startTime: '15:00', endTime: '15:30', clientOperationId: 'counselor_revoke_slot_01' });
  assert.equal(slot.status, 200, JSON.stringify(slot.json));
  assert.equal((await apiHttp(`${appointmentPath()}/${slot.json.data.appointmentId}/book`, parentState.token, { revision: 1, reason: 'Synthetic reason', clientOperationId: 'parent_counselor_book_004' })).status, 200);
  const inbox = await apiHttp('/notifications/me', counselor.token);
  assert.equal(inbox.status, 200, JSON.stringify(inbox.json));
  assert.ok(inbox.json.data.items.every((item: {source: {type: string}}) => item.source.type === 'staff_appointment'));
  assert.ok(inbox.json.data.items.some((item: {deepLink: {targetId: string} | null}) => item.deepLink?.targetId === slot.json.data.appointmentId));
  const cancelled = await apiHttp(`${root}/${slot.json.data.appointmentId}/cancel`, counselor.token, { revision: 2, clientOperationId: 'counselor_cancel_before_revoke_01' });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
  const revoked = await apiHttp(`/principal/counselor-appointment-assignments/${assigned.json.data.assignmentId}/revoke`, principal.token, { revision: 1 });
  assert.equal(revoked.status, 200, JSON.stringify(revoked.json));
  const hidden = await apiHttp(`${root}/${slot.json.data.appointmentId}`, counselor.token);
  assert.equal(hidden.status, 404);
  const inboxAfterRevoke = await apiHttp('/notifications/me', counselor.token);
  assert.equal(inboxAfterRevoke.status, 200, JSON.stringify(inboxAfterRevoke.json));
  assert.equal(inboxAfterRevoke.json.data.items.some((item: {deepLink: {targetId: string} | null}) => item.deepLink?.targetId === slot.json.data.appointmentId), false);
  const parentAvailability = await apiHttp(appointmentPath(), parentState.token);
  assert.equal(parentAvailability.status, 200, JSON.stringify(parentAvailability.json));
  // Parent retains the already-owned cancelled appointment history; revoked
  // Counselor scope removes Counselor visibility and future availability.
  assert.equal(parentAvailability.json.data.items.some((item: {appointmentId: string; status: string}) => item.appointmentId === slot.json.data.appointmentId && item.status === 'cancelled'), true);
  const unchanged = await StaffAppointment.findById(slot.json.data.appointmentId);
  assert.equal(unchanged?.status, 'cancelled');
  assert.equal(unchanged?.revision, 3);
  assert.equal(await Notification.countDocuments({ sourceId: new Types.ObjectId(slot.json.data.appointmentId), recipientRole: 'counselor' }), 2);
});

test('Counselor reminders remain disabled without configuration and use authorized scoped delivery when configured', async () => {
  const previous = process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES;
  delete process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES;
  try {
    const counselor = await account('counselor');
    const principal = await account('principal');
    assert.equal((await apiHttp('/principal/counselor-appointment-assignments', principal.token, { counselorId: String(counselor.user._id), studentId: String(state.student._id), enrollmentId: String(state.enrollment._id) })).status, 200);
    const date = addScheduleDays(state.today, 4);
    const firstSlot = await apiHttp(`${root}/slots`, counselor.token, { title: 'Reminder disabled', date, startTime: '09:00', endTime: '09:30', clientOperationId: 'counselor_reminder_disabled_01' });
    assert.equal(firstSlot.status, 200, JSON.stringify(firstSlot.json));
    assert.equal((await apiHttp(`${appointmentPath()}/${firstSlot.json.data.appointmentId}/book`, parentState.token, { revision: 1, reason: 'Synthetic', clientOperationId: 'parent_reminder_disabled_01' })).status, 200);
    assert.equal(await AppointmentReminder.countDocuments({ appointmentId: firstSlot.json.data.appointmentId }), 0);

    process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES = '60';
    const secondSlot = await apiHttp(`${root}/slots`, counselor.token, { title: 'Configured reminder', date: addScheduleDays(state.today, 5), startTime: '09:00', endTime: '09:30', clientOperationId: 'counselor_reminder_configured_01' });
    assert.equal(secondSlot.status, 200, JSON.stringify(secondSlot.json));
    assert.equal((await apiHttp(`${appointmentPath()}/${secondSlot.json.data.appointmentId}/book`, parentState.token, { revision: 1, reason: 'Synthetic', clientOperationId: 'parent_reminder_configured_01' })).status, 200);
    const pending = await AppointmentReminder.find({ appointmentId: secondSlot.json.data.appointmentId, status: 'pending' }).sort({ recipientRole: 1 });
    assert.deepEqual(pending.map(row => row.recipientRole).sort(), ['counselor', 'parent']);
    const delivery = await processDueAppointmentReminders(pending[0]!.dueAt);
    assert.equal(delivery.processed, 2);
    assert.equal(await AppointmentReminder.countDocuments({ appointmentId: secondSlot.json.data.appointmentId, status: 'delivered' }), 2);
    const delivered = await Notification.find({ sourceId: new Types.ObjectId(secondSlot.json.data.appointmentId), eventType: 'appointment_reminder_60m' });
    assert.equal(delivered.length, 2);
    assert.ok(delivered.every(row => !JSON.stringify(row.toJSON()).includes('Synthetic')));
    const counselorInbox = await apiHttp('/notifications/me', counselor.token);
    assert.ok(counselorInbox.json.data.items.every((row: {source: {type: string}}) => row.source.type === 'staff_appointment'));
  } finally {
    if (previous === undefined) delete process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES;
    else process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES = previous;
  }
});

test('withdrawn enrollment and revoked Counselor sessions deny appointment access', async () => {
  const counselor = await account('counselor');
  const principal = await account('principal');
  const created = await apiHttp('/principal/counselor-appointment-assignments', principal.token, { counselorId: String(counselor.user._id), studentId: String(state.student._id), enrollmentId: String(state.enrollment._id) });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const slot = await apiHttp(`${root}/slots`, counselor.token, { title: 'Enrollment fence', date: addScheduleDays(state.today, 7), startTime: '08:00', endTime: '08:30', clientOperationId: 'counselor_enrollment_slot_01' });
  assert.equal(slot.status, 200, JSON.stringify(slot.json));
  assert.equal((await apiHttp(`${appointmentPath()}/${slot.json.data.appointmentId}/book`, parentState.token, { revision: 1, reason: 'Synthetic', clientOperationId: 'parent_enrollment_book_001' })).status, 200);
  await StudentEnrollment.updateOne({ _id: state.enrollment._id }, { $set: { status: 'withdrawn', effectiveTo: new Date() } });
  assert.equal((await apiHttp(`${root}/${slot.json.data.appointmentId}`, counselor.token)).status, 404);
  assert.equal((await apiHttp(appointmentPath(), parentState.token)).status, 403);
  await User.updateOne({ _id: counselor.user._id }, { $set: { isActive: false } });
  assert.equal((await apiHttp(root, counselor.token)).status, 401);
  assert.equal((await StaffAppointment.findById(slot.json.data.appointmentId))?.status, 'confirmed');
});
