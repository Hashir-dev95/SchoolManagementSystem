import { Schema, model } from 'mongoose';

const history = new Schema(
  {
    action: {
      type: String,
      required: true,
      enum: [
        'created',
        'updated',
        'requested',
        'approved',
        'rejected',
        'cancelled',
        'issued',
        'returned',
      ],
    },
    actorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    at: { type: Date, required: true, immutable: true },
    note: { type: String, maxlength: 300, immutable: true },
  },
  { _id: false },
);

const bookSchema = new Schema(
  {
    branchId: {
      type: Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
      immutable: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 160,
    },
    author: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 120,
    },
    description: { type: String, trim: true, maxlength: 1000, default: '' },
    totalCopies: { type: Number, required: true, min: 0, max: 5000 },
    reservedCopies: { type: Number, required: true, default: 0, min: 0 },
    loanedCopies: { type: Number, required: true, default: 0, min: 0 },
    isAvailable: { type: Boolean, required: true, default: true },
    revision: { type: Number, required: true, default: 1, min: 1 },
    history: { type: [history], default: [] },
  },
  { timestamps: true },
);
bookSchema.index({ branchId: 1, isAvailable: 1, title: 1 });
export const LibraryBook = model('LibraryBook', bookSchema);

const reservationSchema = new Schema(
  {
    branchId: {
      type: Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
      immutable: true,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: 'Student',
      required: true,
      immutable: true,
    },
    studentUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    enrollmentId: {
      type: Schema.Types.ObjectId,
      ref: 'StudentEnrollment',
      required: true,
      immutable: true,
    },
    bookId: {
      type: Schema.Types.ObjectId,
      ref: 'LibraryBook',
      required: true,
      immutable: true,
    },
    activeReservation: { type: Boolean, required: true, default: true },
    status: {
      type: String,
      required: true,
      enum: [
        'pending',
        'approved',
        'rejected',
        'cancelled',
        'issued',
        'completed',
      ],
      default: 'pending',
    },
    revision: { type: Number, required: true, default: 1 },
    dueAt: Date,
    history: { type: [history], default: [] },
  },
  { timestamps: true },
);
reservationSchema.index({ branchId: 1, studentUserId: 1, updatedAt: -1 });
reservationSchema.index({ branchId: 1, bookId: 1, status: 1 });
reservationSchema.index(
  { studentUserId: 1, bookId: 1 },
  { unique: true, partialFilterExpression: { activeReservation: true } },
);
export const LibraryReservation = model(
  'LibraryReservation',
  reservationSchema,
);

const activitySchema = new Schema(
  {
    branchId: {
      type: Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
      immutable: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 120,
    },
    description: { type: String, trim: true, maxlength: 1000, default: '' },
    startsAt: { type: Date, required: true },
    registrationClosesAt: { type: Date, required: true },
    capacity: { type: Number, required: true, min: 1, max: 1000 },
    reservedSeats: { type: Number, required: true, default: 0, min: 0 },
    isOpen: { type: Boolean, required: true, default: true },
    revision: { type: Number, required: true, default: 1 },
    history: { type: [history], default: [] },
  },
  { timestamps: true },
);
activitySchema.index({ branchId: 1, isOpen: 1, startsAt: 1 });
export const SchoolActivity = model('SchoolActivity', activitySchema);

const registrationSchema = new Schema(
  {
    branchId: {
      type: Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
      immutable: true,
    },
    activityId: {
      type: Schema.Types.ObjectId,
      ref: 'SchoolActivity',
      required: true,
      immutable: true,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: 'Student',
      required: true,
      immutable: true,
    },
    studentUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    enrollmentId: {
      type: Schema.Types.ObjectId,
      ref: 'StudentEnrollment',
      required: true,
      immutable: true,
    },
    activeRegistration: { type: Boolean, required: true, default: true },
    status: {
      type: String,
      required: true,
      enum: [
        'pending_consent',
        'reviewed_pending_consent',
        'rejected',
        'withdrawn',
      ],
      default: 'pending_consent',
    },
    revision: { type: Number, required: true, default: 1 },
    history: { type: [history], default: [] },
  },
  { timestamps: true },
);
registrationSchema.index(
  { studentUserId: 1, activityId: 1 },
  { unique: true, partialFilterExpression: { activeRegistration: true } },
);
registrationSchema.index({ branchId: 1, activityId: 1, status: 1 });
export const ActivityRegistration = model(
  'ActivityRegistration',
  registrationSchema,
);

export const ensureLibraryServiceIndexes = async () =>
  Promise.all([
    LibraryBook.createIndexes(),
    LibraryReservation.createIndexes(),
    SchoolActivity.createIndexes(),
    ActivityRegistration.createIndexes(),
  ]);
