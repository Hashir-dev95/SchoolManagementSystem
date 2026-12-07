import { Schema, model, type Document } from 'mongoose';
import {
  installCustodyPolicyMutationGuards,
  installCustodyPolicyCollectionGuards,
} from './custodyPolicyHistoryIntegrity';
import { consumeLeaveMedicalPermit } from '../services/parent-leave-medical.service';
export const medicalReferenceSchema = new Schema(
  {
    evidenceId: { type: String, required: true, match: /^[a-f0-9]{32}$/ },
    revision: { type: Number, required: true, min: 1 },
    digest: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    contentType: { type: String, required: true },
    byteLength: { type: Number, required: true, min: 1, max: 10000000 },
  },
  { _id: false, strict: 'throw' },
);
const schema = new Schema(
  {
    applicationId: {
      type: Schema.Types.ObjectId,
      required: true,
      immutable: true,
    },
    revision: { type: Number, required: true, min: 1 },
    references: { type: [medicalReferenceSchema], required: true },
    receipts: {
      type: [
        new Schema(
          {
            operationId: { type: String, required: true },
            fingerprint: { type: String, required: true },
            revision: { type: Number, required: true },
          },
          { _id: false },
        ),
      ],
      required: true,
    },
  },
  { strict: 'throw', optimisticConcurrency: true },
);
schema.index({ applicationId: 1 }, { unique: true });
installCustodyPolicyMutationGuards(schema);
export const ParentLeaveMedicalEvidence = model(
  'ParentLeaveMedicalEvidence',
  schema,
);
installCustodyPolicyCollectionGuards(ParentLeaveMedicalEvidence);
for (const method of ['save', '$save'] as const) {
  const proto = ParentLeaveMedicalEvidence.prototype as unknown as Record<
      string,
      unknown
    >,
    original = proto[method];
  if (typeof original !== 'function')
    throw new Error('Medical save unavailable');
  Object.defineProperty(proto, method, {
    value: function (this: Document, ...args: unknown[]) {
      if (!consumeLeaveMedicalPermit(this, this.$session()))
        throw new Error(
          'Medical associations require the authorized leave service',
        );
      return Reflect.apply(original, this, args);
    },
  });
}
export async function ensureParentLeaveMedicalIndexes() {
  await ParentLeaveMedicalEvidence.createIndexes();
}
