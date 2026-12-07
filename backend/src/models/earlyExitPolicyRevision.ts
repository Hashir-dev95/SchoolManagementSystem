import { Schema, model, type Document } from 'mongoose';
import {
  installCustodyPolicyCollectionGuards,
  installCustodyPolicyHistoryIntegrity,
  installCustodyPolicyMutationGuards,
} from './custodyPolicyHistoryIntegrity';
import { consumeEarlyExitPolicyWritePermit } from '../services/early-exit-policy-management.service';

const event = new Schema({
  revision: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
  actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  action: { type: String, enum: ['draft_created', 'submitted_for_approval', 'approved', 'activated', 'withdrawn'], required: true, immutable: true },
  reason: { type: String, required: true, maxlength: 500, immutable: true },
  at: { type: Date, required: true, immutable: true },
}, { _id: false, strict: 'throw' });

const schema = new Schema({
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, immutable: true },
  policyId: { type: Schema.Types.ObjectId, required: true, immutable: true },
  revision: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
  schemaVersion: { type: Number, required: true, enum: [1], immutable: true },
  scope: { type: String, required: true, enum: ['early_exit_administrative_decisions'], immutable: true },
  status: { type: String, enum: ['draft', 'pending_approval', 'approved', 'active', 'withdrawn'], required: true },
  configuration: { type: Schema.Types.Mixed, required: true },
  configurationDigest: { type: String, required: true, immutable: true, match: /^[a-f\d]{64}$/ },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  approvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  approvedAt: Date,
  activatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  activatedAt: Date,
  schoolApprovalReference: { type: String, maxlength: 200, select: false },
  history: { type: [event], required: true, select: false },
}, { timestamps: true, strict: 'throw', optimisticConcurrency: true });

schema.index({ branchId: 1, revision: 1 }, { unique: true, name: 'early_exit_policy_branch_revision_unique' });
schema.index({ branchId: 1, policyId: 1, revision: 1 }, { unique: true, name: 'early_exit_policy_identity_revision_unique' });
schema.index({ branchId: 1, status: 1, revision: -1 }, { name: 'early_exit_policy_branch_status_revision' });
schema.index({ branchId: 1 }, { unique: true, partialFilterExpression: { status: 'active' }, name: 'early_exit_policy_one_active_per_branch' });
installCustodyPolicyMutationGuards(schema);
installCustodyPolicyHistoryIntegrity(schema, false);

type PolicyDocument = Document & { status: string; configuration: unknown; schoolApprovalReference?: string };
schema.post('init', function (doc) {
  const row = doc as PolicyDocument;
  row.$locals.earlyExitPolicyApprovedSnapshot = row.status === 'approved' || row.status === 'active' || !!row.schoolApprovalReference
    ? JSON.stringify(row.configuration)
    : null;
});
schema.post('save', function (doc) {
  const row = doc as PolicyDocument;
  row.$locals.earlyExitPolicyApprovedSnapshot = row.status === 'approved' || row.status === 'active' || !!row.schoolApprovalReference
    ? JSON.stringify(row.configuration)
    : null;
});
schema.pre('validate', function () {
  const approved = !!this.approvedBy && !!this.approvedAt && !!this.schoolApprovalReference?.trim();
  if ((this.status === 'approved' || this.status === 'active') && !approved)
    this.invalidate('status', 'Approved Early Exit policy requires trusted school authorization binding');
  if (!!this.activatedBy !== !!this.activatedAt || (this.status === 'active' && !this.activatedBy))
    this.invalidate('status', 'Active Early Exit policy requires separately attributed activation');
  if (this.status === 'active' && this.approvedBy && String(this.activatedBy) === String(this.approvedBy))
    this.invalidate('activatedBy', 'Early Exit policy activation requires an independent actor');
  const snapshot = this.$locals.earlyExitPolicyApprovedSnapshot;
  if (snapshot && JSON.stringify(this.configuration) !== snapshot)
    this.invalidate('configuration', 'Approved Early Exit policy content is immutable');
});

export const EarlyExitPolicyRevision = model('EarlyExitPolicyRevision', schema);
installCustodyPolicyCollectionGuards(EarlyExitPolicyRevision);
for (const method of ['save', '$save'] as const) {
  const prototype = EarlyExitPolicyRevision.prototype as unknown as Record<string, unknown>;
  const original = prototype[method];
  if (typeof original !== 'function') throw new Error(`Early Exit policy ${method} unavailable`);
  Object.defineProperty(prototype, method, { configurable: true, value: function (this: Document, ...args: unknown[]) {
    if (!consumeEarlyExitPolicyWritePermit(this, this.$session())) throw new Error('Early Exit policy writes require the authorized lifecycle service');
    return Reflect.apply(original, this, args);
  } });
}

export async function ensureEarlyExitPolicyIndexes() {
  await EarlyExitPolicyRevision.createIndexes();
}
