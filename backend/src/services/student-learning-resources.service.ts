import mongoose from 'mongoose';
import Student from '../models/student';
import Subject from '../models/subject';
import {AcademicWorkAudience} from '../models/academicWorkAudience';
import {Homework} from '../models/homework';
import {LessonPlan} from '../models/lessonPlan';
import {StudentLearningBookmark} from '../models/studentLearningBookmark';
import {currentAcademicActor, requireActiveAcademicBranch} from './teacher-scope.service';
import {resolveStudentReadScope} from './student-self-scope.service';
import type {JwtPayload} from './jwt.service';
import {objectIdField, textField, RequestContractError} from '../utils/request-validation';

const unavailable = () => new RequestContractError(404, 'Learning material is unavailable');
const actorScope = async (identity: JwtPayload | undefined) => {
  const actor = await currentAcademicActor(identity);
  if (actor.role !== 'student') throw unavailable();
  const branchId = await requireActiveAcademicBranch(String(actor.branchId));
  const student = await Student.findOne({isActive: true}).where('userId').equals(actor._id).where('branchId').equals(branchId).read('primary').lean();
  if (!student) throw unavailable();
  return {actor, branchId, student};
};
const material = async (work: InstanceType<typeof Homework>) => {
  const items = [{resourceId: 'instructions', type: 'text' as const, label: work.title, value: work.instructions}];
  // Read only the approved immutable snapshot linked by the published assignment.
  const lesson = await LessonPlan.findOne({_id: work.lessonPlanId, branchId: work.branchId,
    classId: work.classId, sectionId: work.sectionId, subjectId: work.subjectId,
    submissions: {$elemMatch: {revision: work.lessonPlanRevision}}}).read('primary').lean();
  const snapshot = lesson?.submissions.find(row => row.revision === work.lessonPlanRevision);
  const content: unknown = snapshot?.content;
  if (content && typeof content === 'object' && 'resources' in content && typeof content.resources === 'string' && content.resources.trim())
    items.push({resourceId: 'lesson_resources', type: 'text', label: `${work.title} — lesson materials`, value: content.resources});
  return items;
};
export async function listPublishedLearningResources(identity: JwtPayload | undefined, raw: Record<string, unknown>) {
  if (Object.keys(raw).some(key => !['limit', 'cursor', 'q', 'subjectId', 'bookmarked'].includes(key))) throw new RequestContractError(400, 'Unsupported filter');
  const limit = raw.limit === undefined ? 25 : Number(raw.limit);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw new RequestContractError(400, 'Invalid page size');
  const q = raw.q === undefined ? '' : textField(raw.q, 'search', 80).toLowerCase();
  if (raw.bookmarked !== undefined && raw.bookmarked !== 'true' && raw.bookmarked !== 'false') throw new RequestContractError(400, 'Invalid bookmark filter');
  const cursor = raw.cursor === undefined ? undefined : objectIdField(raw.cursor, 'cursor');
  const subjectId = raw.subjectId === undefined ? undefined : objectIdField(raw.subjectId, 'subject');
  const ctx = await actorScope(identity);
  const rows = await AcademicWorkAudience.find({branchId: ctx.branchId, studentId: ctx.student._id,
    recipientUserId: ctx.actor._id, workType: 'homework', state: 'assigned', ...(cursor ? {_id: {$lt: cursor}} : {})})
    .sort({_id: -1}).limit(limit + 1).read('primary').lean();
  const page = rows.slice(0, limit);
  const items = [];
  for (const row of page) {
    const work = await Homework.findOne({_id: row.workId, branchId: ctx.branchId, status: 'published',
      publishedRevision: row.publishedRevision, ...(subjectId ? {subjectId} : {})}).read('primary');
    if (!work) continue;
    const subject = await Subject.findOne({_id: work.subjectId, branchId: ctx.branchId}).select('name').lean();
    const saved = await StudentLearningBookmark.find({userId: ctx.actor._id, studentId: ctx.student._id,
      branchId: ctx.branchId, homeworkId: work._id, publishedRevision: work.publishedRevision}).lean();
    for (const resource of await material(work)) {
      const bookmarked = saved.some(value => value.resourceId === resource.resourceId);
      if ((q && !`${resource.label} ${resource.value}`.toLowerCase().includes(q)) || (raw.bookmarked === 'true' && !bookmarked)) continue;
      items.push({...resource, homeworkId: String(work._id), publishedRevision: work.publishedRevision!, subjectId: String(work.subjectId), subjectName: subject?.name ?? 'Subject', bookmarked});
    }
  }
  return {items, nextCursor: rows.length > limit && page.length ? String(page.at(-1)!._id) : null};
}
export async function bookmarkPublishedMaterial(identity: JwtPayload | undefined, id: unknown, resource: unknown, revisionValue: unknown, saved: boolean) {
  const homeworkId = objectIdField(id, 'homework'), resourceId = textField(resource, 'resource', 40, 1);
  const publishedRevision = Number(revisionValue);
  if (!Number.isSafeInteger(publishedRevision) || publishedRevision < 1) throw unavailable();
  const tx = await mongoose.startSession();
  try {
    return await tx.withTransaction(async () => {
      const actor = await currentAcademicActor(identity, tx);
      if (actor.role !== 'student') throw unavailable();
      const ctx = await resolveStudentReadScope(String(actor._id), String(actor.branchId), tx);
      const entitlement = await AcademicWorkAudience.findOne({branchId: ctx.branchId, studentId: ctx.student._id,
        recipientUserId: actor._id, workType: 'homework', workId: homeworkId, state: 'assigned', publishedRevision}).session(tx);
      const work = await Homework.findOne({_id: homeworkId, branchId: ctx.branchId, status: 'published', publishedRevision}).session(tx);
      if (!entitlement || !work || !(await material(work)).some(value => value.resourceId === resourceId)) throw unavailable();
      await AcademicWorkAudience.updateOne({_id: entitlement._id, state: 'assigned'}, {$inc: {__v: 1}}, {session: tx});
      const key = {branchId: ctx.branchId, studentId: ctx.student._id, userId: actor._id, homeworkId, publishedRevision, resourceId};
      if (saved) await StudentLearningBookmark.updateOne(key, {$setOnInsert: key}, {upsert: true, session: tx});
      else await StudentLearningBookmark.deleteOne(key).session(tx);
      return {homeworkId, resourceId, publishedRevision, bookmarked: saved};
    });
  } finally {await tx.endSession();}
}
