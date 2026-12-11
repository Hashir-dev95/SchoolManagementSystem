import { randomUUID } from 'node:crypto';
import mongoose, { Types, type ClientSession } from 'mongoose';
import { AppointmentReminder as Reminder } from '../models/appointmentReminder';
import { StaffAppointment } from '../models/staffSelfService';
import { RequestContractError } from '../utils/request-validation';
import { notifyAppointmentParty } from './parent-appointment.service';
import { schoolDateTime, schoolTimezone } from './school-date.service';

const MAX_REMINDER_BATCH = 50;
const CLAIM_MS = 60_000;

export function configuredAppointmentReminderOffsets(raw = process.env.APPOINTMENT_REMINDER_OFFSETS_MINUTES) {
  if (!raw?.trim()) return [];
  const values = raw.split(',').map(value => Number(value.trim()));
  if (values.length > 5 || values.some(value => !Number.isSafeInteger(value) || value < 1 || value > 10080))
    throw new Error('APPOINTMENT_REMINDER_OFFSETS_MINUTES must contain at most five whole-minute offsets from 1 to 10080');
  return [...new Set(values)].sort((a, b) => b - a);
}

function schoolLocalInstant(date: string, time: string) {
  const targetText = `${date}T${time}:00`;
  const targetAsUtc = Date.parse(`${targetText}Z`);
  let candidate = targetAsUtc;
  for (let i = 0; i < 4; i++) {
    const observed = schoolDateTime(new Date(candidate));
    const observedAsUtc = Date.parse(`${observed.date}T${observed.time}:00Z`);
    candidate += targetAsUtc - observedAsUtc;
  }
  return new Date(candidate);
}

export async function syncAppointmentReminders(
  session: ClientSession,
  row: {
    _id: unknown; branchId: unknown; teacherId: unknown; staffRole?: string;
    parentUserId?: unknown; revision: number; status: string; date: string; startTime: string;
  },
) {
  if (!session.inTransaction()) throw new Error('Appointment reminders require the source transaction');
  await Reminder.collection.updateMany(
    { appointmentId: row._id, status: { $in: ['pending', 'claimed'] } },
    { $set: { status: 'cancelled' }, $unset: { claimId: 1, claimUntil: 1 } },
    { session },
  );
  if (row.status !== 'confirmed') return;
  const offsets = configuredAppointmentReminderOffsets();
  if (!offsets.length) return;
  const meetingAt = schoolLocalInstant(row.date, row.startTime);
  const recipients: { userId: unknown; role: 'parent' | 'teacher' | 'principal' | 'counselor' }[] = [];
  if (row.parentUserId) recipients.push({ userId: row.parentUserId, role: 'parent' });
  recipients.push({ userId: row.teacherId, role: row.staffRole === 'principal' ? 'principal' : row.staffRole === 'counselor' ? 'counselor' : 'teacher' });
  const documents = offsets.flatMap(leadMinutes => recipients.map(recipient => ({
    appointmentId: new Types.ObjectId(String(row._id)),
    appointmentRevision: row.revision,
    branchId: new Types.ObjectId(String(row.branchId)),
    recipientUserId: new Types.ObjectId(String(recipient.userId)),
    recipientRole: recipient.role,
    leadMinutes,
    dueAt: new Date(meetingAt.getTime() - leadMinutes * 60_000),
    status: meetingAt.getTime() - leadMinutes * 60_000 <= Date.now() ? 'cancelled' as const : 'pending' as const,
  })));
  if (documents.length) await Reminder.insertMany(documents, { session, ordered: true });
}

async function deliverReminder(reminderId: Types.ObjectId, claimId: string, now: Date) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const reminder = await Reminder.findOne({ _id: reminderId, status: 'claimed', claimId }).session(session);
      if (!reminder) return;
      const appointment = await StaffAppointment.findOne({
        _id: reminder.appointmentId,
        branchId: reminder.branchId,
        revision: reminder.appointmentRevision,
        status: 'confirmed',
      }).session(session);
      const meetingAt = appointment && schoolLocalInstant(appointment.date, appointment.startTime);
      if (!appointment || !meetingAt || meetingAt <= now) {
        reminder.status = 'cancelled';
        reminder.claimId = undefined;
        reminder.claimUntil = undefined;
        await reminder.save({ session });
        return;
      }
      const expectedRole = appointment.staffRole === 'principal' ? 'principal' : appointment.staffRole === 'counselor' ? 'counselor' : 'teacher';
      if (
        reminder.recipientRole === 'parent' && String(appointment.parentUserId) !== String(reminder.recipientUserId) ||
        reminder.recipientRole !== 'parent' && (reminder.recipientRole !== expectedRole || String(appointment.teacherId) !== String(reminder.recipientUserId))
      ) {
        reminder.status = 'cancelled';
        reminder.claimId = undefined;
        reminder.claimUntil = undefined;
        await reminder.save({ session });
        return;
      }
      const event = `appointment_reminder_${reminder.leadMinutes}m`;
      try {
        await notifyAppointmentParty(session, appointment, reminder.recipientUserId, reminder.recipientRole, event);
      } catch (error) {
        if (error instanceof RequestContractError && [403, 404].includes(error.status)) {
          reminder.status = 'cancelled';
          reminder.claimId = undefined;
          reminder.claimUntil = undefined;
          await reminder.save({ session });
          return;
        }
        throw error;
      }
      reminder.status = 'delivered';
      reminder.claimId = undefined;
      reminder.claimUntil = undefined;
      await reminder.save({ session });
    }, { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } finally {
    await session.endSession();
  }
}

export async function processDueAppointmentReminders(now = new Date(), requestedLimit = MAX_REMINDER_BATCH) {
  const limit = Math.max(1, Math.min(MAX_REMINDER_BATCH, Math.trunc(requestedLimit)));
  const processed: string[] = [];
  for (let i = 0; i < limit; i++) {
    const claimId = randomUUID();
    const reminder = await Reminder.findOneAndUpdate(
      {
        dueAt: { $lte: now },
        $or: [
          { status: 'pending' },
          { status: 'claimed', claimUntil: { $lte: now } },
        ],
      },
      { $set: { status: 'claimed', claimId, claimUntil: new Date(now.getTime() + CLAIM_MS) }, $inc: { attempts: 1 } },
      { sort: { dueAt: 1, _id: 1 }, new: true, readPreference: 'primary' },
    );
    if (!reminder) break;
    try {
      await deliverReminder(reminder._id, claimId, now);
      processed.push(String(reminder._id));
    } catch {
      await Reminder.updateOne({ _id: reminder._id, status: 'claimed', claimId }, { $set: { status: 'pending' }, $unset: { claimId: 1, claimUntil: 1 } });
    }
  }
  return { processed: processed.length };
}

export function startAppointmentReminderWorker() {
  if (!configuredAppointmentReminderOffsets().length) return undefined;
  let active = false;
  const timer = setInterval(() => {
    if (active) return;
    active = true;
    processDueAppointmentReminders().catch(() => {
      console.warn(JSON.stringify({ operation: 'appointments.reminders', category: 'unavailable' }));
    }).finally(() => { active = false; });
  }, 15_000);
  timer.unref();
  return timer;
}

export const appointmentReminderTimezone = () => schoolTimezone();
