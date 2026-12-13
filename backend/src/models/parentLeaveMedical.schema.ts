import {Schema} from 'mongoose';

/** Shared immutable metadata contract for leave-medical evidence references. */
export const medicalReferenceSchema = new Schema(
  {
    evidenceId: {type: String, required: true, match: /^[a-f0-9]{32}$/},
    revision: {type: Number, required: true, min: 1},
    digest: {type: String, required: true, match: /^[a-f0-9]{64}$/},
    contentType: {type: String, required: true},
    byteLength: {type: Number, required: true, min: 1, max: 10000000},
  },
  {_id: false, strict: 'throw'},
);
