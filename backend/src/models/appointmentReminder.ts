import { model, Schema } from 'mongoose';

const schema = new Schema(
  {
    appointmentId: { type: Schema.Types.ObjectId, ref: 'StaffAppointment', required: true, immutable: true },
    appointmentRevision: { type: Number, required: true, min: 1, immutable: true },
    branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, immutable: true },
    recipientUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    recipientRole: { type: String, enum: ['parent', 'teacher', 'principal', 'counselor'], required: true, immutable: true },
    leadMinutes: { type: Number, required: true, min: 1, max: 10080, immutable: true },
    dueAt: { type: Date, required: true, immutable: true },
    status: { type: String, enum: ['pending', 'claimed', 'delivered', 'cancelled'], default: 'pending', required: true },
    claimId: { type: String, select: false },
    claimUntil: { type: Date, select: false },
    attempts: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true },
);

schema.index(
  { appointmentId: 1, appointmentRevision: 1, recipientUserId: 1, leadMinutes: 1 },
  { unique: true, name: 'appointment_reminder_identity_unique' },
);
schema.index({ status: 1, dueAt: 1, claimUntil: 1 }, { name: 'appointment_reminder_due_lookup' });

export const AppointmentReminder = model('AppointmentReminder', schema);
export const ensureAppointmentReminderIndexes = () => AppointmentReminder.createIndexes();
