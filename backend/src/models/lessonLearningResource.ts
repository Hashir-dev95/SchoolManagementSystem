import {Schema, model} from 'mongoose';

const ref = (name: string) => ({type: Schema.Types.ObjectId, ref: name, required: true, immutable: true});
const schema = new Schema({
  branchId: ref('Branch'), lessonPlanId: ref('LessonPlan'), lessonPlanRevision: {type: Number, required: true, immutable: true},
  subjectId: ref('Subject'), classId: ref('SchoolClass'), sectionId: ref('Section'), publisherId: ref('User'),
  title: {type: String, required: true, immutable: true, maxlength: 200},
  licenseRef: {type: String, required: true, immutable: true, maxlength: 120},
  usage: {type: String, enum: ['view_only','download_allowed'], required: true, immutable: true},
  status: {type: String, enum: ['draft','published','withdrawn'], required: true, default: 'draft'},
  revision: {type: Number, required: true, default: 1}, publishedRevision: Number,
  evidenceId: String, evidenceRevision: Number, evidenceDigest: {type: String, select: false}, contentType: String, byteLength: Number,
  operations: {type: [new Schema({id: String, fingerprint: String, action: String, revision: Number, actorId: Schema.Types.ObjectId, at: Date}, {_id: false})], default: []},
  createOperationId: {type: String, required: true, immutable: true}, createFingerprint: {type: String, required: true, immutable: true},
}, {timestamps: true, strict: 'throw', optimisticConcurrency: true});
schema.index({publisherId: 1, createOperationId: 1}, {unique: true});
schema.index({branchId: 1, lessonPlanId: 1, _id: -1});
schema.index({branchId: 1, status: 1, subjectId: 1, _id: -1});
schema.pre('save', async function () {
  if (this.operations.length > 256 || this.status === 'published' && this.operations.length >= 256)
    throw new Error('Resource lifecycle history limit exceeded');
  if (!this.isNew) {
    const previous = await LessonLearningResource.collection.findOne({_id: this._id}, {session: this.$session() ?? undefined});
    if (previous?.status !== 'draft' && ['evidenceId','evidenceRevision','evidenceDigest','contentType','byteLength','publishedRevision'].some(key => this.isModified(key)))
      throw new Error('Published resource content is immutable');
    if (previous?.status === 'withdrawn' && this.status !== 'withdrawn' || previous?.status === 'published' && !['published','withdrawn'].includes(this.status))
      throw new Error('Resource lifecycle cannot move backwards');
  }
});
schema.pre(['updateOne','updateMany','findOneAndUpdate','replaceOne','findOneAndReplace','deleteOne','deleteMany','findOneAndDelete'],function(){throw new Error('Resource lifecycle requires a revisioned document save');});
export const LessonLearningResource = model('LessonLearningResource', schema);
