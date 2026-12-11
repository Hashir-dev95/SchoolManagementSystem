import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { Types } from 'mongoose';
import { state, apiHttp, put } from './helpers/student-workspace.fixture';
import {
  ensureLibraryServiceIndexes,
  LibraryBook,
  LibraryReservation,
  ActivityRegistration,
  SchoolActivity,
} from '../src/models/libraryService';
import User from '../src/models/user';
import { StudentEnrollment } from '../src/models/studentEnrollment';
import Section from '../src/models/section';
import { generateAccessToken } from '../src/services/jwt.service';
import { registerSession } from '../src/services/session.service';

async function actor(
  role: 'principal' | 'student' | 'teacher',
  email: string,
  branchId = state.branch._id,
) {
  const user = await User.create({
    fullName: `Synthetic ${role}`,
    email,
    password: 'synthetic-only',
    role,
    branchId,
    isActive: true,
  });
  const token = generateAccessToken(String(user._id), role);
  await registerSession(String(user._id), token, role);
  return { user, token };
}
async function secondStudentToken() {
  const token = generateAccessToken(String(state.other._id), 'student');
  await registerSession(String(state.other._id), token, 'student');
  await put(StudentEnrollment, {
    studentId: state.otherStudent._id,
    branchId: state.branch._id,
    academicPeriodId: state.period._id,
    classId: state.cls._id,
    sectionId: state.section._id,
    status: 'active',
    effectiveFrom: new Date(Date.now() - 86400000),
    reason: 'Synthetic test scope',
    updatedBy: state.other._id,
  });
  return token;
}
before(async () => {
  await ensureLibraryServiceIndexes();
});

test('Principal manages branch catalog; Student reservation, issue and return are owner scoped and inventory atomic', async () => {
  const principal = await actor(
    'principal',
    `principal-${Date.now()}@test.invalid`,
  );
  const created = await apiHttp(
    '/principal/student-services/library/books',
    principal.token,
    {
      title: 'Synthetic science',
      author: 'Test Author',
      description: 'Synthetic fixture',
      totalCopies: 1,
    },
  );
  assert.equal(created.status, 201);
  const book = created.json.data;
  assert.equal(book.availableCopies, 1);
  const catalog = await apiHttp('/student/services/library', state.token);
  assert.equal(catalog.status, 200);
  assert.equal(catalog.json.data.items[0].id, book.id);
  const reserve = await apiHttp(
    '/student/services/library/reservations',
    state.token,
    { bookId: book.id },
  );
  assert.equal(reserve.status, 201);
  assert.equal(reserve.json.data.status, 'pending');
  const duplicate = await apiHttp(
    '/student/services/library/reservations',
    state.token,
    { bookId: book.id },
  );
  assert.equal(duplicate.status, 409);
  const queue = await apiHttp(
    '/principal/student-services/library',
    principal.token,
  );
  const pending = queue.json.data.reservations[0];
  assert.equal(pending.id, reserve.json.data.id);
  const approved = await apiHttp(
    `/principal/student-services/library/reservations/${pending.id}/approve`,
    principal.token,
    { expectedRevision: 1 },
    'POST',
  );
  assert.equal(approved.status, 200);
  assert.equal(approved.json.data.status, 'approved');
  const issue = await apiHttp(
    `/principal/student-services/library/reservations/${pending.id}/issue`,
    principal.token,
    {
      expectedRevision: 2,
      dueAt: new Date(Date.now() + 86400000 * 7).toISOString(),
    },
    'POST',
  );
  assert.equal(issue.status, 200);
  assert.equal(issue.json.data.status, 'issued');
  const otherToken = await secondStudentToken();
  const otherRecords = await apiHttp(
    '/student/services/library/records',
    otherToken,
  );
  assert.equal(otherRecords.status, 200);
  assert.equal(otherRecords.json.data.reservations.length, 0);
  const own = await apiHttp('/student/services/library/records', state.token);
  assert.equal(own.status, 200);
  assert.equal(own.json.data.loans[0].status, 'issued');
  assert.ok(own.json.data.loans[0].dueAt);
  const returned = await apiHttp(
    `/principal/student-services/library/reservations/${pending.id}/return`,
    principal.token,
    { expectedRevision: 3 },
    'POST',
  );
  assert.equal(returned.status, 200);
  assert.equal(returned.json.data.status, 'completed');
  const after = await LibraryBook.findById(book.id).lean();
  assert.equal(after?.loanedCopies, 0);
  assert.equal(after?.reservedCopies, 0);
  assert.equal(after?.totalCopies, 1);
  const foreignPrincipal = await actor(
    'principal',
    `foreign-${Date.now()}@test.invalid`,
    state.foreign._id,
  );
  assert.equal(
    (
      await apiHttp(
        `/principal/student-services/library/reservations/${pending.id}/return`,
        foreignPrincipal.token,
        { expectedRevision: 4 },
        'POST',
      )
    ).status,
    404,
  );
  await apiHttp(
    '/principal/student-services/library/books',
    foreignPrincipal.token,
    { title: 'Foreign title', author: 'Foreign Author', totalCopies: 1 },
  );
  const ownCatalog = await apiHttp('/student/services/library', state.token);
  assert.equal(
    ownCatalog.json.data.items.some(
      (item: { title: string }) => item.title === 'Foreign title',
    ),
    false,
  );
});

test('One physical copy cannot be over-issued by concurrent approvals', async () => {
  const principal = await actor(
    'principal',
    `capacity-principal-${Date.now()}@test.invalid`,
  );
  const created = await apiHttp(
    '/principal/student-services/library/books',
    principal.token,
    { title: 'Single copy', author: 'Test Author', totalCopies: 1 },
  );
  const bookId = created.json.data.id;
  const own = await apiHttp(
    '/student/services/library/reservations',
    state.token,
    { bookId },
  );
  assert.equal(own.status, 201);
  const secondToken = generateAccessToken(String(state.other._id), 'student');
  await registerSession(String(state.other._id), secondToken, 'student');
  await put(StudentEnrollment, {
    studentId: state.otherStudent._id,
    branchId: state.branch._id,
    academicPeriodId: state.period._id,
    classId: state.cls._id,
    sectionId: state.section._id,
    status: 'active',
    effectiveFrom: new Date(Date.now() - 86400000),
    reason: 'Synthetic concurrent reservation test',
    updatedBy: state.other._id,
  });
  const second = await apiHttp(
    '/student/services/library/reservations',
    secondToken,
    { bookId },
  );
  assert.equal(second.status, 201);
  const results = await Promise.all(
    [own, second].map(x =>
      apiHttp(
        `/principal/student-services/library/reservations/${x.json.data.id}/approve`,
        principal.token,
        { expectedRevision: 1 },
        'POST',
      ),
    ),
  );
  assert.deepEqual(results.map(x => x.status).sort(), [200, 409]);
  const book = await LibraryBook.findById(bookId).lean();
  assert.equal(book?.reservedCopies, 1);
  assert.equal(book?.loanedCopies, 0);
  assert.equal(
    await LibraryReservation.countDocuments({ bookId, status: 'approved' }),
    1,
  );
});

test('Library issue revalidates the exact current enrollment and preserves the approved reservation when enrollment changes', async () => {
  const principal = await actor(
    'principal',
    `stale-enrollment-principal-${Date.now()}@test.invalid`,
  );
  const created = await apiHttp(
    '/principal/student-services/library/books',
    principal.token,
    { title: 'Enrollment scoped copy', author: 'Test Author', totalCopies: 1 },
  );
  assert.equal(created.status, 201);
  const reservation = await apiHttp(
    '/student/services/library/reservations',
    state.token,
    { bookId: created.json.data.id },
  );
  assert.equal(reservation.status, 201);
  const approved = await apiHttp(
    `/principal/student-services/library/reservations/${reservation.json.data.id}/approve`,
    principal.token,
    { expectedRevision: 1 },
    'POST',
  );
  assert.equal(approved.status, 200);
  assert.equal(approved.json.data.status, 'approved');

  // The shared workspace helper seeds enrollment through a raw insert and
  // omits canonical provenance fields. Normalize that fixture before using
  // the canonical enrollment transfer API to change current membership.
  const initialEnrollment = await StudentEnrollment.findById(
    state.enrollment._id,
  ).lean();
  assert.ok(initialEnrollment);
  assert.equal(initialEnrollment?.createdBy, undefined);
  await StudentEnrollment.collection.updateOne(
    { _id: state.enrollment._id },
    {
      $set: {
        revision: 1,
        reason: 'Synthetic initial enrollment fixture',
        createdBy: principal.user._id,
        updatedBy: principal.user._id,
      },
    },
  );
  const nextSection = await put(Section, {
    branchId: state.branch._id,
    classId: state.cls._id,
    name: 'B',
    code: 'B',
    isActive: true,
  });
  const transfer = await apiHttp(
    `/students/${state.student._id}/enrollments/${state.enrollment._id}/transfer?branchId=${state.branch._id}`,
    principal.token,
    {
      academicPeriodId: String(state.period._id),
      classId: String(state.cls._id),
      sectionId: String(nextSection._id),
      revision: 1,
      reason: 'Synthetic enrollment change after approval',
      operationId: 'b6_issue_stale_enrollment_01',
    },
  );
  assert.equal(transfer.status, 200, JSON.stringify(transfer.json));
  assert.notEqual(
    String(transfer.json.data.enrollment.id),
    String(state.enrollment._id),
  );

  const beforeReservation = await LibraryReservation.findById(
    reservation.json.data.id,
  ).lean();
  const beforeBook = await LibraryBook.findById(created.json.data.id).lean();
  assert.ok(beforeReservation);
  assert.ok(beforeBook);
  const issue = await apiHttp(
    `/principal/student-services/library/reservations/${reservation.json.data.id}/issue`,
    principal.token,
    {
      expectedRevision: beforeReservation!.revision,
      dueAt: new Date(Date.now() + 86400000).toISOString(),
    },
    'POST',
  );
  assert.equal(issue.status, 409);

  const afterReservation = await LibraryReservation.findById(
    reservation.json.data.id,
  ).lean();
  const afterBook = await LibraryBook.findById(created.json.data.id).lean();
  assert.equal(afterReservation?.status, 'approved');
  assert.equal(afterReservation?.revision, beforeReservation!.revision);
  assert.deepEqual(afterReservation?.history, beforeReservation!.history);
  assert.equal(afterBook?.reservedCopies, beforeBook!.reservedCopies);
  assert.equal(afterBook?.loanedCopies, beforeBook!.loanedCopies);
  assert.equal(afterBook?.reservedCopies, 1);
  assert.equal(afterBook?.loanedCopies, 0);
  assert.equal(
    await LibraryReservation.countDocuments({
      _id: reservation.json.data.id,
      status: 'issued',
    }),
    0,
  );
});

test('Activity registration remains pending guardian consent and cannot be finalized by Student acceptance or staff review', async () => {
  const principal = await actor(
    'principal',
    `activity-principal-${Date.now()}@test.invalid`,
  );
  const startsAt = new Date(Date.now() + 86400000 * 3);
  const registrationClosesAt = new Date(Date.now() + 86400000);
  const created = await apiHttp(
    '/principal/student-services/activities',
    principal.token,
    {
      title: 'Synthetic science club',
      description: 'Test only',
      startsAt: startsAt.toISOString(),
      registrationClosesAt: registrationClosesAt.toISOString(),
      capacity: 1,
    },
  );
  assert.equal(created.status, 201);
  const id = created.json.data.id;
  const listed = await apiHttp('/student/services/activities', state.token);
  assert.equal(listed.status, 200);
  assert.equal(listed.json.data.items[0].id, id);
  const registration = await apiHttp(
    `/student/services/activities/${id}/registrations`,
    state.token,
    {},
  );
  assert.equal(registration.status, 201);
  assert.equal(registration.json.data.status, 'pending_consent');
  const duplicate = await apiHttp(
    `/student/services/activities/${id}/registrations`,
    state.token,
    {},
  );
  assert.equal(duplicate.status, 409);
  const queue = await apiHttp(
    '/principal/student-services/activities',
    principal.token,
  );
  const row = queue.json.data.registrations[0];
  assert.equal(row.id, registration.json.data.id);
  const reviewed = await apiHttp(
    `/principal/student-services/activities/registrations/${row.id}/review`,
    principal.token,
    { expectedRevision: 1 },
    'POST',
  );
  assert.equal(reviewed.status, 200);
  assert.equal(reviewed.json.data.status, 'reviewed_pending_consent');
  assert.notEqual(reviewed.json.data.status, 'approved');
  const secondToken = await secondStudentToken();
  const capacityDenied = await apiHttp(
    `/student/services/activities/${id}/registrations`,
    secondToken,
    {},
  );
  assert.equal(capacityDenied.status, 409);
  const own = await apiHttp(
    '/student/services/activities/registrations',
    state.token,
  );
  assert.equal(own.json.data.items[0].status, 'reviewed_pending_consent');
  const activity = await SchoolActivity.findById(id).lean();
  assert.equal(activity?.reservedSeats, 1);
  assert.equal(
    await ActivityRegistration.collection.countDocuments({
      activityId: new Types.ObjectId(id),
      status: 'approved',
    }),
    0,
  );
  const cancellation = await apiHttp(
    `/student/services/activities/registrations/${row.id}/withdraw`,
    state.token,
    { expectedRevision: 2 },
    'POST',
  );
  assert.equal(cancellation.status, 200);
  assert.equal(cancellation.json.data.status, 'withdrawn');
  const nextStarts = new Date(Date.now() + 86400000 * 4);
  const nextActivity = await apiHttp(
    '/principal/student-services/activities',
    principal.token,
    {
      title: 'Synthetic second event',
      startsAt: nextStarts.toISOString(),
      registrationClosesAt: new Date(Date.now() + 86400000 * 2).toISOString(),
      capacity: 1,
    },
  );
  assert.equal(nextActivity.status, 201);
  const nextRegistration = await apiHttp(
    `/student/services/activities/${nextActivity.json.data.id}/registrations`,
    state.token,
    {},
  );
  assert.equal(nextRegistration.status, 201);
  const rejected = await apiHttp(
    `/principal/student-services/activities/registrations/${nextRegistration.json.data.id}/reject`,
    principal.token,
    { expectedRevision: 1 },
    'POST',
  );
  assert.equal(rejected.status, 200);
  assert.equal(rejected.json.data.status, 'rejected');
  assert.equal(
    (await SchoolActivity.findById(nextActivity.json.data.id).lean())
      ?.reservedSeats,
    0,
  );
});

test('Library and activity management require authenticated Principal scope and reject unsupported registration fields', async () => {
  assert.equal(
    (await apiHttp('/principal/student-services/library', '')).status,
    401,
  );
  assert.equal(
    (await apiHttp('/principal/student-services/library', state.token)).status,
    403,
  );
  const teacher = await actor('teacher', `teacher-${Date.now()}@test.invalid`);
  assert.equal(
    (await apiHttp('/principal/student-services/library', teacher.token))
      .status,
    403,
  );
  const malformed = await apiHttp(
    '/student/services/activities/000000000000000000000001/registrations',
    state.token,
    { guardianConsent: true },
  );
  assert.equal(malformed.status, 400);
});
