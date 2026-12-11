import mongoose from 'mongoose';
import type { ClientSession } from 'mongoose';
import type { JwtPayload } from './jwt.service';
import {
  currentAcademicActor,
  requireActiveAcademicBranch,
} from './teacher-scope.service';
import Branch from '../models/branch';
import { resolveStudentReadScope } from './student-self-scope.service';
import Student from '../models/student';
import User from '../models/user';
import {
  LibraryBook,
  LibraryReservation,
  SchoolActivity,
  ActivityRegistration,
} from '../models/libraryService';
import { StudentEnrollment } from '../models/studentEnrollment';
import {
  objectBody,
  objectIdField,
  textField,
  dateField,
  RequestContractError,
} from '../utils/request-validation';

const unavailable = () =>
  new RequestContractError(404, 'Library or activity record is unavailable');
const conflict = () =>
  new RequestContractError(
    409,
    'The record changed or the requested capacity is unavailable',
  );
const activeStaff = async (
  identity: JwtPayload | undefined,
  session?: ClientSession,
) => {
  const actor = await currentAcademicActor(identity, session);
  if (actor.role !== 'principal')
    throw new RequestContractError(
      403,
      'Authorized school staff scope is required',
    );
  const branchId = await requireActiveAcademicBranch(
    actor.branchId?.toString(),
    session,
  );
  return { actor, branchId };
};
const student = async (
  identity: JwtPayload | undefined,
  session?: ClientSession,
) => {
  const actor = await currentAcademicActor(identity, session);
  if (actor.role !== 'student' || !actor.branchId) throw unavailable();
  return resolveStudentReadScope(
    String(actor._id),
    String(actor.branchId),
    session,
  );
};
const revalidateReservationEnrollmentForIssue = async (
  row: { studentUserId: unknown; studentId: unknown; enrollmentId: unknown },
  branchId: string,
  session: ClientSession,
) => {
  const assertExactScope = async () => {
    const current = await resolveStudentReadScope(
      String(row.studentUserId),
      branchId,
      session,
    );
    if (
      String(current.student._id) !== String(row.studentId) ||
      String(current.enrollment._id) !== String(row.enrollmentId)
    )
      throw conflict();
    return current;
  };
  const current = await assertExactScope();
  for (const [collection, id] of [
    [User.collection.name, current.actor._id],
    [Branch.collection.name, new mongoose.Types.ObjectId(branchId)],
    [Student.collection.name, current.student._id],
    [StudentEnrollment.collection.name, current.enrollment._id],
  ] as const) {
    const fenced = await mongoose.connection
      .collection(collection)
      .updateOne({ _id: id }, { $inc: { __v: 1 } }, { session });
    if (!fenced.matchedCount) throw conflict();
  }
  await assertExactScope();
};
const pageArgs = (raw: Record<string, unknown>) => {
  if (Object.keys(raw).some(key => !['limit', 'cursor', 'q'].includes(key)))
    throw new RequestContractError(400, 'Unsupported filter');
  const limit = raw.limit === undefined ? 25 : Number(raw.limit);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50)
    throw new RequestContractError(400, 'Invalid page size');
  const cursor =
    raw.cursor === undefined ? undefined : objectIdField(raw.cursor, 'cursor');
  const q =
    raw.q === undefined
      ? ''
      : textField(raw.q, 'search', 80).toLocaleLowerCase();
  return { limit, cursor, q };
};
const bookDto = (row: any) => ({
  id: String(row._id),
  title: row.title,
  author: row.author,
  description: row.description,
  totalCopies: row.totalCopies,
  availableCopies: Math.max(
    0,
    row.totalCopies - row.reservedCopies - row.loanedCopies,
  ),
  isAvailable: row.isAvailable,
  revision: row.revision,
});
const recordDto = (row: any) => ({
  id: String(row._id),
  bookId: String(row.bookId),
  status: row.status,
  revision: row.revision,
  dueAt: row.dueAt?.toISOString() ?? null,
  history: row.history.map((event: any) => ({
    action: event.action,
    at: event.at.toISOString(),
    note: event.note ?? '',
  })),
});
const activityDto = (row: any) => ({
  id: String(row._id),
  title: row.title,
  description: row.description,
  startsAt: row.startsAt.toISOString(),
  registrationClosesAt: row.registrationClosesAt.toISOString(),
  capacity: row.capacity,
  availableSeats: Math.max(0, row.capacity - row.reservedSeats),
  isOpen: row.isOpen,
  revision: row.revision,
});
const registrationDto = (row: any) => ({
  id: String(row._id),
  activityId: String(row.activityId),
  status: row.status,
  revision: row.revision,
  history: row.history.map((event: any) => ({
    action: event.action,
    at: event.at.toISOString(),
    note: event.note ?? '',
  })),
});
const now = () => new Date();

export async function listStudentLibrary(
  identity: JwtPayload | undefined,
  raw: Record<string, unknown>,
) {
  const { limit, cursor, q } = pageArgs(raw);
  const ctx = await student(identity);
  const filter = {
    branchId: ctx.branchId,
    isAvailable: true,
    ...(cursor ? { _id: { $lt: cursor } } : {}),
    ...(q
      ? {
          $or: [
            { title: { $regex: escapeRegex(q), $options: 'i' } },
            { author: { $regex: escapeRegex(q), $options: 'i' } },
          ],
        }
      : {}),
  };
  const rows = await LibraryBook.find(filter)
    .sort({ _id: -1 })
    .limit(limit + 1)
    .read('primary')
    .lean();
  return {
    items: rows.slice(0, limit).map(bookDto),
    nextCursor: rows.length > limit ? String(rows[limit - 1]._id) : null,
    enrollmentId: String(ctx.enrollment._id),
  };
}
export async function listOwnLibraryRecords(identity: JwtPayload | undefined) {
  const ctx = await student(identity);
  const [reservations, loans] = await Promise.all([
    LibraryReservation.find({
      branchId: ctx.branchId,
      studentId: ctx.student._id,
      studentUserId: ctx.actor._id,
    })
      .sort({ updatedAt: -1 })
      .limit(100)
      .lean(),
    LibraryReservation.find({
      branchId: ctx.branchId,
      studentId: ctx.student._id,
      studentUserId: ctx.actor._id,
      status: { $in: ['issued', 'completed'] },
    })
      .sort({ updatedAt: -1 })
      .limit(100)
      .lean(),
  ]);
  const ids = [
    ...new Set([...reservations, ...loans].map(row => String(row.bookId))),
  ];
  const books = await LibraryBook.find({
    _id: { $in: ids },
    branchId: ctx.branchId,
  })
    .select('_id title author')
    .lean();
  const names = new Map(
    books.map(row => [
      String(row._id),
      { title: row.title, author: row.author },
    ]),
  );
  const withBook = (row: any) => ({
    ...recordDto(row),
    book: names.get(String(row.bookId)) ?? {
      title: 'Unavailable title',
      author: '',
    },
  });
  return {
    reservations: reservations.map(withBook),
    loans: loans.map(withBook),
  };
}
export async function requestLibraryReservation(
  identity: JwtPayload | undefined,
  raw: unknown,
) {
  const body = objectBody(raw, ['bookId']);
  const bookId = objectIdField(body.bookId, 'bookId');
  const tx = await mongoose.startSession();
  try {
    return await tx.withTransaction(async () => {
      const ctx = await student(identity, tx);
      const book = await LibraryBook.findOne({
        _id: bookId,
        branchId: ctx.branchId,
        isAvailable: true,
      }).session(tx);
      if (!book) throw unavailable();
      const at = now();
      const row = await LibraryReservation.create(
        [
          {
            branchId: ctx.branchId,
            studentId: ctx.student._id,
            studentUserId: ctx.actor._id,
            enrollmentId: ctx.enrollment._id,
            bookId: book._id,
            status: 'pending',
            revision: 1,
            history: [{ action: 'requested', actorId: ctx.actor._id, at }],
          },
        ],
        { session: tx },
      );
      return recordDto(row[0]);
    });
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) throw conflict();
    throw error;
  } finally {
    await tx.endSession();
  }
}
export async function cancelOwnLibraryReservation(
  identity: JwtPayload | undefined,
  idValue: unknown,
  raw: unknown,
) {
  const body = objectBody(raw, ['expectedRevision']);
  const id = objectIdField(idValue, 'reservationId');
  const revision = Number(body.expectedRevision);
  if (!Number.isSafeInteger(revision) || revision < 1)
    throw new RequestContractError(400, 'Invalid revision');
  const tx = await mongoose.startSession();
  try {
    return await tx.withTransaction(async () => {
      const ctx = await student(identity, tx);
      const row = await LibraryReservation.findOne({
        _id: id,
        branchId: ctx.branchId,
        studentId: ctx.student._id,
        studentUserId: ctx.actor._id,
        status: { $in: ['pending', 'approved'] },
        revision,
      }).session(tx);
      if (!row) throw conflict();
      if (row.status === 'approved') {
        const book = await LibraryBook.findOneAndUpdate(
          {
            _id: row.bookId,
            branchId: ctx.branchId,
            reservedCopies: { $gt: 0 },
          },
          {
            $inc: { reservedCopies: -1, revision: 1 },
            $push: {
              history: {
                action: 'updated',
                actorId: ctx.actor._id,
                at: now(),
                note: 'Reservation cancelled',
              },
            },
          },
          { returnDocument: 'after', session: tx },
        );
        if (!book) throw conflict();
      }
      row.status = 'cancelled';
      row.activeReservation = false;
      row.revision += 1;
      row.history.push({
        action: 'cancelled',
        actorId: ctx.actor._id,
        at: now(),
      });
      await row.save({ session: tx });
      return recordDto(row);
    });
  } finally {
    await tx.endSession();
  }
}
export async function listStaffLibrary(identity: JwtPayload | undefined) {
  const ctx = await activeStaff(identity);
  const [books, reservations] = await Promise.all([
    LibraryBook.find({ branchId: ctx.branchId })
      .sort({ title: 1 })
      .limit(200)
      .lean(),
    LibraryReservation.find({
      branchId: ctx.branchId,
      status: { $in: ['pending', 'approved', 'issued'] },
    })
      .sort({ updatedAt: -1 })
      .limit(200)
      .lean(),
  ]);
  const ids = [...new Set(reservations.map(row => String(row.bookId)))];
  const titles = await LibraryBook.find({
    _id: { $in: ids },
    branchId: ctx.branchId,
  })
    .select('_id title author')
    .lean();
  const map = new Map(
    titles.map(row => [
      String(row._id),
      { title: row.title, author: row.author },
    ]),
  );
  const students = await Student.find()
    .where('branchId').equals(ctx.branchId).where('isActive').equals(true)
    .where('_id').in(reservations.map(row=>row.studentId))
    .select('_id admissionNumber userId')
    .lean();
  const users = await User.find()
    .where('branchId').equals(ctx.branchId).where('role').equals('student').where('isActive').equals(true)
    .where('_id').in(students.map(row=>row.userId))
    .select('_id fullName')
    .lean();
  const userNames = new Map(users.map(row => [String(row._id), row.fullName]));
  const studentLabels = new Map(
    students.map(row => [
      String(row._id),
      {
        name: userNames.get(String(row.userId)) ?? 'Student unavailable',
        admissionNumber: row.admissionNumber,
      },
    ]),
  );
  return {
    books: books.map(bookDto),
    reservations: reservations.map((row: any) => ({
      ...recordDto(row),
      student: studentLabels.get(String(row.studentId)) ?? null,
      book: map.get(String(row.bookId)) ?? {
        title: 'Unavailable title',
        author: '',
      },
    })),
  };
}
export async function createLibraryBook(
  identity: JwtPayload | undefined,
  raw: unknown,
) {
  const body = objectBody(raw, [
    'title',
    'author',
    'description',
    'totalCopies',
  ]);
  const title = textField(body.title, 'title', 160, 1);
  const author = textField(body.author, 'author', 120, 1);
  const description =
    body.description === undefined
      ? ''
      : textField(body.description, 'description', 1000);
  const copies = Number(body.totalCopies);
  if (!Number.isSafeInteger(copies) || copies < 0 || copies > 5000)
    throw new RequestContractError(400, 'Invalid copy count');
  const ctx = await activeStaff(identity);
  const at = now();
  const book = await LibraryBook.create({
    branchId: ctx.branchId,
    title,
    author,
    description,
    totalCopies: copies,
    reservedCopies: 0,
    loanedCopies: 0,
    isAvailable: true,
    revision: 1,
    history: [{ action: 'created', actorId: ctx.actor._id, at }],
  });
  return bookDto(book);
}
export async function updateLibraryBook(
  identity: JwtPayload | undefined,
  idValue: unknown,
  raw: unknown,
) {
  const id = objectIdField(idValue, 'bookId');
  const body = objectBody(raw, [
    'title',
    'author',
    'description',
    'totalCopies',
    'isAvailable',
    'expectedRevision',
  ]);
  const expected = Number(body.expectedRevision);
  if (!Number.isSafeInteger(expected) || expected < 1)
    throw new RequestContractError(400, 'Invalid expected revision');
  const set: Record<string, unknown> = {};
  if (body.title !== undefined)
    set.title = textField(body.title, 'title', 160, 1);
  if (body.author !== undefined)
    set.author = textField(body.author, 'author', 120, 1);
  if (body.description !== undefined)
    set.description = textField(body.description, 'description', 1000);
  if (body.totalCopies !== undefined) {
    const n = Number(body.totalCopies);
    if (!Number.isSafeInteger(n) || n < 0 || n > 5000)
      throw new RequestContractError(400, 'Invalid copy count');
    set.totalCopies = n;
  }
  if (body.isAvailable !== undefined) {
    if (typeof body.isAvailable !== 'boolean')
      throw new RequestContractError(400, 'Invalid availability');
    set.isAvailable = body.isAvailable;
  }
  const ctx = await activeStaff(identity);
  const at = now();
  const minimumCopies = Number(set.totalCopies);
  const inventoryLimit = Number.isSafeInteger(minimumCopies)
    ? {
        $expr: {
          $gte: [
            minimumCopies,
            {
              $add: [
                { $ifNull: ['$reservedCopies', 0] },
                { $ifNull: ['$loanedCopies', 0] },
              ],
            },
          ],
        },
      }
    : {
        $expr: {
          $gte: [
            { $ifNull: ['$totalCopies', 0] },
            {
              $add: [
                { $ifNull: ['$reservedCopies', 0] },
                { $ifNull: ['$loanedCopies', 0] },
              ],
            },
          ],
        },
      };
  const book = await LibraryBook.findOneAndUpdate(
    { _id: id, branchId: ctx.branchId, revision: expected, ...inventoryLimit },
    {
      $set: set,
      $inc: { revision: 1 },
      $push: { history: { action: 'updated', actorId: ctx.actor._id, at } },
    },
    { returnDocument: 'after', runValidators: true },
  );
  if (!book) throw conflict();
  return bookDto(book);
}
export async function manageLibraryReservation(
  identity: JwtPayload | undefined,
  idValue: unknown,
  raw: unknown,
  action: 'approve' | 'reject' | 'issue' | 'return',
) {
  const id = objectIdField(idValue, 'reservationId');
  const body = objectBody(raw, ['expectedRevision', 'dueAt', 'note']);
  const expected = Number(body.expectedRevision);
  if (!Number.isSafeInteger(expected) || expected < 1)
    throw new RequestContractError(400, 'Invalid expected revision');
  const dueAt = action === 'issue' ? dateField(body.dueAt, 'dueAt') : undefined;
  if (dueAt && dueAt <= now())
    throw new RequestContractError(400, 'Due date must be in the future');
  const note = body.note === undefined ? '' : textField(body.note, 'note', 300);
  const tx = await mongoose.startSession();
  try {
    return await tx.withTransaction(async () => {
      const ctx = await activeStaff(identity, tx);
      const row = await LibraryReservation.findOne({
        _id: id,
        branchId: ctx.branchId,
      }).session(tx);
      if (!row) throw unavailable();
      if (row.revision !== expected) throw conflict();
      const at = now();
      if (action === 'approve' || action === 'issue') {
        if (
          (action === 'approve' && row.status !== 'pending') ||
          (action === 'issue' && row.status !== 'approved')
        )
          throw conflict();
        if (action === 'approve') {
          const current = await resolveStudentReadScope(
            String(row.studentUserId),
            ctx.branchId,
            tx,
          );
          if (
            String(current.student._id) !== String(row.studentId) ||
            String(current.enrollment._id) !== String(row.enrollmentId)
          )
            throw conflict();
        }
        if (action === 'issue')
          await revalidateReservationEnrollmentForIssue(
            row,
            ctx.branchId,
            tx,
          );
        const bookFilter: any = { _id: row.bookId, branchId: ctx.branchId };
        if (action === 'approve') {
          bookFilter.isAvailable = true;
          bookFilter.$expr = {
            $gt: [
              {
                $subtract: [
                  '$totalCopies',
                  { $add: ['$reservedCopies', '$loanedCopies'] },
                ],
              },
              0,
            ],
          };
        } else bookFilter.reservedCopies = { $gt: 0 };
        const bookUpdate =
          action === 'approve'
            ? {
                $inc: { reservedCopies: 1, revision: 1 },
                $push: {
                  history: {
                    action: 'approved',
                    actorId: ctx.actor._id,
                    at,
                    note,
                  },
                },
              }
            : {
                $inc: { reservedCopies: -1, loanedCopies: 1, revision: 1 },
                $push: {
                  history: {
                    action: 'issued',
                    actorId: ctx.actor._id,
                    at,
                    note,
                  },
                },
              };
        if (
          !(await LibraryBook.findOneAndUpdate(bookFilter, bookUpdate, {
            returnDocument: 'after',
            session: tx,
          }))
        )
          throw conflict();
        row.status = action === 'approve' ? 'approved' : 'issued';
        if (dueAt) row.dueAt = dueAt;
      } else if (action === 'reject') {
        if (row.status !== 'pending') throw conflict();
        row.status = 'rejected';
      } else {
        if (row.status !== 'issued') throw conflict();
        if (
          !(await LibraryBook.findOneAndUpdate(
            {
              _id: row.bookId,
              branchId: ctx.branchId,
              loanedCopies: { $gt: 0 },
            },
            {
              $inc: { loanedCopies: -1, revision: 1 },
              $push: {
                history: {
                  action: 'returned',
                  actorId: ctx.actor._id,
                  at,
                  note,
                },
              },
            },
            { returnDocument: 'after', session: tx },
          ))
        )
          throw conflict();
        row.status = 'completed';
      }
      if (action === 'reject' || action === 'return')
        row.activeReservation = false;
      row.revision += 1;
      row.history.push({
        action:
          action === 'approve'
            ? 'approved'
            : action === 'issue'
            ? 'issued'
            : action === 'return'
            ? 'returned'
            : action,
        actorId: ctx.actor._id,
        at,
        note,
      });
      await row.save({ session: tx });
      return recordDto(row);
    });
  } finally {
    await tx.endSession();
  }
}
export async function listStudentActivities(
  identity: JwtPayload | undefined,
  raw: Record<string, unknown>,
) {
  const { limit, cursor, q } = pageArgs(raw);
  const ctx = await student(identity);
  const filter: any = {
    branchId: ctx.branchId,
    isOpen: true,
    registrationClosesAt: { $gt: now() },
    ...(cursor ? { _id: { $lt: cursor } } : {}),
  };
  if (q)
    filter.$or = [
      { title: { $regex: escapeRegex(q), $options: 'i' } },
      { description: { $regex: escapeRegex(q), $options: 'i' } },
    ];
  const rows = await SchoolActivity.find(filter)
    .sort({ _id: -1 })
    .limit(limit + 1)
    .read('primary')
    .lean();
  const regs = await ActivityRegistration.find({
    studentUserId: ctx.actor._id,
    studentId: ctx.student._id,
    enrollmentId: ctx.enrollment._id,
    activityId: { $in: rows.map(row => row._id) },
  })
    .select('activityId status')
    .lean();
  const statuses = new Map(regs.map(r => [String(r.activityId), r.status]));
  return {
    items: rows.slice(0, limit).map(row => ({
      ...activityDto(row),
      registrationStatus: statuses.get(String(row._id)) ?? null,
    })),
    nextCursor: rows.length > limit ? String(rows[limit - 1]._id) : null,
  };
}
export async function listOwnActivityRegistrations(
  identity: JwtPayload | undefined,
) {
  const ctx = await student(identity);
  const rows = await ActivityRegistration.find({
    branchId: ctx.branchId,
    studentId: ctx.student._id,
    studentUserId: ctx.actor._id,
  })
    .sort({ updatedAt: -1 })
    .limit(100)
    .lean();
  const activities = await SchoolActivity.find({
    _id: { $in: rows.map(r => r.activityId) },
    branchId: ctx.branchId,
  })
    .select('_id title startsAt')
    .lean();
  const map = new Map(
    activities.map(a => [
      String(a._id),
      { title: a.title, startsAt: a.startsAt.toISOString() },
    ]),
  );
  return {
    items: rows.map((r: any) => ({
      ...registrationDto(r),
      activity: map.get(String(r.activityId)) ?? {
        title: 'Unavailable activity',
        startsAt: '',
      },
    })),
  };
}
export async function registerForActivity(
  identity: JwtPayload | undefined,
  idValue: unknown,
) {
  const activityId = objectIdField(idValue, 'activityId');
  const tx = await mongoose.startSession();
  try {
    return await tx.withTransaction(async () => {
      const ctx = await student(identity, tx);
      const at = now();
      if (
        await ActivityRegistration.exists({
          studentUserId: ctx.actor._id,
          activityId,
          activeRegistration: true,
        }).session(tx)
      )
        throw conflict();
      const eligible = await SchoolActivity.findOne({
        _id: activityId,
        branchId: ctx.branchId,
        isOpen: true,
        registrationClosesAt: { $gt: at },
      }).session(tx);
      if (!eligible) throw unavailable();
      const activity = await SchoolActivity.findOneAndUpdate(
        {
          _id: activityId,
          branchId: ctx.branchId,
          isOpen: true,
          registrationClosesAt: { $gt: at },
          $expr: { $lt: ['$reservedSeats', '$capacity'] },
        },
        { $inc: { reservedSeats: 1, revision: 1 } },
        { returnDocument: 'after', session: tx },
      );
      if (!activity) throw conflict();
      const [row] = await ActivityRegistration.create(
        [
          {
            branchId: ctx.branchId,
            activityId: activity._id,
            studentId: ctx.student._id,
            studentUserId: ctx.actor._id,
            enrollmentId: ctx.enrollment._id,
            status: 'pending_consent',
            revision: 1,
            history: [
              {
                action: 'requested',
                actorId: ctx.actor._id,
                at,
                note: 'Guardian consent workflow unavailable; participation is not finalized',
              },
            ],
          },
        ],
        { session: tx },
      );
      return registrationDto(row);
    });
  } catch (e) {
    if ((e as { code?: number })?.code === 11000) throw conflict();
    throw e;
  } finally {
    await tx.endSession();
  }
}
export async function withdrawActivityRegistration(
  identity: JwtPayload | undefined,
  idValue: unknown,
  raw: unknown,
) {
  const body = objectBody(raw, ['expectedRevision']);
  const id = objectIdField(idValue, 'registrationId');
  const revision = Number(body.expectedRevision);
  if (!Number.isSafeInteger(revision) || revision < 1)
    throw new RequestContractError(400, 'Invalid revision');
  const tx = await mongoose.startSession();
  try {
    return await tx.withTransaction(async () => {
      const ctx = await student(identity, tx);
      const row = await ActivityRegistration.findOne({
        _id: id,
        branchId: ctx.branchId,
        studentId: ctx.student._id,
        studentUserId: ctx.actor._id,
        status: { $in: ['pending_consent', 'reviewed_pending_consent'] },
        revision,
      }).session(tx);
      if (!row) throw conflict();
      const activity = await SchoolActivity.findOneAndUpdate(
        {
          _id: row.activityId,
          branchId: ctx.branchId,
          reservedSeats: { $gt: 0 },
        },
        { $inc: { reservedSeats: -1, revision: 1 } },
        { returnDocument: 'after', session: tx },
      );
      if (!activity) throw conflict();
      row.status = 'withdrawn';
      row.activeRegistration = false;
      row.revision += 1;
      row.history.push({
        action: 'cancelled',
        actorId: ctx.actor._id,
        at: now(),
      });
      await row.save({ session: tx });
      return registrationDto(row);
    });
  } finally {
    await tx.endSession();
  }
}
export async function listStaffActivities(identity: JwtPayload | undefined) {
  const ctx = await activeStaff(identity);
  const [activities, registrations] = await Promise.all([
    SchoolActivity.find({ branchId: ctx.branchId })
      .sort({ startsAt: 1 })
      .limit(200)
      .lean(),
    ActivityRegistration.find({
      branchId: ctx.branchId,
      status: { $in: ['pending_consent', 'reviewed_pending_consent'] },
    })
      .sort({ updatedAt: -1 })
      .limit(200)
      .lean(),
  ]);
  return {
    activities: activities.map(activityDto),
    registrations: registrations.map(registrationDto),
  };
}
export async function createSchoolActivity(
  identity: JwtPayload | undefined,
  raw: unknown,
) {
  const body = objectBody(raw, [
    'title',
    'description',
    'startsAt',
    'registrationClosesAt',
    'capacity',
  ]);
  const title = textField(body.title, 'title', 120, 1);
  const description =
    body.description === undefined
      ? ''
      : textField(body.description, 'description', 1000);
  const startsAt = dateField(body.startsAt, 'startsAt');
  const closes = dateField(body.registrationClosesAt, 'registrationClosesAt');
  const capacity = Number(body.capacity);
  if (
    closes > startsAt ||
    closes <= now() ||
    !Number.isSafeInteger(capacity) ||
    capacity < 1 ||
    capacity > 1000
  )
    throw new RequestContractError(
      400,
      'Invalid activity schedule or capacity',
    );
  const ctx = await activeStaff(identity);
  const at = now();
  const row = await SchoolActivity.create({
    branchId: ctx.branchId,
    createdBy: ctx.actor._id,
    title,
    description,
    startsAt,
    registrationClosesAt: closes,
    capacity,
    reservedSeats: 0,
    isOpen: true,
    revision: 1,
    history: [{ action: 'created', actorId: ctx.actor._id, at }],
  });
  return activityDto(row);
}
export async function updateSchoolActivity(
  identity: JwtPayload | undefined,
  idValue: unknown,
  raw: unknown,
) {
  const id = objectIdField(idValue, 'activityId');
  const body = objectBody(raw, [
    'title',
    'description',
    'startsAt',
    'registrationClosesAt',
    'capacity',
    'isOpen',
    'expectedRevision',
  ]);
  const revision = Number(body.expectedRevision);
  if (!Number.isSafeInteger(revision) || revision < 1)
    throw new RequestContractError(400, 'Invalid expected revision');
  const set: Record<string, unknown> = {};
  if (body.title !== undefined)
    set.title = textField(body.title, 'title', 120, 1);
  if (body.description !== undefined)
    set.description = textField(body.description, 'description', 1000);
  if (body.startsAt !== undefined)
    set.startsAt = dateField(body.startsAt, 'startsAt');
  if (body.registrationClosesAt !== undefined)
    set.registrationClosesAt = dateField(
      body.registrationClosesAt,
      'registrationClosesAt',
    );
  if (body.isOpen !== undefined) {
    if (typeof body.isOpen !== 'boolean')
      throw new RequestContractError(400, 'Invalid activity state');
    set.isOpen = body.isOpen;
  }
  if (body.capacity !== undefined) {
    const value = Number(body.capacity);
    if (!Number.isSafeInteger(value) || value < 1 || value > 1000)
      throw new RequestContractError(400, 'Invalid activity capacity');
    set.capacity = value;
  }
  const ctx = await activeStaff(identity);
  const current = await SchoolActivity.findOne({
    _id: id,
    branchId: ctx.branchId,
    revision,
  }).lean();
  if (!current) throw conflict();
  const start = (set.startsAt as Date | undefined) ?? current.startsAt;
  const close =
    (set.registrationClosesAt as Date | undefined) ??
    current.registrationClosesAt;
  const nextCapacity = (set.capacity as number | undefined) ?? current.capacity;
  if (close > start || nextCapacity < current.reservedSeats)
    throw new RequestContractError(
      409,
      'Schedule or capacity conflicts with current registrations',
    );
  const row = await SchoolActivity.findOneAndUpdate(
    {
      _id: id,
      branchId: ctx.branchId,
      revision,
      $expr: { $gte: [nextCapacity, '$reservedSeats'] },
    },
    {
      $set: set,
      $inc: { revision: 1 },
      $push: {
        history: { action: 'updated', actorId: ctx.actor._id, at: now() },
      },
    },
    { returnDocument: 'after', runValidators: true },
  );
  if (!row) throw conflict();
  return activityDto(row);
}
export async function reviewActivityRegistration(
  identity: JwtPayload | undefined,
  idValue: unknown,
  raw: unknown,
  action: 'review' | 'reject',
) {
  const id = objectIdField(idValue, 'registrationId');
  const body = objectBody(raw, ['expectedRevision', 'note']);
  const revision = Number(body.expectedRevision);
  if (!Number.isSafeInteger(revision) || revision < 1)
    throw new RequestContractError(400, 'Invalid expected revision');
  const note = body.note === undefined ? '' : textField(body.note, 'note', 300);
  const tx = await mongoose.startSession();
  try {
    return await tx.withTransaction(async () => {
      const ctx = await activeStaff(identity, tx);
      const row = await ActivityRegistration.findOne({
        _id: id,
        branchId: ctx.branchId,
        revision,
        status: { $in: ['pending_consent', 'reviewed_pending_consent'] },
      }).session(tx);
      if (!row) throw conflict();
      if (action === 'review') {
        const current = await resolveStudentReadScope(
          String(row.studentUserId),
          ctx.branchId,
          tx,
        );
        if (
          String(current.student._id) !== String(row.studentId) ||
          String(current.enrollment._id) !== String(row.enrollmentId)
        )
          throw conflict();
      }
      const at = now();
      if (action === 'reject') {
        const activity = await SchoolActivity.findOneAndUpdate(
          {
            _id: row.activityId,
            branchId: ctx.branchId,
            reservedSeats: { $gt: 0 },
          },
          { $inc: { reservedSeats: -1, revision: 1 } },
          { returnDocument: 'after', session: tx },
        );
        if (!activity) throw conflict();
        row.status = 'rejected';
        row.activeRegistration = false;
        row.history.push({
          action: 'rejected',
          actorId: ctx.actor._id,
          at,
          note,
        });
      } else {
        row.status = 'reviewed_pending_consent';
        row.history.push({
          action: 'updated',
          actorId: ctx.actor._id,
          at,
          note: 'Staff reviewed; guardian consent remains pending',
        });
      }
      row.revision += 1;
      await row.save({ session: tx });
      return registrationDto(row);
    });
  } finally {
    await tx.endSession();
  }
}
function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
