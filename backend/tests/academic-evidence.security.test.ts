import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {after, before, beforeEach, test, mock} from 'node:test';
import type {Server} from 'node:http';
import mongoose from 'mongoose';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import app from '../src/app';
import User, {type UserRole} from '../src/models/user';
import Branch from '../src/models/branch';
import Session from '../src/models/session';
import SchoolClass from '../src/models/schoolClass';
import Section from '../src/models/section';
import {AcademicPeriod} from '../src/models/academicPeriod';
import {StudentEnrollment} from '../src/models/studentEnrollment';
import Subject from '../src/models/subject';
import Student from '../src/models/student';
import TeacherAssignment from '../src/models/teacherAssignment';
import {Syllabus} from '../src/models/syllabus';
import {LessonPlan} from '../src/models/lessonPlan';
import {Homework} from '../src/models/homework';
import {Quiz} from '../src/models/quiz';
import {AcademicWorkAudience} from '../src/models/academicWorkAudience';
import {HomeworkSubmission} from '../src/models/homeworkSubmission';
import {QuizAttempt} from '../src/models/quizAttempt';
import {AcademicRubric} from '../src/models/academicRubric';
import {TeacherReview} from '../src/models/teacherReview';
import {SubstituteAssignment, TimetablePeriod, TimetableVersion} from '../src/models/timetable';
import {generateAccessToken} from '../src/services/jwt.service';
import {registerSession} from '../src/services/session.service';
import {addScheduleDays, schoolToday} from '../src/services/school-date.service';
import {ensureAcademicEvidenceIndexes} from '../src/services/academic-evidence.service';
import {uploadHomeworkAttachment, inspectHomeworkAttachment} from '../src/services/academic-evidence.service';
import {verifyAccessToken} from '../src/services/jwt.service';
import {createProtectedEvidenceService} from '../src/services/protected-evidence.service';
import {createPrivateFilesystemEvidenceStorage} from '../src/services/protected-evidence-storage';
import {ProtectedEvidence} from '../src/models/protectedEvidence';
import {StudentLearningBookmark} from '../src/models/studentLearningBookmark';
import {LessonLearningResource} from '../src/models/lessonLearningResource';
import {uploadLessonResource,readLessonResource,listStudentLessonResources} from '../src/services/lesson-learning-resource.service';
import {seedCurriculumFixtures} from './helpers/curriculum-fixtures';
import {ClassSubject} from '../src/models/classSubject';
import {mkdtemp, rm} from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';

let db: MongoMemoryReplSet, server: Server, base: string;
let branch: any, foreign: any, teacher: any, other: any, foreignTeacher: any, learner: any, outsider: any;
let schoolClass: any, section: any, subject: any, assignment: any, student: any, academicPeriod: any;
let syllabus: any, plan: any, homework: any, quiz: any, homeworkAudience: any;
const oldSecret = process.env.JWT_SECRET, oldZone = process.env.SCHOOL_TIMEZONE;
const oldResourcePolicy=process.env.ACADEMIC_RESOURCE_PUBLISHING,oldResourceRetention=process.env.LESSON_RESOURCE_RETENTION_POLICY_REF;
const oid = () => new mongoose.Types.ObjectId();
const syntheticPdf = Buffer.from('%PDF-1.7\nowned academic fixture\n%%EOF');
async function withAttachmentRuntime(run: (fixture: {
  runtime: ReturnType<typeof createProtectedEvidenceService>;
  upload: () => ReturnType<typeof uploadHomeworkAttachment>;
  onScan: (action: () => Promise<void>) => void;
  onRead: (action: () => Promise<void>) => void;
}) => Promise<void>) {
  const root = await mkdtemp(nodePath.join(os.tmpdir(), 'homework-domain-fixture-'));
  const previousEnv = process.env.NODE_ENV, previousRef = process.env.HOMEWORK_EVIDENCE_RETENTION_POLICY_REF;
  process.env.NODE_ENV = 'test'; process.env.HOMEWORK_EVIDENCE_RETENTION_POLICY_REF = 'isolated-test-only';
  let scanAction = async () => {}, readAction = async () => {};
  try {
    await ProtectedEvidence.createIndexes();
    const storage = await createPrivateFilesystemEvidenceStorage(root);
    const runtime = createProtectedEvidenceService({storage: {...storage, read: async (key, limit) => {
      const content = await storage.read(key, limit); await readAction(); return content;
    }}, maxBytes: 10_000_000, scanner: {scan: async value => {
      await scanAction(); return {result: 'clean', scannerId: 'synthetic-test', sha256: value.sha256};
    }}});
    await run({runtime, upload: () => uploadHomeworkAttachment(verifyAccessToken(learner.token), learner.token,
      String(homework._id), 'application/pdf', 'domain_upload_operation_01', syntheticPdf, runtime),
      onScan: action => {scanAction = action;}, onRead: action => {readAction = action;}});
  } finally {
    if (previousEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousEnv;
    if (previousRef === undefined) delete process.env.HOMEWORK_EVIDENCE_RETENTION_POLICY_REF; else process.env.HOMEWORK_EVIDENCE_RETENTION_POLICY_REF = previousRef;
    await rm(root, {recursive: true, force: true});
  }
}
const actor = async (role: UserRole, branchId = branch, name = 'Person') => {
  const user = await User.create({fullName: name, email: `${oid()}@test.invalid`, password: 'private', role, branchId});
  const token = generateAccessToken(String(user._id), role); await registerSession(String(user._id), token, role);
  return {id: user._id, token};
};
const http = async (path: string, person: any, body?: unknown, method = body === undefined ? 'GET' : 'POST') => {
  const response = await fetch(base + path, {method, headers: {Authorization: `Bearer ${person.token}`, 'Content-Type': 'application/json'},
    ...(body === undefined ? {} : {body: JSON.stringify(body)})});
  return {status: response.status, json: await response.json() as any};
};
const hwSubmit = (extra = {}, person = learner) => http(`/student/evidence/homework/${homework._id}/submit`, person,
  {content: 'My immutable homework evidence', clientOperationId: 'homework_submit_operation_001', ...extra});
const start = (extra = {}, person = learner) => http(`/student/evidence/quiz/${quiz._id}/attempts/start`, person,
  {clientOperationId: 'quiz_start_operation_001', ...extra});
const answers = () => [
  {questionId: 'mcq', optionIds: ['a']}, {questionId: 'tf', booleanAnswer: false}, {questionId: 'short', textAnswer: 'My own response'},
];
const submitAttempt = (attempt: any, extra = {}, person = learner) =>
  http(`/student/evidence/quiz/${quiz._id}/attempts/${(attempt.json?.data ?? attempt).attemptId}/submit`, person,
    {answers: answers(), revision: (attempt.json?.data ?? attempt).revision, clientOperationId: 'quiz_submit_operation_001', ...extra});
const saveAttemptAnswers = (attempt: any, draftAnswers: unknown[], extra = {}, person = learner) => {
  const data = attempt.json?.data ?? attempt;
  return http(`/student/evidence/quiz/${quiz._id}/attempts/${data.attemptId}/answers`, person,
    {answers: draftAnswers, revision: data.revision, clientOperationId: 'quiz_save_operation_001', ...extra});
};
const review = (target: string, evidenceId: string, body: any, person = teacher) =>
  http(`/teacher/reviews/${target}/${evidenceId}`, person, body);

before(async () => {
  process.env.JWT_SECRET = 'academic-evidence-security-secret'; process.env.SCHOOL_TIMEZONE = 'Asia/Karachi';
  db = await MongoMemoryReplSet.create({replSet: {count: 1}});
  await mongoose.connect(db.getUri(), {dbName: 'academic_evidence_security', autoIndex: false});
  await ensureAcademicEvidenceIndexes(); server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as {port: number}).port}/api`;
});
beforeEach(async () => {
  for (const model of [LessonLearningResource,ClassSubject, StudentLearningBookmark, ProtectedEvidence, TeacherReview, AcademicRubric, QuizAttempt, HomeworkSubmission, AcademicWorkAudience, Homework, Quiz, StudentEnrollment, AcademicPeriod,
    SubstituteAssignment, TimetablePeriod, TimetableVersion, LessonPlan, Syllabus, TeacherAssignment, Student, Subject, Section, SchoolClass, Session, User, Branch])
    await model.collection.deleteMany({});
  branch = (await Branch.create({name: 'Branch A', code: 'AA', address: 'private', city: 'Lahore'}))._id;
  foreign = (await Branch.create({name: 'Branch B', code: 'BB', address: 'private', city: 'Lahore'}))._id;
  teacher = await actor('teacher', branch, 'Ayesha Teacher'); other = await actor('teacher', branch, 'Other Teacher');
  foreignTeacher = await actor('teacher', foreign, 'Foreign Teacher');
  learner = await actor('student', branch, 'Learner One'); outsider = await actor('student', branch, 'Learner Two');
  academicPeriod = await AcademicPeriod.create({branchId: branch, name: 'Current term', code: `T-${oid().toString().slice(-8)}`, startDate: '2026-01-01', endDate: '2027-12-31', status: 'active', createdBy: teacher.id, updatedBy: teacher.id});
  schoolClass = await SchoolClass.create({branchId: branch, academicPeriodId: academicPeriod._id, name: 'Grade 8', code: '8', academicYear: '2026–27'});
  section = await Section.create({branchId: branch, classId: schoolClass._id, name: 'A', code: 'A'});
  subject = await Subject.create({branchId: branch, name: 'Mathematics'});
  assignment = await TeacherAssignment.create({teacherId: teacher.id, branchId: branch, classId: schoolClass._id,
    sectionId: section._id, subjectId: subject._id, validFrom: new Date(Date.now() - 86400000),
    validUntil: new Date(Date.now() + 86400000 * 30), createdBy: teacher.id, updatedBy: teacher.id});
  student = await Student.create({userId: learner.id, branchId: branch, classId: schoolClass._id, sectionId: section._id, admissionNumber: 'A-1'});
  const otherStudent = await Student.create({userId: outsider.id, branchId: branch, classId: schoolClass._id, sectionId: section._id, admissionNumber: 'A-2'});
  for (const enrolledStudent of [student, otherStudent]) await StudentEnrollment.create({studentId: enrolledStudent._id, branchId: branch,
    academicPeriodId: academicPeriod._id, classId: schoolClass._id, sectionId: section._id, status: 'active',
    effectiveFrom: new Date(Date.now() - 86400000), reason: 'Synthetic test enrollment', createdBy: teacher.id, updatedBy: teacher.id});
  const topicId = oid(), unitId = oid();
  syllabus = await Syllabus.create({branchId: branch, classId: schoolClass._id, subjectId: subject._id, academicYear: '2026–27',
    title: 'Mathematics', version: 1, revision: 1, status: 'published', units: [{_id: unitId, title: 'Numbers', order: 1,
      topics: [{_id: topicId, title: 'Integers', order: 1, outcomes: []}]}], createdBy: teacher.id, updatedBy: teacher.id,
    publishedBy: teacher.id, publishedAt: new Date()});
  plan = await LessonPlan.create({branchId: branch, teacherId: teacher.id, assignmentId: assignment._id, classId: schoolClass._id,
    sectionId: section._id, subjectId: subject._id, academicYear: '2026–27', syllabusId: syllabus._id, unitId, topicIds: [topicId],
    teachingDate: schoolToday(), objectives: 'Learn', teachingActivities: 'Practice', state: 'approved', revision: 1,
    approvedRevision: 1, submissions: [{revision: 1, content: {topicIds: [topicId]}, submittedAt: new Date(), submittedBy: teacher.id}],
    createOperationId: 'lesson_create_operation_001', createFingerprint: 'fingerprint', createdBy: teacher.id, updatedBy: teacher.id});
  const common = {branchId: branch, teacherId: teacher.id, assignmentId: assignment._id, classId: schoolClass._id,
    sectionId: section._id, subjectId: subject._id, academicYear: '2026–27', syllabusId: syllabus._id, syllabusVersion: 1,
    lessonPlanId: plan._id, lessonPlanRevision: 1, topicIds: [topicId], status: 'published' as const, revision: 1, publishedRevision: 1,
    publishedAt: new Date(), recipientCount: 1, createFingerprint: 'fingerprint', publishOperationId: 'publish_operation_001',
    publishFingerprint: 'publish_fingerprint'};
  homework = await Homework.create({...common, title: 'Practice', instructions: 'Complete it', dueAt: addScheduleDays(schoolToday(), 2),
    latePolicy: 'closed_after_due_date', createOperationId: 'homework_create_operation_001'});
  quiz = await Quiz.create({...common, title: 'Quiz', instructions: 'Answer it', availableFrom: schoolToday(),
    availableUntil: addScheduleDays(schoolToday(), 2), attemptLimit: 1, timeLimitMinutes: 20, shuffleQuestions: false,
    createOperationId: 'quiz_create_operation_001', questions: [
      {questionId: 'mcq', type: 'multiple_choice', text: 'Negative?', options: [{optionId: 'a', text: '-2'}, {optionId: 'b', text: '2'}], correctOptionIds: ['a']},
      {questionId: 'tf', type: 'true_false', text: 'Zero positive?', correctBoolean: false},
      {questionId: 'short', type: 'short_answer', text: 'Explain', expectedAnswer: 'Teacher only'},
    ]});
  homeworkAudience = await AcademicWorkAudience.create({branchId: branch, workType: 'homework', workId: homework._id,
    publishedRevision: 1, studentId: student._id, recipientUserId: learner.id, admissionNumber: 'A-1', studentName: 'Learner One', entitledAt: new Date()});
  await AcademicWorkAudience.create({branchId: branch, workType: 'quiz', workId: quiz._id,
    publishedRevision: 1, studentId: student._id, recipientUserId: learner.id, admissionNumber: 'A-1', studentName: 'Learner One', entitledAt: new Date()});
});

test('published materials use exact audience and immutable lesson snapshot; bookmarks never grant revoked access', async () => {
  await StudentLearningBookmark.createIndexes();
  await LessonPlan.updateOne({_id: plan._id}, {$set: {'submissions.0.content.resources': 'Synthetic authorized chapter reference', notes: 'PRIVATE TEACHER NOTES'}});
  let page = await http('/student/catch-ups/published-resources?limit=1', learner);
  assert.equal(page.status, 200); assert.equal(page.json.data.items.length, 2);
  assert.equal(JSON.stringify(page.json).includes('PRIVATE TEACHER NOTES'), false);
  assert.equal((await http('/student/catch-ups/published-resources', outsider)).json.data.items.length, 0);
  const bookmark = `/student/catch-ups/published-resources/${homework._id}/1/lesson_resources/bookmark`;
  assert.equal((await http(bookmark, outsider, {}, 'POST')).status, 404);
  assert.equal((await http(bookmark, learner, {}, 'POST')).status, 200);
  assert.equal((await http(bookmark, learner, {}, 'POST')).status, 200);
  assert.equal(await StudentLearningBookmark.countDocuments(), 1);
  page = await http('/student/catch-ups/published-resources?bookmarked=true&q=chapter', learner);
  assert.equal(page.json.data.items.length, 1);
  await AcademicWorkAudience.updateOne({_id: homeworkAudience._id}, {$set: {state: 'cancelled'}});
  assert.equal((await http('/student/catch-ups/published-resources', learner)).json.data.items.length, 0);
  assert.equal((await http(bookmark, learner, {}, 'POST')).status, 404);
});

test('homework attachments deny unavailable storage and malformed associations without changing text submission compatibility', async () => {
  const response = await fetch(`${base}/student/evidence/homework/${homework._id}/attachments`, {method:'POST',
    headers:{Authorization:`Bearer ${learner.token}`,'Content-Type':'application/pdf','Idempotency-Key':'synthetic_upload_operation'},body:Buffer.from('%PDF-1.7\nfixture\n%%EOF')});
  assert.equal(response.status, 503);
  assert.equal((await hwSubmit({attachmentIds:['invalid']})).status, 400);
  assert.equal((await hwSubmit({attachmentIds:['a'.repeat(32)],expectedSubmissionRevision:0})).status,409);
  assert.equal(await HomeworkSubmission.countDocuments(),0);
  assert.equal((await hwSubmit()).status,200);
});

test('synthetic scanned homework file binds to immutable submission and only current assigned Teacher can inspect', async () => {
  const oldEnv=process.env.NODE_ENV, oldRef=process.env.HOMEWORK_EVIDENCE_RETENTION_POLICY_REF;
  const root=await mkdtemp(nodePath.join(os.tmpdir(),'homework-evidence-test-'));
  process.env.NODE_ENV='test';process.env.HOMEWORK_EVIDENCE_RETENTION_POLICY_REF='synthetic-retention';
  try {
    await ProtectedEvidence.createIndexes();
    const runtime=createProtectedEvidenceService({storage:await createPrivateFilesystemEvidenceStorage(root),maxBytes:10_000_000,
      scanner:{scan:async input=>({result:'clean',scannerId:'synthetic-only',sha256:input.sha256})}});
    const bytes=Buffer.from('%PDF-1.7\nsynthetic homework\n%%EOF');
    const uploaded=await uploadHomeworkAttachment(verifyAccessToken(learner.token),learner.token,String(homework._id),'application/pdf','synthetic_file_operation_01',bytes,runtime);
    assert.equal(uploaded.status,'available');
    const repeated=await uploadHomeworkAttachment(verifyAccessToken(learner.token),learner.token,String(homework._id),'application/pdf','synthetic_file_operation_01',bytes,runtime);
    assert.equal(repeated.evidenceId,uploaded.evidenceId);assert.equal(await ProtectedEvidence.countDocuments(),1);
    const submitted=await hwSubmit({attachmentIds:[uploaded.evidenceId],expectedSubmissionRevision:0});assert.equal(submitted.status,200,JSON.stringify(submitted.json));
    assert.equal(submitted.json.data.latest.attachments[0].evidenceId,uploaded.evidenceId);
    assert.equal(JSON.stringify(submitted.json).includes('digest'),false);
    const result=await inspectHomeworkAttachment({userId:String(teacher.id),role:'teacher'},teacher.token,submitted.json.data.submissionId,uploaded.evidenceId,runtime);
    assert.deepEqual(result.content,bytes);
    assert.deepEqual((await inspectHomeworkAttachment(verifyAccessToken(learner.token),learner.token,submitted.json.data.submissionId,uploaded.evidenceId,runtime)).content,bytes);
    await assert.rejects(inspectHomeworkAttachment(verifyAccessToken(outsider.token),outsider.token,submitted.json.data.submissionId,uploaded.evidenceId,runtime),{status:404});
    await assert.rejects(inspectHomeworkAttachment({userId:String(other.id),role:'teacher'},other.token,submitted.json.data.submissionId,uploaded.evidenceId,runtime));
    await TeacherAssignment.updateOne({_id:assignment._id},{$set:{isActive:false}});
    await assert.rejects(inspectHomeworkAttachment({userId:String(teacher.id),role:'teacher'},teacher.token,submitted.json.data.submissionId,uploaded.evidenceId,runtime));
    assert.equal((await HomeworkSubmission.findOne())!.revisions[0].attachments[0].evidenceId,uploaded.evidenceId);
  }finally{if(oldEnv===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=oldEnv;if(oldRef===undefined)delete process.env.HOMEWORK_EVIDENCE_RETENTION_POLICY_REF;else process.env.HOMEWORK_EVIDENCE_RETENTION_POLICY_REF=oldRef;await rm(root,{recursive:true,force:true});}
});
after(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve())); await mongoose.disconnect(); if (db) await db.stop();
  if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret;
  if (oldZone === undefined) delete process.env.SCHOOL_TIMEZONE; else process.env.SCHOOL_TIMEZONE = oldZone;
  if(oldResourcePolicy===undefined)delete process.env.ACADEMIC_RESOURCE_PUBLISHING;else process.env.ACADEMIC_RESOURCE_PUBLISHING=oldResourcePolicy;
  if(oldResourceRetention===undefined)delete process.env.LESSON_RESOURCE_RETENTION_POLICY_REF;else process.env.LESSON_RESOURCE_RETENTION_POLICY_REF=oldResourceRetention;
});

test('entitlement, not current class membership, authorizes immutable Homework evidence', async () => {
  assert.equal((await hwSubmit()).status, 200);
  const denied = await hwSubmit({clientOperationId: 'outsider_submit_operation_01'}, outsider); assert.equal(denied.status, 404);
  assert.equal(await HomeworkSubmission.countDocuments({audienceEntitlementId: homeworkAudience._id}), 1);
});

test('draft/unpublished and foreign work are concealed from Student submission endpoints', async () => {
  const draft = await Homework.create({...homework.toObject(), _id: oid(), status: 'draft', publishedRevision: undefined,
    createOperationId: 'draft_homework_operation_001'});
  assert.equal((await http(`/student/evidence/homework/${draft._id}/submit`, learner,
    {content: 'Guess', clientOperationId: 'draft_submit_operation_001'})).status, 404);
  assert.equal((await http(`/student/evidence/homework/${oid()}/submit`, learner,
    {content: 'Guess', clientOperationId: 'foreign_submit_operation_01'})).status, 404);
});

test('Homework duplicate and concurrent submit are idempotent and preserve one revision', async () => {
  const [a, b] = await Promise.all([hwSubmit(), hwSubmit()]); assert.deepEqual([a.status, b.status].sort(), [200, 200]);
  const row = await HomeworkSubmission.findOne({homeworkId: homework._id}); assert.equal(row?.revisions.length, 1);
  assert.equal((await hwSubmit({content: 'Changed'})).status, 409);
});

test('Homework timing and missing state are server-derived without fake evidence', async () => {
  const empty = await http(`/student/evidence/homework/${homework._id}`, learner); assert.equal(empty.json.data.state, 'not_submitted');
  await Homework.updateOne({_id: homework._id}, {$set: {dueAt: addScheduleDays(schoolToday(), -1)}});
  const missing = await http(`/student/evidence/homework/${homework._id}`, learner); assert.equal(missing.json.data.state, 'missing');
  assert.equal(await HomeworkSubmission.countDocuments(), 0);
  assert.equal((await hwSubmit()).status, 409);
  await Homework.updateOne({_id: homework._id}, {$set: {dueAt: addScheduleDays(schoolToday(), 2)}});
  assert.equal((await hwSubmit({late: true})).status, 400);
  const receipt = await hwSubmit(); assert.equal(receipt.json.data.latest.timing, 'on_time');
});

test('resubmit requires explicit Teacher return and appends rather than overwrites', async () => {
  const first = await hwSubmit(); assert.equal((await hwSubmit({content: 'Unauthorized', clientOperationId: 'resubmit_denied_operation'})).status, 409);
  const returned = await review('homework_submission', first.json.data.submissionId, {action: 'return_for_resubmission', revision: 0,
    returnReason: 'Please add working.', resubmitAllowed: true, clientOperationId: 'return_submission_operation_01'});
  assert.equal(returned.status, 200);
  const second = await hwSubmit({content: 'Revised immutable evidence', clientOperationId: 'resubmit_homework_operation_01'});
  assert.equal(second.status, 200); assert.equal(second.json.data.submissionRevision, 2);
  const row = await HomeworkSubmission.findById(first.json.data.submissionId).lean();
  assert.deepEqual(row!.revisions.map(v => v.content), ['My immutable homework evidence', 'Revised immutable evidence']);
  assert.equal((await TeacherReview.findOne({evidenceId: row!._id}))!.history.length, 1);
});

test('Quiz start is idempotent, reconnect resumes, and attempt limit is enforced', async () => {
  const [first, replay] = await Promise.all([start(), start()]); assert.deepEqual([first.status, replay.status].sort(), [200, 200]);
  assert.equal(replay.json.data.attemptId, first.json.data.attemptId);
  const resumed = await start({clientOperationId: 'different_start_operation_01'}); assert.equal(resumed.json.data.attemptId, first.json.data.attemptId);
  const submitted = await submitAttempt(first); assert.equal(submitted.status, 200, JSON.stringify(submitted.json));
  assert.equal((await start({clientOperationId: 'second_attempt_operation_01'})).status, 409);
  assert.equal(await QuizAttempt.countDocuments({quizId: quiz._id}), 1);
});

test('Quiz timer and school-local release window are server authoritative', async () => {
  await Quiz.updateOne({_id: quiz._id}, {$set: {availableFrom: addScheduleDays(schoolToday(), 1)}});
  assert.equal((await start()).status, 409);
  await Quiz.updateOne({_id: quiz._id}, {$set: {availableFrom: schoolToday()}});
  const active = await start(); await QuizAttempt.collection.updateOne({_id: new mongoose.Types.ObjectId(active.json.data.attemptId)}, {$set: {expiresAt: new Date(Date.now() - 1000)}});
  const saveAfterExpiry = await saveAttemptAnswers(active, [{questionId: 'mcq', optionIds: ['a']}]);
  assert.equal(saveAfterExpiry.status, 409);
  const expired = await submitAttempt(active); assert.equal(expired.status, 409, JSON.stringify(expired.json));
});

test('Quiz answer drafts save by revision, restore after reconnect, and replay safely', async () => {
  const active = await start();
  const draft = [{questionId: 'mcq', optionIds: ['b']}, {questionId: 'tf', booleanAnswer: false},
    {questionId: 'short', textAnswer: 'Draft response'}];
  const saved = await saveAttemptAnswers(active, draft);
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.data.revision, active.json.data.revision + 1);
  const serialized = JSON.stringify(saved.json.data);
  for (const secret of ['correctOptionIds', 'correctBoolean', 'expectedAnswer', 'objectiveScore', 'Teacher only'])
    assert.equal(serialized.includes(secret), false);
  const restored = await http(`/student/evidence/quiz/${quiz._id}/attempts/current`, learner);
  assert.equal(restored.status, 200);
  assert.deepEqual(restored.json.data.answers, [
    {questionId: 'mcq', optionIds: ['b'], textAnswer: ''},
    {questionId: 'tf', optionIds: [], booleanAnswer: false, textAnswer: ''},
    {questionId: 'short', optionIds: [], textAnswer: 'Draft response'},
  ]);
  const replay = await saveAttemptAnswers(active, draft);
  assert.equal(replay.status, 200, JSON.stringify(replay.json));
  assert.equal(replay.json.data.revision, saved.json.data.revision);
  assert.equal((await QuizAttempt.findById(active.json.data.attemptId))!.answerSaveOperations.length, 1);
  const changedReplay = await saveAttemptAnswers(active, [{questionId: 'mcq', optionIds: ['a']}]);
  assert.equal(changedReplay.status, 409);
  const changedRevisionReplay = await saveAttemptAnswers(saved, draft);
  assert.equal(changedRevisionReplay.status, 409);
  const stale = await saveAttemptAnswers(active, draft, {clientOperationId: 'quiz_save_stale_operation_01'});
  assert.equal(stale.status, 409);
  const invalidQuestion = await saveAttemptAnswers(saved, [{questionId: 'guessed', optionIds: ['a']}],
    {clientOperationId: 'quiz_save_invalid_question_01'});
  assert.equal(invalidQuestion.status, 400);
  const unexpectedAnswerKey = await saveAttemptAnswers(saved, [{questionId: 'mcq', optionIds: ['a'], correctOptionIds: ['a']}],
    {clientOperationId: 'quiz_save_unexpected_field_01'});
  assert.equal(unexpectedAnswerKey.status, 400);
  const unchanged = await QuizAttempt.findById(active.json.data.attemptId).lean();
  assert.equal(unchanged!.revision, saved.json.data.revision);
  assert.deepEqual(unchanged!.answers.map(value => value.toObject ? value.toObject() : value), [
    {questionId: 'mcq', optionIds: ['b']}, {questionId: 'tf', optionIds: [], booleanAnswer: false},
    {questionId: 'short', optionIds: [], textAnswer: 'Draft response'},
  ]);
});

test('Quiz answer-save legacy receipts replay only for their original expected revision', async () => {
  const active = await start();
  const draft = [{questionId: 'mcq', optionIds: ['b']}, {questionId: 'tf', booleanAnswer: false},
    {questionId: 'short', textAnswer: 'Legacy receipt'}];
  const saved = await saveAttemptAnswers(active, draft);
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  const legacyFingerprint = createHash('sha256').update(JSON.stringify({attemptId: saved.json.data.attemptId,
    publishedRevision: quiz.publishedRevision, answers: [
      {questionId: 'mcq', optionIds: ['b']}, {questionId: 'tf', optionIds: [], booleanAnswer: false},
      {questionId: 'short', optionIds: [], textAnswer: 'Legacy receipt'},
    ]})).digest('hex');
  await QuizAttempt.collection.updateOne({_id: new mongoose.Types.ObjectId(saved.json.data.attemptId)},
    {$set: {'answerSaveOperations.0.fingerprint': legacyFingerprint}});
  const originalRevisionReplay = await saveAttemptAnswers(active, draft);
  assert.equal(originalRevisionReplay.status, 200, JSON.stringify(originalRevisionReplay.json));
  assert.equal(originalRevisionReplay.json.data.revision, saved.json.data.revision);
  const changedRevisionReplay = await saveAttemptAnswers(saved, draft);
  assert.equal(changedRevisionReplay.status, 409);
  const persisted = await QuizAttempt.findById(saved.json.data.attemptId).lean();
  assert.equal(persisted!.revision, saved.json.data.revision);
  assert.equal(persisted!.answerSaveOperations.length, 1);
});

test('Quiz concurrent answer saves use revision compare-and-set without lost updates', async () => {
  const active = await start();
  const [first, second] = await Promise.all([
    saveAttemptAnswers(active, [{questionId: 'mcq', optionIds: ['a']}], {clientOperationId: 'quiz_save_race_first_01'}),
    saveAttemptAnswers(active, [{questionId: 'mcq', optionIds: ['b']}], {clientOperationId: 'quiz_save_race_second_01'}),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [200, 409], JSON.stringify([first.json, second.json]));
  const persisted = await QuizAttempt.findById(active.json.data.attemptId).lean();
  assert.equal(persisted!.revision, 2);
  assert.equal(persisted!.answerSaveOperations.length, 1);
  assert.ok(['a', 'b'].includes(persisted!.answers[0].optionIds[0]));
});

test('Quiz identical concurrent answer-save retries converge on one revision receipt', async () => {
  const active = await start();
  const body = [{questionId: 'mcq', optionIds: ['a']}];
  const [first, replay] = await Promise.all([
    saveAttemptAnswers(active, body, {clientOperationId: 'quiz_save_same_operation_01'}),
    saveAttemptAnswers(active, body, {clientOperationId: 'quiz_save_same_operation_01'}),
  ]);
  assert.deepEqual([first.status, replay.status].sort(), [200, 200], JSON.stringify([first.json, replay.json]));
  assert.equal(first.json.data.attemptId, replay.json.data.attemptId);
  const row = await QuizAttempt.findById(active.json.data.attemptId).lean();
  assert.equal(row!.revision, 2); assert.equal(row!.answerSaveOperations.length, 1);
  assert.deepEqual(row!.answers[0].optionIds, ['a']);
});

test('Quiz answer saves cannot cross Student authority or race terminal submission', async () => {
  const active = await start();
  const foreignAttempt = await saveAttemptAnswers(active, [{questionId: 'mcq', optionIds: ['a']}],
    {clientOperationId: 'quiz_save_foreign_student_01'}, outsider);
  assert.equal(foreignAttempt.status, 404);
  const unlinkedStudent = await actor('student');
  const revokedAttempt = await saveAttemptAnswers(active, [{questionId: 'mcq', optionIds: ['a']}],
    {clientOperationId: 'quiz_save_unlinked_student_01'}, unlinkedStudent);
  assert.equal(revokedAttempt.status, 404);
  const parent = await actor('parent');
  assert.equal((await saveAttemptAnswers(active, [{questionId: 'mcq', optionIds: ['a']}],
    {clientOperationId: 'quiz_save_wrong_role_01'}, parent)).status, 403);
  await Session.updateMany({userId: learner.id}, {$set: {isRevoked: true}});
  assert.equal((await saveAttemptAnswers(active, [{questionId: 'mcq', optionIds: ['a']}],
    {clientOperationId: 'quiz_save_invalid_session_01'})).status, 401);
});

test('Quiz mutations require a current enrollment and stop after enrollment closure', async () => {
  const active = await start();
  await StudentEnrollment.updateOne({_id: (await StudentEnrollment.findOne({studentId: student._id}))!._id},
    {$set: {status: 'withdrawn', effectiveTo: new Date()}, $inc: {revision: 1}});
  const deniedSave = await saveAttemptAnswers(active, [{questionId: 'mcq', optionIds: ['a']}],
    {clientOperationId: 'quiz_save_after_transfer_01'});
  assert.equal(deniedSave.status, 403);
  assert.equal((await http(`/student/evidence/quiz/${quiz._id}/attempts/current`, learner)).status, 403);
  const persisted = await QuizAttempt.findById(active.json.data.attemptId).lean();
  assert.equal(persisted!.revision, 1); assert.equal(persisted!.answers.length, 0);
});

test('Quiz concurrent save and submit cannot modify a terminal attempt', async () => {
  const active = await start();
  const [saved, submitted] = await Promise.all([
    saveAttemptAnswers(active, [{questionId: 'mcq', optionIds: ['b']}], {clientOperationId: 'quiz_save_submit_race_01'}),
    submitAttempt(active, {clientOperationId: 'quiz_submit_race_operation_01'}),
  ]);
  assert.deepEqual([saved.status, submitted.status].sort(), [200, 409], JSON.stringify([saved.json, submitted.json]));
  let persisted = await QuizAttempt.findById(active.json.data.attemptId);
  assert.ok(persisted);
  if (persisted!.status === 'active') {
    const final = await submitAttempt({...active, json: {data: {...active.json.data, revision: persisted!.revision}}},
      {clientOperationId: 'quiz_submit_after_saved_race_01'});
    assert.equal(final.status, 200, JSON.stringify(final.json));
    persisted = await QuizAttempt.findById(active.json.data.attemptId);
  }
  assert.equal(persisted!.status, 'submitted');
  const persistedBefore = persisted!.toObject();
  const denied = await saveAttemptAnswers({...active, json: {data: {...active.json.data, revision: persisted!.revision}}},
    [{questionId: 'mcq', optionIds: ['b']}], {clientOperationId: 'quiz_save_after_submit_01'});
  assert.equal(denied.status, 409);
  const afterSave = await QuizAttempt.findById(active.json.data.attemptId).lean();
  assert.equal(afterSave!.revision, persistedBefore.revision);
  assert.deepEqual(afterSave!.answers, persistedBefore.answers.map(value => value.toObject ? value.toObject() : value));
});

test('Quiz submit is retry-safe, rule-scores objective items, and never exposes answer keys', async () => {
  const active = await start(), [submitted, replay] = await Promise.all([submitAttempt(active), submitAttempt(active)]);
  assert.deepEqual([submitted.status, replay.status].sort(), [200, 200], JSON.stringify([submitted.json, replay.json]));
  const serialized = JSON.stringify(submitted.json.data);
  for (const secret of ['correctOptionIds', 'correctBoolean', 'expectedAnswer', 'objectiveScore', 'objectiveMax']) assert.equal(serialized.includes(secret), false);
  const stored = await QuizAttempt.findById(active.json.data.attemptId).lean();
  assert.equal(stored!.objectiveScore, 2); assert.equal(stored!.objectiveMax, 2); assert.equal(stored!.requiresManualReview, true);
  assert.equal((await submitAttempt(active, {aiGrade: true, clientOperationId: 'ai_attempt_operation_001'})).status, 400);
});

test('Teacher review authority requires the exact current assignment and conceals guessed evidence', async () => {
  const submitted = await hwSubmit();
  assert.equal((await http(`/teacher/reviews/homework_submission/${submitted.json.data.submissionId}`, other)).status, 404);
  assert.equal((await http(`/teacher/reviews/homework_submission/${submitted.json.data.submissionId}`, foreignTeacher)).status, 404);
  await TeacherAssignment.updateOne({_id: assignment._id}, {$set: {isActive: false}});
  assert.equal((await http(`/teacher/reviews/homework_submission/${submitted.json.data.submissionId}`, teacher)).status, 404);
  assert.equal((await http(`/teacher/reviews/homework_submission/${oid()}`, teacher)).status, 404);
});

test('substitute review authority is limited to the exact occurrence-linked work', async () => {
  const version = await TimetableVersion.create({branchId: branch, versionNumber: 1, status: 'approved',
    effectiveFrom: addScheduleDays(schoolToday(), -1), effectiveUntil: addScheduleDays(schoolToday(), 2), periodCount: 1,
    createdBy: teacher.id, approvedBy: teacher.id});
  const period = await TimetablePeriod.create({branchId: branch, timetableVersionId: version._id, teacherId: teacher.id,
    classId: schoolClass._id, sectionId: section._id, subjectId: subject._id,
    dayOfWeek: new Date(`${schoolToday()}T12:00:00Z`).getUTCDay(), startTime: '00:00', endTime: '23:59', room: 'A'});
  await SubstituteAssignment.create({branchId: branch, periodId: period._id, originalTeacherId: teacher.id, substituteTeacherId: other.id,
    date: schoolToday(), startTime: '00:00', endTime: '23:59', room: 'A', status: 'approved', createdBy: teacher.id, approvedBy: teacher.id});
  const occurrencePlan = await LessonPlan.create({...plan.toObject(), _id: oid(), createOperationId: 'occurrence_plan_operation_001',
    occurrence: {periodId: period._id, timetableVersionId: version._id, date: schoolToday()}});
  const occurrenceWork = await Homework.create({...homework.toObject(), _id: oid(), teacherId: other.id, assignmentId: undefined,
    lessonPlanId: occurrencePlan._id, createOperationId: 'substitute_homework_operation_001'});
  const entitlement = await AcademicWorkAudience.create({branchId: branch, workType: 'homework', workId: occurrenceWork._id,
    publishedRevision: 1, studentId: student._id, recipientUserId: learner.id, admissionNumber: 'A-1', studentName: 'Learner One', entitledAt: new Date()});
  const submitted = await http(`/student/evidence/homework/${occurrenceWork._id}/submit`, learner,
    {content: 'Occurrence work', clientOperationId: 'occurrence_submit_operation_01'});
  assert.equal(submitted.status, 200, JSON.stringify(submitted.json)); assert.equal(String((await HomeworkSubmission.findById(submitted.json.data.submissionId))!.audienceEntitlementId), String(entitlement._id));
  assert.equal((await http(`/teacher/reviews/homework_submission/${submitted.json.data.submissionId}`, other)).status, 200);
  assert.equal((await http(`/teacher/reviews/homework_submission/${submitted.json.data.submissionId}`, teacher)).status, 404);
  const reviewBody = {action: 'save_draft', revision: 0,
    criteria: [{criterionId: 'quality', title: 'Quality', description: '', maxScore: 10}],
    scores: [{criterionId: 'quality', score: 8}], clientOperationId: 'occurrence_review_operation_01'};
  const reviewPath = `/teacher/reviews/homework_submission/${submitted.json.data.submissionId}`;
  assert.equal((await http(reviewPath, teacher, reviewBody)).status, 404);
  const saved = await http(reviewPath, other, reviewBody);
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.data.review.revision, 1);
  const normal = await hwSubmit({clientOperationId: 'normal_scope_submit_operation'});
  assert.equal((await http(`/teacher/reviews/homework_submission/${normal.json.data.submissionId}`, other)).status, 404);
});

test('rubric validation, draft privacy, finalization, explicit release, and safe DTOs are separated', async () => {
  const submitted = await hwSubmit(), evidenceId = submitted.json.data.submissionId;
  const draft = await review('homework_submission', evidenceId, {action: 'save_draft', revision: 0,
    criteria: [{criterionId: 'quality', title: 'Quality', description: 'Clear work', maxScore: 10}],
    scores: [{criterionId: 'quality', score: 7}], feedback: 'Draft feedback', privateNote: 'Teacher only',
    clientOperationId: 'review_draft_operation_001'});
  assert.equal(draft.status, 200); assert.equal((await http(`/student/evidence/homework/${homework._id}`, learner)).json.data.releasedReview, null);
  assert.equal((await review('homework_submission', evidenceId, {action: 'finalize', revision: 1,
    scores: [{criterionId: 'quality', score: 11}], feedback: 'Final feedback', clientOperationId: 'invalid_score_operation_001'})).status, 400);
  const final = await review('homework_submission', evidenceId, {action: 'finalize', revision: 1,
    scores: [{criterionId: 'quality', score: 9}], feedback: 'Final feedback', privateNote: 'Never Student-visible',
    clientOperationId: 'finalize_review_operation_01'});
  assert.equal(final.status, 200); assert.equal((await http(`/student/evidence/homework/${homework._id}`, learner)).json.data.releasedReview, null);
  const released = await review('homework_submission', evidenceId, {action: 'release_feedback', revision: 2,
    clientOperationId: 'release_feedback_operation_01'}); assert.equal(released.status, 200);
  const studentView = await http(`/student/evidence/homework/${homework._id}`, learner);
  assert.equal(studentView.json.data.releasedReview.feedback, 'Final feedback');
  assert.equal(JSON.stringify(studentView.json.data).includes('privateNote'), false);
});

test('stale and concurrent review writes conflict instead of last-write-wins', async () => {
  const submitted = await hwSubmit(), evidenceId = submitted.json.data.submissionId;
  const body = (op: string, feedback: string) => ({action: 'save_draft', revision: 0,
    criteria: [{criterionId: 'quality', title: 'Quality', description: '', maxScore: 10}], rubricRevision: undefined,
    scores: [{criterionId: 'quality', score: 5}], feedback, clientOperationId: op});
  const [a, b] = await Promise.all([review('homework_submission', evidenceId, body('concurrent_review_operation_1', 'One')),
    review('homework_submission', evidenceId, body('concurrent_review_operation_2', 'Two'))]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  assert.equal((await TeacherReview.findOne({evidenceId}))!.history.length, 1);
  assert.equal((await review('homework_submission', evidenceId, body('stale_review_operation_001', 'Stale'))).status, 409);
});

test('review queue includes safe submitted evidence and derives missing without fake submissions', async () => {
  const submitted = await hwSubmit();
  let queue = await http('/teacher/reviews', teacher); assert.equal(queue.status, 200, JSON.stringify(queue.json));
  assert.equal(queue.json.data.items.some((v: any) => v.evidenceId === submitted.json.data.submissionId), true);
  await HomeworkSubmission.deleteMany({}); await Homework.updateOne({_id: homework._id}, {$set: {dueAt: addScheduleDays(schoolToday(), -1)}});
  queue = await http('/teacher/reviews', teacher); const missing = queue.json.data.items.find((v: any) => v.submissionState === 'missing');
  assert.equal(missing.student.fullName, 'Learner One'); assert.equal(await HomeworkSubmission.countDocuments(), 0);
  assert.equal(JSON.stringify(queue.json.data).match(/guardian|address|password|answerKey|correctOption/), null);
});

for (const change of ['session', 'enrollment', 'replacement enrollment', 'assignment', 'deadline'] as const) {
  test(`homework upload denies ${change} revocation while scanner is running`, async () => {
    await withAttachmentRuntime(async fixture => {
      fixture.onScan(async () => {
        if (change === 'session') await Session.updateOne({token: learner.token}, {$set: {isRevoked: true}});
        if (change === 'assignment') await AcademicWorkAudience.updateOne({_id: homeworkAudience._id}, {$set: {state: 'cancelled'}});
        if (change === 'deadline') await Homework.updateOne({_id: homework._id}, {$set: {dueAt: addScheduleDays(schoolToday(), -1)}});
        if (change === 'enrollment' || change === 'replacement enrollment') {
          const membership = await StudentEnrollment.findOne({studentId: student._id, status: 'active'}).lean();
          assert.ok(membership);
          await StudentEnrollment.collection.updateOne({_id: membership._id}, {$set: {status: 'withdrawn', effectiveTo: new Date()}});
          if (change === 'replacement enrollment') await StudentEnrollment.create({...membership, _id: oid(), effectiveFrom: new Date(Date.now()-1000)});
        }
      });
      await assert.rejects(fixture.upload(), {code: 'unauthorized'});
      assert.equal(await ProtectedEvidence.countDocuments({status: 'available'}), 0);
      assert.equal(await HomeworkSubmission.countDocuments(), 0);
    });
  });
}

test('homework retrieval denies evidence revoked during the private storage read', async () => {
  await withAttachmentRuntime(async fixture => {
    const uploaded = await fixture.upload();
    const submitted = await hwSubmit({attachmentIds: [uploaded.evidenceId], expectedSubmissionRevision: 0});
    assert.equal(submitted.status, 200);
    fixture.onRead(async () => {await ProtectedEvidence.updateOne({evidenceId: uploaded.evidenceId}, {$set: {status: 'failed'}, $inc: {revision: 1}});});
    await assert.rejects(inspectHomeworkAttachment(verifyAccessToken(learner.token), learner.token, submitted.json.data.submissionId, uploaded.evidenceId, fixture.runtime), {code: 'unauthorized'});
    assert.equal((await HomeworkSubmission.findOne())!.submissionRevision, 1);
  });
});

test('evidence revocation racing homework association rolls back the submission transaction', async () => {
  await withAttachmentRuntime(async fixture => {
    const uploaded = await fixture.upload();
    const original = ProtectedEvidence.updateOne.bind(ProtectedEvidence);
    let revoked = false;
    const interceptor = mock.method(ProtectedEvidence, 'updateOne', async (filter: any, update: any, options: any) => {
      if (options?.session && !revoked) {
        revoked = true;
        await original({evidenceId: uploaded.evidenceId}, {$set: {status: 'failed'}, $inc: {revision: 1}});
      }
      return original(filter, update, options);
    });
    try {
      assert.equal((await hwSubmit({attachmentIds: [uploaded.evidenceId], expectedSubmissionRevision: 0})).status, 409);
      assert.equal(revoked, true); assert.equal(await HomeworkSubmission.countDocuments(), 0);
      assert.equal((await ProtectedEvidence.findOne({evidenceId: uploaded.evidenceId}))!.status, 'failed');
    } finally {interceptor.mock.restore();}
  });
});

test('attachment association rejects foreign, wrong-source, unclean, duplicate and stale references without a write', async () => {
  await withAttachmentRuntime(async fixture => {
    const uploaded = await fixture.upload();
    const evidence = await ProtectedEvidence.findOne({evidenceId: uploaded.evidenceId}).lean(); assert.ok(evidence);
    const denied = async () => {
      assert.equal((await hwSubmit({attachmentIds: [uploaded.evidenceId], expectedSubmissionRevision: 0})).status, 409);
      assert.equal(await HomeworkSubmission.countDocuments(), 0);
    };
    await ProtectedEvidence.updateOne({_id: evidence._id}, {$set: {scanStatus: 'unsafe'}}); await denied();
    await ProtectedEvidence.updateOne({_id: evidence._id}, {$set: {scanStatus: 'clean', status: 'quarantined'}}); await denied();
    await ProtectedEvidence.updateOne({_id: evidence._id}, {$set: {status: 'available'}});
    // Deliberately corrupt isolated native fixtures; immutable production identity is not relaxed.
    for (const [field, replacement] of [['ownerId', outsider.id], ['resourceId', oid()], ['branchId', foreign]] as const) {
      const originalValue = evidence[field];
      await ProtectedEvidence.collection.updateOne({_id: evidence._id}, {$set: {[field]: replacement}}); await denied();
      await ProtectedEvidence.collection.updateOne({_id: evidence._id}, {$set: {[field]: originalValue}});
    }
    assert.equal((await hwSubmit({attachmentIds: [uploaded.evidenceId, uploaded.evidenceId], expectedSubmissionRevision: 0})).status, 400);
    assert.equal((await hwSubmit({attachmentIds: [uploaded.evidenceId], expectedSubmissionRevision: 1})).status, 409);
    assert.equal(await HomeworkSubmission.countDocuments(), 0);
  });
});

test('file-only homework receipts replay exactly and preserve prior-only attachment access after text resubmission', async () => {
  await withAttachmentRuntime(async fixture => {
    const uploaded = await fixture.upload();
    assert.equal((await hwSubmit({content: '', attachmentIds: []})).status, 400);
    const payload = {content: '', attachmentIds: [uploaded.evidenceId], expectedSubmissionRevision: 0};
    const first = await hwSubmit(payload); assert.equal(first.status, 200, JSON.stringify(first.json));
    assert.equal((await hwSubmit(payload)).status, 200);
    assert.equal((await hwSubmit({...payload, content: 'changed'})).status, 409);
    assert.equal((await hwSubmit({...payload, expectedSubmissionRevision: 1})).status, 409);
    const returned = await review('homework_submission', first.json.data.submissionId, {action: 'return_for_resubmission', revision: 0,
      returnReason: 'Add a written explanation', resubmitAllowed: true, clientOperationId: 'file_return_operation_01'});
    assert.equal(returned.status, 200);
    const second = await hwSubmit({content: 'Text-only revised explanation', clientOperationId: 'file_resubmit_operation_01'});
    assert.equal(second.status, 200);
    assert.equal(second.json.data.history.length, 2);
    assert.equal(second.json.data.history[0].content, '');
    assert.equal(second.json.data.history[0].attachments[0].evidenceId, uploaded.evidenceId);
    assert.equal(second.json.data.history[1].attachments.length, 0);
    assert.equal(JSON.stringify(second.json).includes('digest'), false);
    assert.deepEqual((await inspectHomeworkAttachment(verifyAccessToken(learner.token), learner.token, first.json.data.submissionId, uploaded.evidenceId, fixture.runtime)).content, syntheticPdf);
    const teacherDetail = await http(`/teacher/reviews/homework_submission/${first.json.data.submissionId}`, teacher);
    assert.equal(teacherDetail.json.data.evidence.revisions.length, 2);
    await TeacherAssignment.updateOne({_id: assignment._id}, {$set: {isActive: false}});
    await assert.rejects(inspectHomeworkAttachment(verifyAccessToken(teacher.token), teacher.token, first.json.data.submissionId, uploaded.evidenceId, fixture.runtime), {status: 404});
    const row = await HomeworkSubmission.findOne(); assert.equal(row!.revisions.length, 2);
  });
});

test('enrollment withdrawal racing attachment association cannot commit a stale authorized submission', async () => {
  await withAttachmentRuntime(async fixture => {
    const uploaded = await fixture.upload();
    const membership = await StudentEnrollment.findOne({studentId: student._id, status: 'active'}).lean(); assert.ok(membership);
    const collection = mongoose.connection.collection(StudentEnrollment.collection.name);
    const original = collection.updateOne.bind(collection);
    let revoked = false;
    const interceptor = mock.method(collection, 'updateOne', async (filter: any, update: any, options: any) => {
      if (options?.session && String(filter._id) === String(membership._id) && !revoked) {
        revoked = true;
        await original({_id: membership._id}, {$set: {status: 'withdrawn', effectiveTo: new Date()}});
      }
      return original(filter, update, options);
    });
    try {
      const result = await hwSubmit({attachmentIds: [uploaded.evidenceId], expectedSubmissionRevision: 0});
      assert.equal(revoked, true); assert.equal(result.status, 403); assert.equal(await HomeworkSubmission.countDocuments(), 0);
      assert.equal((await StudentEnrollment.findById(membership._id))!.status, 'withdrawn');
    } finally {interceptor.mock.restore();}
  });
});

test('published resource filters keep empty pages cursor-continuable and reject revision drift', async () => {
  const additional = await Homework.create({...homework.toObject(), _id: oid(), title: 'Second source', createOperationId: 'resource_second_operation_01'});
  await AcademicWorkAudience.create({...homeworkAudience.toObject(), _id: oid(), workId: additional._id});
  const first = await http('/student/catch-ups/published-resources?limit=1&q=unmatched-search-token', learner);
  assert.equal(first.status, 200); assert.equal(first.json.data.items.length, 0); assert.equal(typeof first.json.data.nextCursor, 'string');
  const second = await http(`/student/catch-ups/published-resources?limit=1&q=unmatched-search-token&cursor=${first.json.data.nextCursor}`, learner);
  assert.equal(second.status, 200); assert.equal(second.json.data.items.length, 0); assert.equal(second.json.data.nextCursor, null);
  assert.equal((await http('/student/catch-ups/published-resources?limit=51', learner)).status, 400);
  await Homework.collection.updateOne({_id: homework._id}, {$inc: {publishedRevision: 1}});
  const listing = await http('/student/catch-ups/published-resources', learner);
  assert.equal(listing.json.data.items.some((item: any) => item.homeworkId === String(homework._id)), false);
  assert.equal((await http(`/student/catch-ups/published-resources/${homework._id}/1/instructions/bookmark`, learner, {}, 'POST')).status, 404);
});

async function resourceFixture(downloadAllowed=true){
  await AcademicPeriod.collection.updateOne({_id:academicPeriod._id},{$set:{code:schoolClass.academicYear}});
  await seedCurriculumFixtures(true);await LessonLearningResource.createIndexes();await StudentLearningBookmark.createIndexes();
  process.env.ACADEMIC_RESOURCE_PUBLISHING=JSON.stringify({grants:[{userId:String(teacher.id),branchId:String(branch),actions:['read','prepare','upload','associate','publish','withdraw']}],licenses:[{reference:'synthetic-rights',branchId:String(branch),viewAllowed:true,downloadAllowed}]});
  process.env.LESSON_RESOURCE_RETENTION_POLICY_REF='synthetic-retention';
}
const prepareResource=(extra={},person=teacher)=>http(`/teacher/lesson-resources/lessons/${plan._id}`,person,{title:'Approved synthetic chapter',licenseRef:'synthetic-rights',usage:'view_only',operationId:'lesson_resource_prepare_001',...extra});
const resourceMutation=(row:any,action:string,extra={})=>http(`/teacher/lesson-resources/${row.id}`,teacher,{action,expectedRevision:row.revision,operationId:`resource_${action}_operation_001`,...extra});
async function publishResource(runtime:ReturnType<typeof createProtectedEvidenceService>,extra={}){
  const created=await prepareResource(extra);assert.equal(created.status,200,JSON.stringify(created.json));
  const draft=created.json.data;
  const uploaded=await uploadLessonResource(verifyAccessToken(teacher.token),teacher.token,draft.id,'application/pdf',`lesson_upload_${draft.id}`,syntheticPdf,runtime);
  assert.equal(uploaded.status,'available');
  const associated=await resourceMutation(draft,'associate',{evidenceId:uploaded.evidenceId});assert.equal(associated.status,200,JSON.stringify(associated.json));
  const published=await resourceMutation(associated.json.data,'publish');assert.equal(published.status,200,JSON.stringify(published.json));
  return {draft,uploaded,associated:associated.json.data,published:published.json.data};
}

test('lesson resource publication uses explicit authority, approved lesson, scanned file and canonical audience',async()=>{
 await resourceFixture();await withAttachmentRuntime(async fixture=>{
  const source=await publishResource(fixture.runtime,{usage:'download_allowed'});
  const listed=await http('/student/lesson-resources',learner);assert.equal(listed.status,200,JSON.stringify(listed.json));assert.equal(listed.json.data.items.length,1);
  const item=listed.json.data.items[0];assert.equal(item.id,source.draft.id);assert.equal(item.publishedRevision,3);assert.equal(item.available,false);assert.equal(item.availability,'provider_unavailable');assert.equal(item.downloadEligible,false);assert.equal(item.offlineEligible,false);
  const available=await listStudentLessonResources(verifyAccessToken(learner.token),learner.token,{},fixture.runtime);assert.equal(available.items[0].available,true);assert.equal(available.items[0].downloadEligible,true);
  assert.equal(JSON.stringify(item).match(/storageObjectKey|evidenceDigest|uploaderId|password/),null);
  const read=await readLessonResource(verifyAccessToken(learner.token),learner.token,item.id,3,'view',fixture.runtime);assert.deepEqual(read.content,syntheticPdf);
  assert.deepEqual((await readLessonResource(verifyAccessToken(learner.token),learner.token,item.id,3,'download',fixture.runtime)).content,syntheticPdf);
  const policy=JSON.parse(process.env.ACADEMIC_RESOURCE_PUBLISHING!);policy.licenses[0].downloadAllowed=false;process.env.ACADEMIC_RESOURCE_PUBLISHING=JSON.stringify(policy);
  await assert.rejects(readLessonResource(verifyAccessToken(learner.token),learner.token,item.id,3,'download',fixture.runtime),{status:403});
  assert.deepEqual((await readLessonResource(verifyAccessToken(learner.token),learner.token,item.id,3,'view',fixture.runtime)).content,syntheticPdf);
  const foreignPupil=await actor('student',foreign);await assert.rejects(readLessonResource(verifyAccessToken(foreignPupil.token),foreignPupil.token,item.id,3,'view',fixture.runtime),{status:404});
  await assert.rejects(readLessonResource(verifyAccessToken(learner.token),learner.token,item.id,2,'view',fixture.runtime),{status:404});
 });
});
test('lesson resource management rejects absent configuration, wrong roles and licensing escalation',async()=>{
 await resourceFixture(false);delete process.env.ACADEMIC_RESOURCE_PUBLISHING;
 assert.equal((await prepareResource()).status,403);await resourceFixture(false);
 assert.equal((await prepareResource({},learner)).status,403);
 assert.equal((await prepareResource({},other)).status,404);
 assert.equal((await prepareResource({usage:'download_allowed'})).status,403);
 assert.equal((await prepareResource({licenseRef:'invented-license'})).status,403);
 assert.equal((await prepareResource({offlineAllowed:true})).status,400);
 assert.equal(await LessonLearningResource.countDocuments(),0);
 await LessonPlan.updateOne({_id:plan._id},{$set:{state:'draft'}});
 assert.equal((await prepareResource()).status,409);
});
test('lesson resource draft replay is payload bound and unavailable storage never produces publication',async()=>{
 await resourceFixture();const created=await prepareResource();assert.equal(created.status,200);assert.equal((await prepareResource()).json.data.id,created.json.data.id);
 assert.equal((await prepareResource({title:'Conflicting title'})).status,409);
 const reply=await fetch(`${base}/teacher/lesson-resources/${created.json.data.id}/evidence`,{method:'POST',headers:{Authorization:`Bearer ${teacher.token}`,'Content-Type':'application/pdf','Idempotency-Key':'unavailable_upload_operation'},body:syntheticPdf});assert.equal(reply.status,503);
 assert.equal((await resourceMutation(created.json.data,'publish')).status,409);assert.equal(await AcademicWorkAudience.countDocuments({workType:'lesson_resource'}),0);
});
test('lesson resource publication retry and concurrency create one immutable audience snapshot',async()=>{
 await resourceFixture();await withAttachmentRuntime(async fixture=>{
  const created=await prepareResource(),row=created.json.data;
  const uploaded=await uploadLessonResource(verifyAccessToken(teacher.token),teacher.token,row.id,'application/pdf','lesson_file_concurrent_001',syntheticPdf,fixture.runtime);
  const associated=await resourceMutation(row,'associate',{evidenceId:uploaded.evidenceId});assert.equal(associated.status,200);
  const [left,right]=await Promise.all([resourceMutation(associated.json.data,'publish'),resourceMutation(associated.json.data,'publish')]);assert.deepEqual([left.status,right.status],[200,200]);
  assert.equal((await http(`/teacher/lesson-resources/${row.id}`,teacher,{operationId:'resource_publish_operation_001',expectedRevision:associated.json.data.revision,action:'publish'})).status,200);
  assert.equal(await AcademicWorkAudience.countDocuments({workType:'lesson_resource',workId:row.id}),2);
  const persisted=await LessonLearningResource.findById(row.id);assert.equal(persisted!.operations.filter(value=>value.action==='publish').length,1);
  assert.equal((await resourceMutation(associated.json.data,'publish',{expectedRevision:99})).status,409);
  await assert.rejects(LessonLearningResource.updateOne({_id:row.id},{$set:{evidenceId:'forged'}}),/revisioned document save/);
  const snapshot=await LessonLearningResource.findById(row.id);snapshot!.evidenceId='forged';await assert.rejects(snapshot!.save(),/Published resource content is immutable/);
  assert.equal((await LessonLearningResource.findById(row.id))!.evidenceId,uploaded.evidenceId);
 });
});
test('lesson resource rejects mismatched, unclean and stale evidence before publication',async()=>{
 await resourceFixture();await withAttachmentRuntime(async fixture=>{
  const created=(await prepareResource()).json.data;
  assert.equal((await resourceMutation(created,'associate',{evidenceId:'a'.repeat(32)})).status,409);
  const uploaded=await uploadLessonResource(verifyAccessToken(teacher.token),teacher.token,created.id,'application/pdf','lesson_invalid_fixture_01',syntheticPdf,fixture.runtime);
  await ProtectedEvidence.updateOne({evidenceId:uploaded.evidenceId},{$set:{scanStatus:'unsafe'}});
  assert.equal((await resourceMutation(created,'associate',{evidenceId:uploaded.evidenceId})).status,409);
  await ProtectedEvidence.updateOne({evidenceId:uploaded.evidenceId},{$set:{scanStatus:'clean'}});
  const associated=await resourceMutation(created,'associate',{evidenceId:uploaded.evidenceId});assert.equal(associated.status,200);
  await ProtectedEvidence.updateOne({evidenceId:uploaded.evidenceId},{$inc:{revision:1}});
  assert.equal((await resourceMutation(associated.json.data,'publish')).status,409);
  assert.equal((await LessonLearningResource.findById(created.id))!.status,'draft');
 });
});
test('lesson resource upload rechecks revoked Teacher assignment after scanning',async()=>{
 await resourceFixture();await withAttachmentRuntime(async fixture=>{
  const draft=(await prepareResource()).json.data;
  fixture.onScan(async()=>{await TeacherAssignment.updateOne({_id:assignment._id},{$set:{isActive:false}});});
  await assert.rejects(uploadLessonResource(verifyAccessToken(teacher.token),teacher.token,draft.id,'application/pdf','revoked_teacher_upload_001',syntheticPdf,fixture.runtime),{code:'unauthorized'});
  assert.equal(await ProtectedEvidence.countDocuments({domain:'lesson_resource',status:'available'}),0);
 });
});
test('lesson resource withdrawal during protected read denies bytes and conceals bookmarks',async()=>{
 await resourceFixture();await withAttachmentRuntime(async fixture=>{
  const source=await publishResource(fixture.runtime);const path=`/student/lesson-resources/${source.published.id}/3/bookmark`;
  assert.equal((await http(path,learner,{},'POST')).status,200);assert.equal((await http(path,learner,{},'POST')).status,200);assert.equal(await StudentLearningBookmark.countDocuments({lessonResourceId:source.published.id}),1);
  fixture.onRead(async()=>{const withdrawn=await resourceMutation(source.published,'withdraw');assert.equal(withdrawn.status,200);});
  await assert.rejects(readLessonResource(verifyAccessToken(learner.token),learner.token,source.published.id,3,'view',fixture.runtime),{code:'unauthorized'});
  assert.equal((await http('/student/lesson-resources?bookmarked=true',learner)).json.data.items.length,0);
  assert.equal((await http(path,learner,{},'POST')).status,404);
 });
});
test('lesson resource download eligibility is independent of historical online audience',async()=>{
 await resourceFixture();await withAttachmentRuntime(async fixture=>{
  const source=await publishResource(fixture.runtime,{usage:'download_allowed'});
  await StudentEnrollment.collection.updateOne({studentId:student._id,status:'active'},{$set:{status:'withdrawn',effectiveTo:new Date()}});
  assert.deepEqual((await readLessonResource(verifyAccessToken(learner.token),learner.token,source.published.id,3,'view',fixture.runtime)).content,syntheticPdf);
  await assert.rejects(readLessonResource(verifyAccessToken(learner.token),learner.token,source.published.id,3,'download',fixture.runtime),{status:403});
  await Session.updateOne({token:learner.token},{$set:{isRevoked:true}});
  await assert.rejects(readLessonResource(verifyAccessToken(learner.token),learner.token,source.published.id,3,'view',fixture.runtime),{status:401});
 });
});
test('lesson resources remain offline-ineligible and filtered pages retain continuation',async()=>{
 await resourceFixture();await withAttachmentRuntime(async fixture=>{
  const first=await publishResource(fixture.runtime);await publishResource(fixture.runtime,{operationId:'lesson_resource_prepare_002'});
  const page=await http('/student/lesson-resources?limit=1&q=not-present',learner);assert.equal(page.json.data.items.length,0);assert.equal(typeof page.json.data.nextCursor,'string');
  const next=await http(`/student/lesson-resources?limit=1&q=not-present&cursor=${page.json.data.nextCursor}`,learner);assert.equal(next.json.data.nextCursor,null);
  assert.equal((await http('/student/lesson-resources?limit=51',learner)).status,400);
  assert.equal((await http('/student/lesson-resources?contentType=image%2Fpng',learner)).json.data.items.length,0);
  assert.equal(first.published.offlineEligible,false);
  const denied=await fetch(base+`/student/lesson-resources/${first.published.id}/3/offline-renew`,{method:'POST',headers:{Authorization:`Bearer ${learner.token}`,'Content-Type':'application/json'},body:'{}'});assert.equal(denied.status,404);
 });
});
test('lesson resource publication rolls back resource and audience on transaction failure',async()=>{
 await resourceFixture();await withAttachmentRuntime(async fixture=>{
  const created=(await prepareResource()).json.data;
  const uploaded=await uploadLessonResource(verifyAccessToken(teacher.token),teacher.token,created.id,'application/pdf','lesson_rollback_upload_001',syntheticPdf,fixture.runtime);
  const associated=await resourceMutation(created,'associate',{evidenceId:uploaded.evidenceId});
  const interceptor=mock.method(AcademicWorkAudience,'insertMany',async()=>{throw new Error('isolated rollback injection');});
  try{assert.equal((await resourceMutation(associated.json.data,'publish')).status,500);}finally{interceptor.mock.restore();}
  assert.equal((await LessonLearningResource.findById(created.id))!.status,'draft');assert.equal(await AcademicWorkAudience.countDocuments({workType:'lesson_resource'}),0);
 });
});

test('lesson resource Teacher history remains cursor-bounded and traversable',async()=>{
 await resourceFixture();const created=await prepareResource();assert.equal(created.status,200);
 const seed=await LessonLearningResource.findById(created.json.data.id);assert.ok(seed);
 await LessonLearningResource.create(Array.from({length:51},(_,index)=>({...seed.toObject(),_id:oid(),createOperationId:`pagination_resource_${index}`})));
 const first=await http(`/teacher/lesson-resources/lessons/${plan._id}`,teacher);assert.equal(first.status,200);assert.equal(first.json.data.items.length,50);assert.equal(typeof first.json.data.nextCursor,'string');
 const next=await http(`/teacher/lesson-resources/lessons/${plan._id}?cursor=${first.json.data.nextCursor}`,teacher);assert.equal(next.status,200);assert.equal(next.json.data.items.length,2);assert.equal(next.json.data.nextCursor,null);
 assert.equal(new Set([...first.json.data.items,...next.json.data.items].map((value:any)=>value.id)).size,52);
});

test('lesson resource reserves history capacity for authorized withdrawal and preserves replay at the cap',async()=>{
 await resourceFixture();await withAttachmentRuntime(async fixture=>{
  const created=(await prepareResource()).json.data;
  const uploaded=await uploadLessonResource(verifyAccessToken(teacher.token),teacher.token,created.id,'application/pdf','capacity_upload_operation_01',syntheticPdf,fixture.runtime);
  const associated=await resourceMutation(created,'associate',{evidenceId:uploaded.evidenceId});assert.equal(associated.status,200);
  const history=(count:number)=>Array.from({length:count},(_,index)=>({id:`seed_operation_${index}`,fingerprint:`fingerprint_${index}`,action:'associate',revision:index+2,actorId:teacher.id,at:new Date()}));
  await LessonLearningResource.collection.updateOne({_id:new mongoose.Types.ObjectId(created.id)},{$set:{operations:history(254),revision:255}});
  const published=await http(`/teacher/lesson-resources/${created.id}`,teacher,{action:'publish',expectedRevision:255,operationId:'capacity_publish_operation_01'});
  assert.equal(published.status,200,JSON.stringify(published.json));assert.equal(published.json.data.revision,256);
  const withdrawn=await http(`/teacher/lesson-resources/${created.id}`,teacher,{action:'withdraw',expectedRevision:256,operationId:'capacity_withdraw_operation_01'});
  assert.equal(withdrawn.status,200,JSON.stringify(withdrawn.json));
  const saved=await LessonLearningResource.findById(created.id);assert.equal(saved!.operations.length,256);assert.equal(saved!.status,'withdrawn');
   const entitledBeforeReplay=await AcademicWorkAudience.find({workType:'lesson_resource',workId:created.id}).select('studentId recipientUserId publishedRevision').lean();
   assert.deepEqual(entitledBeforeReplay.map(value=>`${value.studentId}:${value.recipientUserId}`).sort(),[`${student._id}:${learner.id}`,`${(await Student.findOne({userId:outsider.id}))!._id}:${outsider.id}`].sort());
  const replay=await http(`/teacher/lesson-resources/${created.id}`,teacher,{action:'withdraw',expectedRevision:256,operationId:'capacity_withdraw_operation_01'});assert.equal(replay.status,200);
   assert.deepEqual(await AcademicWorkAudience.find({workType:'lesson_resource',workId:created.id}).select('studentId recipientUserId publishedRevision').lean(),entitledBeforeReplay);
  const conflictReplay=await http(`/teacher/lesson-resources/${created.id}`,teacher,{action:'withdraw',expectedRevision:255,operationId:'capacity_withdraw_operation_01'});assert.equal(conflictReplay.status,409);
  assert.equal((await http('/student/lesson-resources',learner)).json.data.items.length,0);
  await assert.rejects(readLessonResource(verifyAccessToken(learner.token),learner.token,created.id,256,'view',fixture.runtime),{status:404});
  const priorResource=await LessonLearningResource.findById(created.id).lean();
  const denied=await http(`/teacher/lesson-resources/${created.id}`,other,{action:'withdraw',expectedRevision:256,operationId:'unauthorized_withdrawal_01'});assert.notEqual(denied.status,200);
  assert.deepEqual(await LessonLearningResource.findById(created.id).lean(),priorResource);
   assert.equal(await AcademicWorkAudience.countDocuments({workType:'lesson_resource',workId:created.id}),2);
 });
});

test('lesson resource publication cannot consume the reserved withdrawal slot',async()=>{
 await resourceFixture();await withAttachmentRuntime(async fixture=>{
  const created=(await prepareResource()).json.data;
  const uploaded=await uploadLessonResource(verifyAccessToken(teacher.token),teacher.token,created.id,'application/pdf','capacity_reject_upload_01',syntheticPdf,fixture.runtime);
  const associated=await resourceMutation(created,'associate',{evidenceId:uploaded.evidenceId});assert.equal(associated.status,200);
  const history=Array.from({length:255},(_,index)=>({id:`reserved_operation_${index}`,fingerprint:`reserved_fingerprint_${index}`,action:'associate',revision:index+2,actorId:teacher.id,at:new Date()}));
  await LessonLearningResource.collection.updateOne({_id:new mongoose.Types.ObjectId(created.id)},{$set:{operations:history,revision:256}});
  const priorResource=await LessonLearningResource.findById(created.id).select('+evidenceDigest').lean();
  assert.equal((await http(`/teacher/lesson-resources/${created.id}`,teacher,{action:'publish',expectedRevision:256,operationId:'capacity_forbidden_publish_01'})).status,409);
  const currentResource=await LessonLearningResource.findById(created.id).select('+evidenceDigest').lean();assert.deepEqual(currentResource,priorResource);
  assert.equal(await AcademicWorkAudience.countDocuments({workType:'lesson_resource',workId:created.id}),0);
 });
});

test('lesson resource publication accepts exactly 500 eligible recipients',async()=>{
 await resourceFixture();await withAttachmentRuntime(async fixture=>{
  const extras=Array.from({length:498},(_,index)=>({fullName:`Synthetic Student ${index}`,email:`capacity-${index}-${oid()}@test.invalid`,password:'private',role:'student',branchId:branch}));
  const users=await User.insertMany(extras);const students=await Student.insertMany(users.map((user,index)=>({userId:user._id,branchId:branch,classId:schoolClass._id,sectionId:section._id,admissionNumber:`CAP-${index}`})));
  await StudentEnrollment.insertMany(students.map(value=>({studentId:value._id,branchId:branch,academicPeriodId:academicPeriod._id,classId:schoolClass._id,sectionId:section._id,status:'active',effectiveFrom:new Date(Date.now()-86400000),reason:'Synthetic capacity fixture',createdBy:teacher.id,updatedBy:teacher.id})));
  const created=(await prepareResource()).json.data;const file=await uploadLessonResource(verifyAccessToken(teacher.token),teacher.token,created.id,'application/pdf','audience_500_upload_01',syntheticPdf,fixture.runtime);
  const associated=await resourceMutation(created,'associate',{evidenceId:file.evidenceId});assert.equal(associated.status,200);
  const published=await resourceMutation(associated.json.data,'publish');assert.equal(published.status,200,JSON.stringify(published.json));
  assert.equal(await AcademicWorkAudience.countDocuments({workType:'lesson_resource',workId:created.id}),500);
 });
});

test('lesson resource publication rejects 501 recipients atomically',async()=>{
 await resourceFixture();await withAttachmentRuntime(async fixture=>{
  const extras=Array.from({length:499},(_,index)=>({fullName:`Synthetic Student ${index}`,email:`over-capacity-${index}-${oid()}@test.invalid`,password:'private',role:'student',branchId:branch}));
  const users=await User.insertMany(extras);const students=await Student.insertMany(users.map((user,index)=>({userId:user._id,branchId:branch,classId:schoolClass._id,sectionId:section._id,admissionNumber:`OVER-${index}`})));
  await StudentEnrollment.insertMany(students.map(value=>({studentId:value._id,branchId:branch,academicPeriodId:academicPeriod._id,classId:schoolClass._id,sectionId:section._id,status:'active',effectiveFrom:new Date(Date.now()-86400000),reason:'Synthetic capacity fixture',createdBy:teacher.id,updatedBy:teacher.id})));
  const created=(await prepareResource()).json.data;const file=await uploadLessonResource(verifyAccessToken(teacher.token),teacher.token,created.id,'application/pdf','audience_501_upload_01',syntheticPdf,fixture.runtime);
  const associated=await resourceMutation(created,'associate',{evidenceId:file.evidenceId});assert.equal(associated.status,200);
  const priorResource=await LessonLearningResource.findById(created.id).select('+evidenceDigest').lean();
  const rejected=await resourceMutation(associated.json.data,'publish');assert.equal(rejected.status,409);
  const currentResource=await LessonLearningResource.findById(created.id).select('+evidenceDigest').lean();assert.deepEqual(currentResource,priorResource);
  assert.equal(await AcademicWorkAudience.countDocuments({workType:'lesson_resource',workId:created.id}),0);
 });
});

test('concurrent publish and withdrawal at the reserved boundary preserve a valid final withdrawal',async()=>{
 await resourceFixture();await withAttachmentRuntime(async fixture=>{
  const created=(await prepareResource()).json.data;const file=await uploadLessonResource(verifyAccessToken(teacher.token),teacher.token,created.id,'application/pdf','concurrent_capacity_upload_01',syntheticPdf,fixture.runtime);
  const associated=await resourceMutation(created,'associate',{evidenceId:file.evidenceId});assert.equal(associated.status,200);
  const history=Array.from({length:254},(_,index)=>({id:`race_operation_${index}`,fingerprint:`race_fingerprint_${index}`,action:'associate',revision:index+2,actorId:teacher.id,at:new Date()}));
  await LessonLearningResource.collection.updateOne({_id:new mongoose.Types.ObjectId(created.id)},{$set:{operations:history,revision:255}});
  const [publication,withdrawal]=await Promise.all([
   http(`/teacher/lesson-resources/${created.id}`,teacher,{action:'publish',expectedRevision:255,operationId:'race_publish_boundary_01'}),
   http(`/teacher/lesson-resources/${created.id}`,teacher,{action:'withdraw',expectedRevision:255,operationId:'race_withdraw_boundary_01'}),
  ]);
  assert.ok([publication.status,withdrawal.status].filter(status=>status===200).length>=1);
  let persisted=await LessonLearningResource.findById(created.id);assert.ok(persisted!.operations.length<=256);
  if(persisted!.status==='published'){
   const final=await http(`/teacher/lesson-resources/${created.id}`,teacher,{action:'withdraw',expectedRevision:persisted!.revision,operationId:'race_final_withdrawal_01'});assert.equal(final.status,200,JSON.stringify(final.json));
   persisted=await LessonLearningResource.findById(created.id);
  }
  assert.equal(persisted!.status,'withdrawn');assert.equal(persisted!.operations.length,withdrawal.status===200?255:256);
  assert.equal((await http('/student/lesson-resources',learner)).json.data.items.length,0);
 });
});
