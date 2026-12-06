import { Schema, model } from 'mongoose';
import { consumeStudentCustodyVerificationWritePermit, hasStudentCustodyVerificationWriteContext } from '../services/student-custody-verification.service';

const evidence = new Schema({
  evidenceId: { type: String, required: true, immutable: true, match: /^[a-f0-9]{32}$/ },
  revision: { type: Number, required: true, min: 1, immutable: true },
  digest: { type: String, required: true, immutable: true, match: /^[a-f0-9]{64}$/ },
}, { _id: false, strict: 'throw' });
const schema = new Schema({
  recordId: { type: Schema.Types.ObjectId, ref: 'StudentCustodyRecord', required: true, immutable: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, immutable: true },
  studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true, immutable: true },
  enrollmentId: { type: Schema.Types.ObjectId, ref: 'StudentEnrollment', required: true, immutable: true },
  recordRevision: { type: Number, required: true, min: 1, immutable: true },
  revision: { type: Number, required: true, min: 1, immutable: true, validate: Number.isSafeInteger },
  action: { type: String, enum: ['decision', 'revoked', 'invalidated'], required: true, immutable: true },
  outcome: { type: String, enum: ['verified', 'not_verified'], default: undefined, immutable: true },
  policyId: { type: Schema.Types.ObjectId, ref: 'CustodyPolicyRevision', required: true, immutable: true },
  policyRevision: { type: Number, required: true, min: 1, immutable: true },
  grantId: { type: Schema.Types.ObjectId, ref: 'CustodyVerifierGrant', required: true, immutable: true },
  grantRevision: { type: Number, required: true, min: 1, immutable: true },
  reviewerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  reason: { type: String, required: true, trim: true, minlength: 3, maxlength: 500, immutable: true },
  evidence: { type: [evidence], required: true, immutable: true },
  operationId: { type: String, required: true, immutable: true, match: /^[A-Za-z0-9._:-]{12,128}$/ },
  fingerprint: { type: String, required: true, immutable: true, select: false, match: /^[a-f0-9]{64}$/ },
  at: { type: Date, required: true, immutable: true },
  validUntil: { type: Date, default: null, immutable: true },
}, { timestamps: false, strict: 'throw', versionKey: false });
const reject = function (): never { throw new Error('Student custody verification history is append-only'); };
for (const op of ['updateOne','updateMany','replaceOne','findOneAndUpdate','findOneAndReplace','deleteOne','deleteMany','findOneAndDelete'] as const) {
  schema.pre(op, { query: true, document: false }, reject);
}
schema.pre('insertMany', reject);
schema.pre('bulkWrite', reject);
for (const method of ['updateOne', 'replaceOne', 'deleteOne'] as const) schema.methods[method] = reject;
for (const method of ['update','updateOne','updateMany','replaceOne','findOneAndUpdate','findOneAndReplace','findByIdAndUpdate','findOneAndDelete','findByIdAndDelete','findOneAndRemove','findByIdAndRemove','deleteOne','deleteMany','remove','insertMany','bulkWrite','bulkSave'] as const) schema.statics[method] = reject;
schema.statics.aggregate = reject;
schema.pre('save', async function () {
  if (!this.isNew) throw new Error('Student custody verification history is append-only');
  const tx = this.$session();
  if (!tx?.inTransaction() || !consumeStudentCustodyVerificationWritePermit(this, tx)) throw new Error('Verification persistence requires the scoped service writer');
  const prior = await StudentCustodyVerification.findOne({ recordId: this.recordId }).sort({ revision: -1 }).session(tx).lean();
  if (this.revision !== (prior?.revision ?? 0) + 1) throw new Error('Verification history revision is not contiguous');
  if ((this.action === 'decision') !== Boolean(this.outcome)) throw new Error('Verification decision outcome does not match action');
});
schema.index({ recordId: 1, revision: 1 }, { unique: true, name: 'student_custody_verification_revision_unique' });
schema.index({ reviewerId: 1, operationId: 1 }, { unique: true, name: 'student_custody_verification_operation_unique' });
schema.index({ branchId: 1, studentId: 1, enrollmentId: 1, recordId: 1, revision: -1 }, { name: 'student_custody_verification_scope' });
export const StudentCustodyVerification = model('StudentCustodyVerification', schema);
const nativeCollection = StudentCustodyVerification.collection as unknown as Record<string, unknown>;
for (const method of ['insertOne','insertMany','updateOne','updateMany','replaceOne','findOneAndUpdate','findOneAndReplace','deleteOne','deleteMany','findOneAndDelete','findOneAndReplace','remove','bulkWrite'] as const) {
  const original = nativeCollection[method];
  if (typeof original !== 'function') continue;
  Object.defineProperty(nativeCollection, method, { configurable: true, value: function (this: object, ...args: unknown[]) {
    if (!hasStudentCustodyVerificationWriteContext('StudentCustodyVerification')) throw new Error('Verification collection writes require the authorized service writer');
    return Reflect.apply(original, this, args);
  } });
}
export async function ensureStudentCustodyVerificationIndexes() { await StudentCustodyVerification.createIndexes(); }
