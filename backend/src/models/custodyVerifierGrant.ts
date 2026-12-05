import { Schema, model, type Document } from 'mongoose';
import { CustodyPolicyRevision } from './custodyPolicyRevision';
import { installCustodyPolicyCollectionGuards, installCustodyPolicyHistoryIntegrity, installCustodyPolicyMutationGuards } from './custodyPolicyHistoryIntegrity';
import { consumeVerifierGrantWriteContext } from '../services/custody-verifier-grant-management.service';

const history = new Schema({
  revision: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
  actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  action: { type: String, enum: ['created', 'revoked'], required: true, immutable: true },
  reason: { type: String, required: true, maxlength: 500, immutable: true },
  at: { type: Date, required: true, immutable: true },
}, { _id: false, strict: 'throw' });

const schema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, immutable: true },
  scope: { type: String, enum: ['student_custody', 'collector_identity'], required: true, immutable: true },
  revision: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  status: { type: String, enum: ['active', 'revoked'], required: true },
  validFrom: { type: Date, required: true, immutable: true },
  validUntil: { type: Date, required: true, immutable: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  revokedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  revokedAt: Date,
  history: { type: [history], required: true, select: false },
}, { timestamps: true, strict: 'throw', optimisticConcurrency: true });
schema.index({ userId: 1, branchId: 1, scope: 1, status: 1 }, { name: 'custody_verifier_scope_lookup' });
schema.index({ userId: 1, branchId: 1, scope: 1, revision: 1 }, { unique: true, name: 'custody_verifier_revision_unique' });
installCustodyPolicyMutationGuards(schema);
installCustodyPolicyHistoryIntegrity(schema, true);
schema.pre('validate', function () {
  if (!(this.validFrom instanceof Date) || !(this.validUntil instanceof Date) || this.validFrom >= this.validUntil)
    this.invalidate('validUntil', 'Grant validity interval is invalid');
  if ((this.status === 'revoked') !== Boolean(this.revokedAt && this.revokedBy))
    this.invalidate('status', 'Revocation metadata must match grant status');
  if (!Array.isArray(this.history) || !this.history.length)
    this.invalidate('history', 'Grant history must be bounded and nonempty');
});
export const CustodyVerifierGrant = model('CustodyVerifierGrant', schema);
installCustodyPolicyCollectionGuards(CustodyVerifierGrant);
for (const method of ['save', '$save'] as const) {
  const prototype = CustodyVerifierGrant.prototype as unknown as Record<string, unknown>;
  const original = prototype[method];
  if (typeof original !== 'function') throw new Error(`Verifier grant ${method} is unavailable`);
  Object.defineProperty(prototype, method, {
    configurable: true,
    value: function (this: Document, ...args: unknown[]) {
      if (!consumeVerifierGrantWriteContext(this, this.$session())) {
        throw new Error('Verifier grant writes require an exact authorized service permit');
      }
      return Reflect.apply(original, this, args);
    },
  });
}

const guardedConnections = new WeakSet<object>();
function guardPolicyConnectionBulkWrites(Model: typeof CustodyVerifierGrant) {
  const connection = Model.db as unknown as Record<string, unknown>;
  if (guardedConnections.has(connection)) return;
  const originalBulkWrite = connection.bulkWrite;
  if (typeof originalBulkWrite !== 'function') throw new Error('Mongoose connection bulkWrite method is unavailable');
  Object.defineProperty(connection, 'bulkWrite', {
    configurable: true,
    value: function (this: object, operations: unknown[], ...args: unknown[]) {
      const protectedNames = new Set(['CustodyPolicyRevision', 'CustodyVerifierGrant']);
      const targetsProtectedModel = (operation: unknown) => {
        if (typeof operation !== 'object' || operation === null || !('model' in operation)) return false;
        const target = operation.model;
        const targetName = typeof target === 'string'
          ? target
          : ((typeof target === 'object' || typeof target === 'function') && target !== null && 'modelName' in target
            ? target.modelName
            : undefined);
        return typeof targetName === 'string' && protectedNames.has(targetName);
      };
      if (operations.some(targetsProtectedModel)) {
        throw new Error('Custody policy connection bulk writes require a typed authorized service');
      }
      return Reflect.apply(originalBulkWrite, this, [operations, ...args]);
    },
  });
  guardedConnections.add(connection);
}
guardPolicyConnectionBulkWrites(CustodyVerifierGrant);

export async function ensureCustodyVerifierIndexes() {
  await Promise.all([CustodyPolicyRevision.createIndexes(), CustodyVerifierGrant.createIndexes()]);
}
