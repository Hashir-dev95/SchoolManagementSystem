import { model, Schema } from 'mongoose';

const historySchema = new Schema({
  action: { type: String, enum: ['assigned', 'revoked'], required: true },
  actorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  revision: { type: Number, min: 1, required: true },
  createdAt: { type: Date, required: true },
}, { _id: false });

const schema = new Schema({
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, immutable: true },
  counselorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true, immutable: true },
  enrollmentId: { type: Schema.Types.ObjectId, ref: 'StudentEnrollment', required: true, immutable: true },
  status: { type: String, enum: ['active', 'revoked'], required: true, default: 'active' },
  revision: { type: Number, min: 1, required: true, default: 1 },
  history: { type: [historySchema], required: true },
}, { timestamps: true });

schema.index({ branchId: 1, counselorId: 1, studentId: 1, enrollmentId: 1 }, { unique: true, name: 'counselor_appointment_assignment_identity_unique' });
schema.index({ branchId: 1, counselorId: 1, status: 1, enrollmentId: 1 });
schema.index({ branchId: 1, studentId: 1, enrollmentId: 1, status: 1 });

export const CounselorAppointmentAssignment = model('CounselorAppointmentAssignment', schema);
export const ensureCounselorAppointmentAssignmentIndexes = () => CounselorAppointmentAssignment.createIndexes();
