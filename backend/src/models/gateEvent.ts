import { Schema, model, type Document } from 'mongoose';
import {
  installCustodyPolicyMutationGuards,
  installCustodyPolicyCollectionGuards,
} from './custodyPolicyHistoryIntegrity';
import { consumeGateEventPermit } from '../services/gate-event.service';
const ref = { type: Schema.Types.ObjectId, required: true, immutable: true };
const schema = new Schema(
  {
    branchId: ref,
    studentId: ref,
    enrollmentId: ref,
    gateId: ref,
    assignmentId: ref,
    operatorId: ref,
    type: {
      type: String,
      enum: ['entry_observed', 'entry_retracted'],
      required: true,
      immutable: true,
    },
    recordedAt: { type: Date, required: true, immutable: true },
    correctsEventId: { type: Schema.Types.ObjectId, immutable: true },
    reason: { type: String, maxlength: 500, immutable: true, select: false },
    clientOperationId: {
      type: String,
      required: true,
      maxlength: 100,
      immutable: true,
      select: false,
    },
    fingerprint: {
      type: String,
      required: true,
      immutable: true,
      select: false,
    },
  },
  { strict: 'throw', versionKey: false },
);
schema.index({ operatorId: 1, clientOperationId: 1 }, { unique: true });
schema.index(
  { correctsEventId: 1 },
  { unique: true, partialFilterExpression: { type: 'entry_retracted' } },
);
schema.index({
  branchId: 1,
  studentId: 1,
  enrollmentId: 1,
  recordedAt: -1,
  _id: -1,
});
installCustodyPolicyMutationGuards(schema);
schema.pre('validate', function () {
  if (
    !this.isNew ||
    (this.type === 'entry_retracted'
      ? !this.correctsEventId || !this.reason
      : !!this.correctsEventId || !!this.reason)
  )
    this.invalidate('type', 'Append-only observation or correction required');
});
export const GateEvent = model('GateEvent', schema);
installCustodyPolicyCollectionGuards(GateEvent);
for (const method of ['save', '$save'] as const) {
  const prototype = GateEvent.prototype as unknown as Record<string, unknown>,
    original = prototype[method];
  if (typeof original !== 'function')
    throw new Error('Gate event save unavailable');
  Object.defineProperty(prototype, method, {
    value: function (this: Document, ...args: unknown[]) {
      if (!consumeGateEventPermit(this, this.$session()))
        throw new Error(
          'Gate events require the authorized observation service',
        );
      return Reflect.apply(original, this, args);
    },
  });
}
export async function ensureGateEventIndexes() {
  await GateEvent.createIndexes();
}
