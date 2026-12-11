import {Schema, model} from 'mongoose';

const schema = new Schema({
  branchId: {type: Schema.Types.ObjectId, ref: 'Branch', required: true, immutable: true},
  studentId: {type: Schema.Types.ObjectId, ref: 'Student', required: true, immutable: true},
  userId: {type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true},
  catchUpId: {type: Schema.Types.ObjectId, ref: 'CatchUpItem', immutable: true},
  homeworkId: {type: Schema.Types.ObjectId, ref: 'Homework', immutable: true},
  lessonResourceId: {type: Schema.Types.ObjectId, ref: 'LessonLearningResource', immutable: true},
  studyMaterialId: {type: Schema.Types.ObjectId, ref: 'LessonStudyMaterial', immutable: true},
  publishedRevision: {type: Number, immutable: true, min: 1},
  resourceId: {type: String, required: true, immutable: true, maxlength: 80},
}, {timestamps: true});

schema.pre('validate', function () {
  if ([this.catchUpId,this.homeworkId,this.lessonResourceId,this.studyMaterialId].filter(Boolean).length !== 1 || ((this.homeworkId||this.lessonResourceId||this.studyMaterialId) && !Number.isSafeInteger(this.publishedRevision)))
    throw new Error('Exactly one canonical bookmark source is required');
});
schema.index({userId: 1, catchUpId: 1, resourceId: 1}, {unique: true, name: 'unique_student_learning_bookmark', partialFilterExpression: {catchUpId: {$type: 'objectId'}}});
schema.index({userId: 1, homeworkId: 1, publishedRevision: 1, resourceId: 1}, {unique: true, name: 'unique_student_published_bookmark', partialFilterExpression: {homeworkId: {$type: 'objectId'}}});
schema.index({userId: 1, lessonResourceId: 1, publishedRevision: 1, resourceId: 1}, {unique: true, name: 'unique_student_lesson_file_bookmark', partialFilterExpression: {lessonResourceId: {$type: 'objectId'}}});
schema.index({userId:1,studyMaterialId:1,publishedRevision:1,resourceId:1},{unique:true,name:'unique_student_study_material_bookmark',partialFilterExpression:{studyMaterialId:{$type:'objectId'}}});
schema.index({branchId: 1, studentId: 1, userId: 1, createdAt: -1});

export const StudentLearningBookmark = model('StudentLearningBookmark', schema);
export const ensureStudentLearningBookmarkIndexes = () => StudentLearningBookmark.createIndexes();
