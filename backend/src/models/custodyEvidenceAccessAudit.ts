import {Schema, model} from 'mongoose';

const schema = new Schema({
  requestId: {type: String, required: true, immutable: true, match: /^[a-f0-9-]{36}$/},
  actorId: {type: Schema.Types.ObjectId, required: true, immutable: true},
  branchId: {type: Schema.Types.ObjectId, required: true, immutable: true},
  recordId: {type: Schema.Types.ObjectId, required: true, immutable: true},
  evidenceId: {type: String, required: true, immutable: true, match: /^[a-f0-9]{32}$/},
  kind: {type: String, enum: ['student', 'collector'], required: true, immutable: true},
  outcome: {type: String, enum: ['authorized_attempt', 'response_finished', 'connection_closed', 'denied', 'unavailable'], required: true, immutable: true},
  at: {type: Date, required: true, immutable: true},
  expiresAt: {type: Date, required: true, immutable: true},
}, {strict: 'throw', versionKey: false});

const rejectMutation = (): never => { throw new Error('Evidence access audit entries are append-only'); };
schema.pre('save', function () { if (!this.isNew) rejectMutation(); });
schema.methods.deleteOne = rejectMutation;
schema.methods.updateOne = rejectMutation;
schema.methods.replaceOne = rejectMutation;
for (const method of ['updateOne', 'updateMany', 'replaceOne', 'findOneAndUpdate', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'] as const) {
  (schema.query as unknown as Record<string, typeof rejectMutation>)[method] = rejectMutation;
}
for (const method of ['bulkWrite', 'insertMany'] as const) {
  (schema.statics as unknown as Record<string, typeof rejectMutation>)[method] = rejectMutation;
}
schema.index({requestId: 1, outcome: 1}, {unique: true, name: 'custody_evidence_access_event_unique'});
schema.index({branchId: 1, recordId: 1, at: -1}, {name: 'custody_evidence_access_record_lookup'});
schema.index({expiresAt: 1}, {expireAfterSeconds: 0, name: 'custody_evidence_access_retention'});

export const CustodyEvidenceAccessAudit = model('CustodyEvidenceAccessAudit', schema);
export const ensureCustodyEvidenceAccessAuditIndexes = () => CustodyEvidenceAccessAudit.createIndexes();
