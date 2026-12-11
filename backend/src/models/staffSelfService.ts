import { Schema, Types, model } from 'mongoose';
import { AppointmentReminder } from './appointmentReminder';

const owner = {
  branchId: {
    type: Schema.Types.ObjectId,
    ref: 'Branch',
    required: true,
    index: true,
  },
  teacherId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
};
// Read-side records supplied by trusted payroll/HR provisioning only. No Teacher
// upload, release, salary calculation or storage URL is accepted by this module.
const file = {
  content: { type: Buffer, select: false },
  mime: { type: String, enum: ['application/pdf', 'image/png', 'image/jpeg'] },
};
const payslip = new Schema(
  {
    ...owner,
    period: { type: String, required: true, maxlength: 80 },
    status: { type: String, enum: ['draft', 'approved'], required: true },
    approvedAt: Date,
    netAmount: { type: Number, min: 0 },
    currency: { type: String, match: /^[A-Z]{3}$/ },
    ...file,
    hasFile: { type: Boolean, default: false },
  },
  { timestamps: true },
);
payslip.index({ branchId: 1, teacherId: 1, period: 1 }, { unique: true });
const document = new Schema(
  {
    ...owner,
    title: { type: String, required: true, maxlength: 120 },
    documentType: { type: String, required: true, maxlength: 80 },
    expiresOn: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    visibleToOwner: { type: Boolean, default: false },
    ...file,
    hasFile: { type: Boolean, default: false },
  },
  { timestamps: true },
);
const leave = new Schema(
  {
    ...owner,
    leaveType: {
      type: String,
      enum: ['personal', 'sick', 'unpaid'],
      required: true,
    },
    startDate: { type: String, required: true },
    endDate: { type: String, required: true },
    days: { type: Number, required: true, min: 1 },
    reason: { type: String, required: true, maxlength: 350 },
    approvalRequestId: {
      type: Schema.Types.ObjectId,
      ref: 'ApprovalRequest',
      required: true,
    },
  },
  { timestamps: true },
);
leave.index({ approvalRequestId: 1 }, { unique: true });
const history = new Schema(
  {
    action: {
      type: String,
      enum: [
        'offered',
        'confirmed',
        'rescheduled',
        'cancelled',
        'completed',
        'parent_booked',
        'parent_cancelled',
        'private_followup_updated',
        'no_show',
        'no_show_corrected',
      ],
      required: true,
    },
    date: { type: String, required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    createdAt: { type: Date, required: true },
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    reason: { type: String, maxlength: 500, select: false },
  },
  { _id: false },
);
const appointment = new Schema(
  {
    ...owner,
    staffRole: { type: String, enum: ['teacher', 'principal', 'counselor'], default: 'teacher', required: true },
    title: { type: String, required: true, maxlength: 120 },
    date: { type: String, required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    status: {
      type: String,
      enum: ['available', 'confirmed', 'cancelled', 'completed', 'no_show', 'no_show_corrected'],
      required: true,
    },
    studentId: { type: Schema.Types.ObjectId, ref: 'Student' },
    classId: { type: Schema.Types.ObjectId, ref: 'Class' },
    sectionId: { type: Schema.Types.ObjectId, ref: 'Section' },
    subjectId: { type: Schema.Types.ObjectId, ref: 'Subject' },
    parentUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    enrollmentId: { type: Schema.Types.ObjectId, ref: 'StudentEnrollment' },
    parentReason: { type: String, maxlength: 500, select: false },
    privateFollowUp: { type: String, maxlength: 2000, select: false },
    revision: { type: Number, default: 1, required: true },
    history: { type: [history], default: [] },
  },
  { timestamps: true },
);
appointment.index({
  branchId: 1,
  staffRole: 1,
  teacherId: 1,
  date: 1,
  status: 1,
  startTime: 1,
  endTime: 1,
});
appointment.index(
  { branchId: 1, staffRole: 1, status: 1, date: 1, teacherId: 1, startTime: 1 },
  { name: 'staff_appointment_parent_slot_lookup' },
);
appointment.index(
  { parentUserId: 1, studentId: 1, enrollmentId: 1, date: -1, startTime: -1 },
  { name: 'staff_appointment_parent_history_lookup' },
);
const receipt = new Schema(
  {
    ...owner,
    clientOperationId: { type: String, required: true },
    fingerprint: { type: String, required: true },
    resultId: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);
receipt.index({ teacherId: 1, clientOperationId: 1 }, { unique: true });
const parentAppointmentReceipt = new Schema(
  {
    parentUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, immutable: true },
    teacherId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    clientOperationId: { type: String, required: true, immutable: true },
    fingerprint: { type: String, required: true, immutable: true },
    resultId: { type: Schema.Types.ObjectId, required: true, immutable: true },
  },
  { timestamps: true },
);
parentAppointmentReceipt.index(
  { parentUserId: 1, clientOperationId: 1 },
  { unique: true, name: 'parent_appointment_operation_unique' },
);

export const StaffPayslip = model('StaffPayslip', payslip);
export const StaffDocument = model('StaffDocument', document);
export const StaffLeave = model('StaffLeave', leave);
export const StaffAppointment = model('StaffAppointment', appointment);
export const StaffSelfServiceReceipt = model(
  'StaffSelfServiceReceipt',
  receipt,
);
export const ParentAppointmentReceipt = model(
  'ParentAppointmentReceipt',
  parentAppointmentReceipt,
);

// Keep embedded history well below MongoDB's BSON document ceiling. The final
// two event slots are reserved for no-show plus its one permitted correction.
// Existing records beyond the ordinary threshold are grandfathered: ordinary
// writes stop, while the finite terminal state machine may append its required
// terminal event(s) without rewriting or truncating prior history.
export const STAFF_APPOINTMENT_HISTORY_MAX_EVENTS = 64;
export const STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT = 62;
export const STAFF_APPOINTMENT_HISTORY_EVENT_MAX_BYTES = 1024;

export type StaffAppointmentHistoryEventInput = {
  action: 'offered' | 'confirmed' | 'rescheduled' | 'cancelled' | 'completed' |
    'parent_booked' | 'parent_cancelled' | 'private_followup_updated' |
    'no_show' | 'no_show_corrected';
  date: string;
  startTime: string;
  endTime: string;
  createdAt: Date;
  actorUserId?: Types.ObjectId | string;
  reason?: string;
};

export type StaffAppointmentHistoryTransition = 'ordinary' | 'terminal' | 'no-show';

/**
 * Shared capacity and event-size guard for every supported appointment writer.
 * A no-show reserves its correction event. Once an existing row is at the
 * ordinary threshold, only terminal state transitions are allowed; their
 * finite status graph bounds any grandfathered over-cap appends.
 */
export function hasStaffAppointmentHistoryCapacity(
  historyLength: number,
  event: StaffAppointmentHistoryEventInput,
  transition: StaffAppointmentHistoryTransition,
): boolean {
  if (!Number.isSafeInteger(historyLength) || historyLength < 0) return false;
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(event.date) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(event.startTime) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(event.endTime) ||
    event.reason !== undefined && event.reason.length > 500 ||
    Buffer.byteLength(JSON.stringify(event), 'utf8') > STAFF_APPOINTMENT_HISTORY_EVENT_MAX_BYTES
  ) return false;

  if (transition === 'ordinary') return historyLength < STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT;
  if (historyLength >= STAFF_APPOINTMENT_HISTORY_ORDINARY_LIMIT) return true;
  if (transition === 'no-show') return historyLength + 2 <= STAFF_APPOINTMENT_HISTORY_MAX_EVENTS;
  return historyLength < STAFF_APPOINTMENT_HISTORY_MAX_EVENTS;
}

export const ensureStaffSelfServiceIndexes = async () => {
  await Promise.all(
    [
      StaffPayslip,
      StaffDocument,
      StaffLeave,
      StaffAppointment,
      AppointmentReminder,
      StaffSelfServiceReceipt,
      ParentAppointmentReceipt,
    ].map(m => m.createIndexes()),
  );
};
