// Local synthetic acceptance only. All mutations go through authenticated APIs.
// Run with the backend tsx loader; never load the project's .env.
const {createRequire} = require('node:module');
const {randomBytes} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {resolve, join} = require('node:path');
const {tmpdir} = require('node:os');

const root = resolve(__dirname, '..');
const backendRequire = createRequire(join(root, 'backend', 'package.json'));
const mongoose = backendRequire('mongoose');
const database = 'hira_mobile_dev_isolated';
const uri = `mongodb://127.0.0.1:27018/${database}?replicaSet=rsMobileDev&directConnection=true`;
const tag = 'HIRA-MVP-ACCEPTANCE-1';
const roles = ['super_admin', 'principal', 'teacher', 'student'];
const fail = message => { throw new Error(message); };
const day = (date, delta) => {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + delta);
  return value.toISOString().slice(0, 10);
};
const today = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit',
}).formatToParts().reduce((parts, part) => ({...parts, [part.type]: part.value}), {});

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 3 || args[0] !== '--credentials' || args[2] !== '--apply-synthetic') {
    fail('Usage: --credentials <private local credentials JSON> --apply-synthetic');
  }
  const credentials = JSON.parse(readFileSync(args[1], 'utf8'));
  if (credentials.database !== database) fail('Credential database label does not match');
  for (const role of roles) {
    const account = credentials.accounts?.[role];
    if (!account || !/\.(invalid|test)$/i.test(account.email) || !/synthetic/i.test(account.fullName) || !account.password) {
      fail('Only existing explicitly synthetic accounts are accepted');
    }
  }
  // This worker has its own JWT and narrowly scoped synthetic approval grant.
  // No persistent backend configuration or production authority is changed.
  process.env.MONGODB_URI = uri;
  process.env.MONGODB_DB = database;
  process.env.DOTENV_CONFIG_PATH = join(tmpdir(), `hira-no-env-${randomBytes(16).toString('hex')}`);
  process.env.JWT_SECRET = randomBytes(48).toString('hex');
  process.env.SCHOOL_TIMEZONE = 'Asia/Karachi';
  process.env.PRINCIPAL_APPROVAL_AUTHORITY = '{}';
  await mongoose.connect(uri, {dbName: database, autoIndex: false, serverSelectionTimeoutMS: 4000});
  let server;
  const sessions = {};
  try {
    const db = mongoose.connection.db;
    const hello = await db.admin().command({hello: 1});
    if (db.databaseName !== database || hello.setName !== 'rsMobileDev' || !hello.isWritablePrimary) {
      fail('Local replica-set identity did not match');
    }
    // The application is exposed only on an ephemeral loopback port. Existing
    // records are discovered read-only; all writes below use canonical routes.
    const app = backendRequire(join(root, 'backend', 'src', 'app.ts')).default;
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolveReady, reject) => { server.once('listening', resolveReady); server.once('error', reject); });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    async function request(path, role, body, method = body === undefined ? 'GET' : 'POST') {
      const response = await fetch(base + path, {method, redirect: 'error', headers: {
        ...(sessions[role] ? {Authorization: `Bearer ${sessions[role].accessToken}`} : {}),
        ...(body === undefined ? {} : {'Content-Type': 'application/json'}),
      }, ...(body === undefined ? {} : {body: JSON.stringify(body)})});
      const json = await response.json();
      if (!response.ok || !json.success) {
        const route = path.split('?')[0].replace(/[a-f0-9]{24}/gi, ':id');
        const detail = typeof json.message === 'string' && /^[A-Za-z0-9 ,.;'-]{1,160}$/.test(json.message) ? ` (${json.message})` : '';
        fail(`${method} ${route} returned HTTP ${response.status}${detail}`);
      }
      return json;
    }
    for (const role of roles) {
      const account = credentials.accounts[role];
      const login = await request('/auth/login', role, {email: account.email, password: account.password});
      if (login.user?.role !== role || !login.user.isActive || !login.accessToken) fail('Synthetic login role mismatch');
      sessions[role] = login;
    }
    const branchId = sessions.principal.user.branchId;
    if (!branchId || ['teacher', 'student'].some(role => sessions[role].user.branchId !== branchId)) {
      fail('Synthetic accounts do not share the same Branch');
    }
    const periods = (await request('/academic-setup/periods', 'principal')).data;
    if (!/^Synthetic School /i.test(periods.branchName) || !periods.current || !/^Synthetic /i.test(periods.current.name)) {
      fail('An active synthetic school and academic period are required');
    }
    const contexts = (await request('/teacher/academic/contexts', 'teacher')).data;
    const matching = contexts.filter(c => [c.className, c.sectionName, c.subjectName].every(n => /^Synthetic /i.test(n)));
    if (matching.length !== 1) fail('Exactly one synthetic Teacher assignment is required');
    const scope = matching[0];
    const oid = value => new mongoose.Types.ObjectId(value);
    const studentUser = oid(sessions.student.user.id);
    const student = await db.collection('students').findOne({userId: studentUser, branchId: oid(branchId)});
    if (!student) fail('Synthetic Student profile is unavailable');
    const enrollment = await db.collection('studentenrollments').findOne({studentId: student._id,
      branchId: oid(branchId), classId: oid(scope.classId), sectionId: oid(scope.sectionId), status: 'active'});
    if (!enrollment) fail('Synthetic Student needs a current enrollment in the assigned class');
    const roster = await db.collection('studentenrollments').find({branchId: oid(branchId), classId: oid(scope.classId),
      sectionId: oid(scope.sectionId), status: 'active'}).toArray();
    if (roster.length !== 1 || String(roster[0].studentId) !== String(student._id)) {
      fail('Synthetic acceptance requires an isolated single-Student roster');
    }
    process.env.PRINCIPAL_APPROVAL_AUTHORITY = JSON.stringify({[sessions.principal.user.id]: {
      branchId, types: ['lesson_plan', 'result'],
    }});
    const get = async (path, role) => (await request(path, role)).data;
    const post = async (path, role, body) => (await request(path, role, body)).data;
    const op = name => `${tag}_${name}`;
    const tuple = {classId: scope.classId, sectionId: scope.sectionId, subjectId: scope.subjectId};
    const dateParts = today();
    const date = `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
    const priorPlan = await db.collection('lessonplans').findOne({branchId: oid(branchId),
      teacherId: oid(sessions.teacher.user.id), createOperationId: op('lesson')});
    if (priorPlan?.occurrence?.date && priorPlan.occurrence.date !== date) {
      fail('Existing synthetic fixture belongs to an earlier school date; preserve it and review before creating another schedule');
    }
    const period = periods.current;
    if (date < period.startDate || date >= period.endDate) fail('Academic period does not cover today');
    const branch = oid(branchId), classId = oid(scope.classId), subjectId = oid(scope.subjectId);
    const teacherId = oid(sessions.teacher.user.id);
    // Read-only lookups allow resumption after an interrupted run. Never adopt
    // unrelated records or overwrite earlier submissions.
    const owned = async (collection, filter) => db.collection(collection).findOne({branchId: branch, ...filter});
    const rooms = (await get('/academic-setup/rooms', 'principal')).items;
    let room = rooms.find(r => r.name === tag);
    if (!room) room = await post('/academic-setup/rooms', 'principal', {name: tag, code: 'HIRA-MVP-A1', category: 'classroom'});
    const versions = await get('/timetables/versions', 'principal');
    let version;
    // A timetable is Branch-wide. Reuse an existing matching approved period;
    // never replace or retire a schedule belonging to other users.
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const existingVersion = await db.collection('timetableversions').findOne({branchId: branch,
      status: 'approved', effectiveFrom: {$lte: date}, effectiveUntil: {$gt: date}});
    if (existingVersion) {
      const slot = await owned('timetableperiods', {timetableVersionId: existingVersion._id,
        teacherId, classId, sectionId: oid(scope.sectionId), subjectId, dayOfWeek: weekday});
      if (!slot) fail('An existing approved timetable has no matching synthetic slot; review before changing it');
      version = existingVersion;
    } else {
      const draft = await owned('timetableversions', {status: 'draft', effectiveFrom: date});
      if (draft) fail('An existing timetable draft requires review before approval');
      const created = await post('/timetables/versions', 'principal', {versionNumber: versions.nextVersionNumber,
        effectiveFrom: date, effectiveUntil: day(date, 30) < period.endDate ? day(date, 30) : period.endDate, periods: [{...tuple,
          teacherId: String(teacherId), dayOfWeek: weekday, startTime: '09:00', endTime: '09:40', roomId: room.id}]});
      await post(`/timetables/versions/${created.versionId}/approve`, 'principal', {});
      version = {_id: oid(created.versionId)};
    }
    const slot = await owned('timetableperiods', {timetableVersionId: version._id, teacherId,
      classId, sectionId: oid(scope.sectionId), subjectId, dayOfWeek: weekday});
    if (!slot) fail('Synthetic timetable period is unavailable');
    const attendance = await get(`/teacher/attendance/occurrences/${slot._id}?date=${date}`, 'teacher');
    if (attendance.state !== 'submitted') {
      await post(`/teacher/attendance/sessions/${attendance.sessionId}/submit`, 'teacher', {
        revision: attendance.revision, rosterVersion: attendance.rosterVersion,
        clientOperationId: op('attendance'), marks: attendance.students.map(s => ({studentId: s.studentId, status: 'present'})),
      });
    }
    console.log('[synthetic] Timetable and attendance available.');

    let syllabus = await owned('syllabuses', {classId, subjectId, title: tag});
    if (!syllabus) {
      const existing = await owned('syllabuses', {classId, subjectId, status: 'published'});
      if (existing) fail('Synthetic class already has a published syllabus; review before replacing it');
      const created = await post('/syllabuses', 'super_admin', {classId: scope.classId, subjectId: scope.subjectId,
        version: 1, title: tag, units: [{title: 'Numbers', topics: [{title: 'Integers', outcomes: ['Compare integers']}]}]});
      syllabus = {_id: oid(created.syllabusId), revision: created.revision, status: created.status};
    }
    if (syllabus.status === 'draft') {
      await post(`/syllabuses/${syllabus._id}/publish`, 'super_admin', {revision: syllabus.revision});
    }
    const context = await get('/teacher/academic/context?' + new URLSearchParams(tuple), 'teacher');
    if (context.syllabus?.title !== tag) fail('The active syllabus is not the synthetic acceptance syllabus');
    syllabus = context.syllabus;
    const unit = syllabus.units[0], topic = unit.topics[0];
    let plan = await owned('lessonplans', {teacherId, classId, sectionId: oid(scope.sectionId), subjectId, createOperationId: op('lesson')});
    if (!plan) {
      const created = await post('/teacher/academic/lessons', 'teacher', {...tuple, syllabusId: syllabus.syllabusId,
        unitId: unit.unitId, topicIds: [topic.topicId], teachingDate: date, objectives: 'Compare integers',
        teachingActivities: 'Practice comparing integers', resources: '', notes: '', clientOperationId: op('lesson'),
        occurrence: {periodId: String(slot._id), timetableVersionId: String(version._id), date}});
      plan = {_id: oid(created.lessonPlanId), revision: created.revision, state: created.state};
    }
    if (plan.state === 'draft') {
      const submitted = await post(`/teacher/academic/lessons/${plan._id}/submit`, 'teacher', {
        revision: plan.revision, clientOperationId: op('lesson_submit')});
      plan = {_id: plan._id, revision: submitted.revision, state: submitted.state, approvalRequestId: submitted.approvalRequestId};
    }
    if (plan.state === 'submitted') {
      await post(`/principal/academic-review/${plan.approvalRequestId}/decision`, 'principal', {
        action: 'approved', revision: plan.revision, reviewNote: 'Synthetic acceptance review', clientOperationId: op('lesson_review')});
    } else if (plan.state !== 'approved') fail('Synthetic lesson requires review');
    console.log('[synthetic] Published syllabus and approved lesson available.');

    const delivery = await get(`/teacher/academic/lessons/${plan._id}/delivery-context`, 'teacher');
    if (!delivery.delivery) {
      await post(`/teacher/academic/lessons/${plan._id}/deliveries`, 'teacher', {
        lessonPlanRevision: delivery.lesson.approvedRevision, revision: 0, clientOperationId: op('delivery'),
        deliveryStatus: 'delivered', actualTeachingDate: date,
        topics: [{topicId: topic.topicId, state: 'completed', evidence: 'Synthetic comparison exercise completed'}],
      });
    }

    const common = {lessonPlanId: String(plan._id), topicIds: [topic.topicId]};
    const work = {};
    for (const type of ['homework', 'quiz']) {
      let row = await owned(type === 'homework' ? 'homeworks' : 'quizzes', {teacherId, createOperationId: op(type)});
      if (!row) {
        const body = type === 'homework' ? {dueAt: day(date, 3)} : {availableFrom: date, availableUntil: day(date, 2),
          attemptLimit: 1, timeLimitMinutes: 20, shuffleQuestions: false, questions: [{questionId: 'q1', type: 'true_false',
            text: 'Zero is positive.', correctBoolean: false}]};
        const created = await post(`/teacher/academic-work/${type}`, 'teacher', {...common, ...body,
          title: `${tag} ${type}`, instructions: 'Complete the synthetic integer exercise.', clientOperationId: op(type)});
        row = {_id: oid(created[`${type}Id`]), revision: created.revision, status: created.status};
      }
      if (row.status === 'draft') {
        await post(`/teacher/academic-work/${type}/${row._id}/publish`, 'teacher', {revision: row.revision, clientOperationId: op(`${type}_publish`)});
      } else if (row.status !== 'published') fail('Synthetic work requires review');
      work[type] = String(row._id);
    }
    console.log('[synthetic] Published homework and quiz available.');
    // Reuse only evidence belonging to this exact Student and work.
    let submission = await owned('homeworksubmissions', {homeworkId: oid(work.homework), studentId: student._id});
    if (!submission) {
      const created = await post(`/student/evidence/homework/${work.homework}/submit`, 'student', {
        content: 'Synthetic answer: -2 is less than 2.', clientOperationId: op('homework_submit')});
      submission = {_id: oid(created.submissionId)};
    }
    const attempt = await post(`/student/evidence/quiz/${work.quiz}/attempts/start`, 'student', {clientOperationId: op('quiz_start')});
    if (attempt.state !== 'submitted' && attempt.status !== 'submitted') {
      await post(`/student/evidence/quiz/${work.quiz}/attempts/${attempt.attemptId}/submit`, 'student', {
        revision: attempt.revision, answers: [{questionId: 'q1', booleanAnswer: false}], clientOperationId: op('quiz_submit')});
    }
    const evidenceId = String(submission._id);
    let review = await owned('teacherreviews', {targetType: 'homework_submission', evidenceId: oid(evidenceId)});
    if (!review) {
      await post(`/teacher/reviews/homework_submission/${evidenceId}`, 'teacher', {action: 'save_draft', revision: 0,
        criteria: [{criterionId: 'quality', title: 'Quality', description: 'Correct comparison', maxScore: 10}],
        scores: [{criterionId: 'quality', score: 9}], feedback: 'Synthetic feedback', clientOperationId: op('review_draft')});
      review = await owned('teacherreviews', {targetType: 'homework_submission', evidenceId: oid(evidenceId)});
    }
    if (review.state === 'review_draft') {
      await post(`/teacher/reviews/homework_submission/${evidenceId}`, 'teacher', {action: 'finalize', revision: review.revision,
        scores: [{criterionId: 'quality', score: 9}], feedback: 'Synthetic feedback', clientOperationId: op('review_finalize')});
    }
    let result = await owned('academicresults', {sourceEvidenceId: submission._id, teacherId});
    if (!result) {
      const created = await post('/teacher/results', 'teacher', {targetType: 'homework_submission', evidenceId,
        awardedMarks: 9, clientOperationId: op('result_create')});
      result = {_id: oid(created.resultId), recordRevision: created.recordRevision, status: created.status};
    }
    if (result.status === 'draft') {
      await post(`/teacher/results/${result._id}`, 'teacher', {action: 'submit', recordRevision: result.recordRevision,
        clientOperationId: op('result_submit')});
      result = await owned('academicresults', {_id: result._id});
    }
    if (result.status === 'submitted_for_moderation' || result.status === 'resubmitted_for_moderation') {
      await post(`/principal/results/${result.approvalRequestId}/moderate`, 'principal', {action: 'approve',
        recordRevision: result.recordRevision, clientOperationId: op('result_approve')});
      result = await owned('academicresults', {_id: result._id});
    }
    if (result.status === 'moderated_approved') {
      await post(`/principal/results/${result.approvalRequestId}/publish`, 'principal', {
        recordRevision: result.recordRevision, clientOperationId: op('result_publish')});
    }
    const published = await get('/student/results', 'student');
    if (!published.items.some(item => item.resultId === String(result._id))) fail('Published Student result was not visible');
    console.log('[synthetic] Student submissions, Teacher review and Principal-published result verified.');
  } finally {
    if (server) {
      for (const role of Object.keys(sessions)) {
        try {
          await fetch(`http://127.0.0.1:${server.address().port}/api/auth/logout`, {method: 'POST',
            headers: {Authorization: `Bearer ${sessions[role].accessToken}`}, redirect: 'error'});
        } catch { /* Session expires normally if logout is unavailable. */ }
      }
      await new Promise(resolveClose => server.close(resolveClose));
    }
    await mongoose.disconnect();
  }
}
main().catch(error => {
  // Only errors generated above are safe to print. Driver errors can contain URIs.
  const safe = /^(Usage:|Credential |Only existing |Local replica|Synthetic |An active |Exactly one |Academic period|An existing |Synthetic timetable|The active |Published Student|GET |POST )/;
  console.error('[synthetic] ' + (safe.test(error.message) ? error.message : 'Preparation failed; inspect the canonical API prerequisites.'));
  process.exitCode = 1;
});
