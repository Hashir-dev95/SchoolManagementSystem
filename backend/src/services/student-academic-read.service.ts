import { AcademicWorkAudience } from '../models/academicWorkAudience';
import { HomeworkSubmission } from '../models/homeworkSubmission';
import { QuizAttempt } from '../models/quizAttempt';
import { Homework } from '../models/homework';
import { Quiz } from '../models/quiz';
import { readAcademicWorkForRecipient } from './academic-work.service';
import {
  listStudentResults,
  getStudentResult,
} from './academic-result.service';
import {
  resolveStudentSelf,
  studentSelfForbidden,
  type StudentReadScope,
} from './student-self-scope.service';
import type { JwtPayload } from './jwt.service';
import { RequestContractError } from '../utils/request-validation';

/** Reuse canonical safe published DTOs, adding strict current membership gating. */
export async function getStudentAssignedReads(
  identity: JwtPayload | undefined,
  type: 'homework' | 'quiz',
) {
  const ctx = await resolveStudentSelf(identity);
  return readStudentAssignedWork(ctx, type);
}
export async function readStudentAssignedWork(
  ctx: StudentReadScope,
  type: 'homework' | 'quiz',
) {
  const work = await readAcademicWorkForRecipient(
    ctx.branchId,
    String(ctx.actor._id),
  );
  const items = [];
  const entitlementIds: string[] = [];
  for (const item of work) {
    if (
      item.type !== type ||
      item.classId !== String(ctx.enrollment.classId) ||
      item.sectionId !== String(ctx.enrollment.sectionId)
    ) {
      continue;
    }
    const workId = item.type === 'homework' ? item.homeworkId : item.quizId;
    const entitlement = await AcademicWorkAudience.exists({
      _id: item.audienceId,
      branchId: ctx.branchId,
      studentId: ctx.student._id,
      recipientUserId: ctx.actor._id,
      state: 'assigned',
      workType: type,
      workId,
      publishedRevision: item.publishedRevision,
    }).read('primary');
    if (!entitlement) {
      continue;
    }
    const filter = {
      _id: workId,
      branchId: ctx.branchId,
      classId: ctx.enrollment.classId,
      sectionId: ctx.enrollment.sectionId,
      academicYear: ctx.schoolClass.academicYear,
      status: 'published' as const,
      publishedRevision: item.publishedRevision,
    };
    const quizDetails = type === 'quiz'
      ? await Quiz.findOne(filter).select('attemptLimit timeLimitMinutes').read('primary').lean()
      : null;
    const row = type === 'homework' ? await Homework.exists(filter).read('primary') : quizDetails;
    if (!row) continue;
    items.push({
      audienceId: String(item.audienceId),
      id: workId,
      type: item.type,
      title: item.title,
      instructions: item.instructions,
      publishedRevision: item.publishedRevision,
      dueAt: item.type === 'homework' ? item.dueAt : null,
      availableFrom: item.type === 'quiz' ? item.availableFrom : null,
      availableUntil: item.type === 'quiz' ? item.availableUntil : null,
      attemptLimit: quizDetails?.attemptLimit ?? null,
      timeLimitMinutes: quizDetails?.timeLimitMinutes ?? null,
    });
    entitlementIds.push(String(item.audienceId));
  }
  type Progress = {status:string;revision:number|null;submittedAt:string|null};
  const progress = new Map<string, Progress>();
  if (type === 'homework') {
    const progressRows = await HomeworkSubmission.find({
      branchId: ctx.branchId, studentId: ctx.student._id, recipientUserId: ctx.actor._id,
      audienceEntitlementId: {$in: entitlementIds},
    }).read('primary').lean();
    for (const row of progressRows) {
      const key = String(row.audienceEntitlementId);
      if (progress.has(key)) continue;
      const submittedAt = row.revisions.at(-1)?.submittedAt;
      progress.set(key, {
        status: row.status,
        revision: row.submissionRevision,
        submittedAt: submittedAt?.toISOString() ?? null,
      });
    }
  } else {
    const progressRows = await QuizAttempt.find({
      branchId: ctx.branchId, studentId: ctx.student._id, recipientUserId: ctx.actor._id,
      audienceEntitlementId: {$in: entitlementIds},
    }).sort({attemptNumber: -1}).read('primary').lean();
    for (const row of progressRows) {
      const key = String(row.audienceEntitlementId);
      if (progress.has(key)) continue;
      progress.set(key, {
        status: row.status,
        revision: row.attemptNumber,
        submittedAt: row.submittedAt?.toISOString() ?? null,
      });
    }
  }
  return {
    items: items.map(({audienceId, ...item}) => ({
      ...item,
      progress: progress.get(audienceId) ?? {
        status: type === 'homework' ? 'not_submitted' : 'not_started', revision: null, submittedAt: null,
      },
    })),
    readOnly: true as const,
  };
}
export async function getStudentAssignedRead(
  identity: JwtPayload | undefined,
  type: 'homework' | 'quiz',
  id: string,
) {
  const data = await getStudentAssignedReads(identity, type);
  const item = data.items.find(value => value.id === id);
  if (!item) {
    throw studentSelfForbidden();
  }
  return item;
}
export async function getStudentPublishedReads(
  identity: JwtPayload | undefined,
) {
  await resolveStudentSelf(identity);
  return listStudentResults(identity);
}
export async function getStudentPublishedRead(
  identity: JwtPayload | undefined,
  id: unknown,
) {
  await resolveStudentSelf(identity);
  try {
    return await getStudentResult(identity, id);
  } catch (error) {
    if (error instanceof RequestContractError && error.status === 404) {
      throw studentSelfForbidden();
    }
    throw error;
  }
}
