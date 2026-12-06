import { Schema, model } from 'mongoose';
import { consumeCollectorWriteContext, hasCollectorModelWriteContext } from '../services/collector-verification-record.service';
import { CollectorVerificationRecord } from './collectorVerificationRecord';

const evidenceSchema = new Schema({
  evidenceId: { type: String, required: true, immutable: true, match: /^[a-f0-9]{32}$/ },
  revision: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
  digest: { type: String, required: true, immutable: true, match: /^[a-f0-9]{64}$/ },
}, { _id: false, strict: 'throw' });

const schema = new Schema({
  recordId: { type: Schema.Types.ObjectId, ref: 'CollectorVerificationRecord', required: true, immutable: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, immutable: true },
  studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true, immutable: true },
  enrollmentId: { type: Schema.Types.ObjectId, ref: 'StudentEnrollment', required: true, immutable: true },
  pickupPersonId: { type: Schema.Types.ObjectId, ref: 'PickupPerson', required: true, immutable: true },
  pickupAuthorizationId: { type: Schema.Types.ObjectId, ref: 'PickupAuthorization', required: true, immutable: true },
  pickupSubmissionId: { type: Schema.Types.ObjectId, ref: 'PickupSubmission', required: true, immutable: true },
  submissionCycle: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
  personRevision: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
  identityFingerprint: { type: String, required: true, immutable: true, match: /^[a-f0-9]{64}$/ },
  requesterId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  parentStudentLinkId: { type: Schema.Types.ObjectId, ref: 'ParentStudentLink', required: true, immutable: true },
  recordRevision: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
  revision: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
  action: { type: String, enum: ['decision', 'revoked', 'invalidated'], required: true, immutable: true },
  outcome: { type: String, enum: ['verified', 'not_verified'], default: undefined, immutable: true },
  policyId: { type: Schema.Types.ObjectId, ref: 'CustodyPolicyRevision', required: true, immutable: true },
  policyRevision: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
  grantId: { type: Schema.Types.ObjectId, ref: 'CustodyVerifierGrant', required: true, immutable: true },
  grantRevision: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
  reviewerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  reason: { type: String, required: true, trim: true, minlength: 3, maxlength: 500, immutable: true },
  evidence: { type: [evidenceSchema], required: true, immutable: true },
  operationId: { type: String, required: true, immutable: true, match: /^[A-Za-z0-9._:-]{12,128}$/ },
  fingerprint: { type: String, required: true, immutable: true, select: false, match: /^[a-f0-9]{64}$/ },
  at: { type: Date, required: true, immutable: true },
  validUntil: { type: Date, default: null, immutable: true },
}, { timestamps: false, strict: 'throw', versionKey: false });

const reject = function (): never { throw new Error('Collector identity verification history is append-only'); };
for (const operation of ['updateOne', 'updateMany', 'replaceOne', 'findOneAndUpdate', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'] as const)
  schema.pre(operation, { query: true, document: false }, reject);
schema.pre('insertMany', reject);
schema.pre('bulkWrite', reject);
for (const method of ['updateOne', 'replaceOne', 'deleteOne'] as const) schema.methods[method] = reject;
for (const method of ['update', 'updateOne', 'updateMany', 'replaceOne', 'findOneAndUpdate', 'findOneAndReplace', 'findByIdAndUpdate', 'findOneAndDelete', 'findByIdAndDelete', 'findOneAndRemove', 'findByIdAndRemove', 'deleteOne', 'deleteMany', 'remove', 'insertMany', 'bulkWrite', 'bulkSave'] as const) schema.statics[method] = reject;
schema.statics.aggregate = reject;
schema.pre('save', async function () {
  const tx = this.$session();
  if (!this.isNew) throw new Error('Collector identity verification history is append-only');
  if (!tx?.inTransaction() || !consumeCollectorWriteContext(this, tx)) throw new Error('Identity verification persistence requires the scoped service writer');
  const [record, prior] = await Promise.all([
    CollectorVerificationRecord.findOne({ _id: this.recordId, branchId: this.branchId }).session(tx).lean(),
    CollectorIdentityVerification.findOne({ recordId: this.recordId }).sort({ revision: -1 }).session(tx).lean(),
  ]);
  if (!record || record.state !== 'review_completed' || record.revision !== this.recordRevision ||
    String(record.studentId) !== String(this.studentId) || String(record.enrollmentId) !== String(this.enrollmentId) ||
    String(record.pickupPersonId) !== String(this.pickupPersonId) || String(record.pickupAuthorizationId) !== String(this.pickupAuthorizationId) ||
    String(record.pickupSubmissionId) !== String(this.pickupSubmissionId) || record.submissionCycle !== this.submissionCycle ||
    record.personRevision !== this.personRevision || record.identityFingerprint !== this.identityFingerprint ||
    String(record.requesterId) !== String(this.requesterId) || String(record.parentStudentLinkId) !== String(this.parentStudentLinkId))
    throw new Error('Collector identity verification provenance does not match the current record');
  if (this.revision !== (prior?.revision ?? 0) + 1) throw new Error('Collector identity verification revision is not contiguous');
  if ((this.action === 'decision') !== Boolean(this.outcome)) throw new Error('Collector identity decision outcome does not match action');
});

schema.index({ recordId: 1, revision: 1 }, { unique: true, name: 'collector_identity_verification_revision_unique' });
schema.index({ reviewerId: 1, operationId: 1 }, { unique: true, name: 'collector_identity_verification_operation_unique' });
schema.index({ branchId: 1, pickupPersonId: 1, personRevision: 1, recordId: 1, revision: -1 }, { name: 'collector_identity_verification_binding_scope' });

export const CollectorIdentityVerification = model('CollectorIdentityVerification', schema);
const nativeCollection = CollectorIdentityVerification.collection as unknown as Record<string, unknown>;
for (const method of ['insertOne', 'insertMany', 'updateOne', 'updateMany', 'replaceOne', 'findOneAndUpdate', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete', 'remove', 'bulkWrite'] as const) {
  const original = nativeCollection[method];
  if (typeof original !== 'function') continue;
  Object.defineProperty(nativeCollection, method, { configurable: true, value: function (this: object, ...args: unknown[]) {
    if (!hasCollectorModelWriteContext('CollectorIdentityVerification')) throw new Error('Collector identity verification collection writes require the authorized service writer');
    return Reflect.apply(original, this, args);
  } });
}
export async function ensureCollectorIdentityVerificationIndexes() { await CollectorIdentityVerification.createIndexes(); }
