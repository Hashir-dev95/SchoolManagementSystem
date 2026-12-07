import { AcademicPeriod } from '../src/models/academicPeriod';
import { addScheduleDays } from '../src/services/school-date.service';
import assert from 'node:assert/strict';
import { before, beforeEach, afterEach, test, mock } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Session from '../src/models/session';
import {
  ParentLeaveApplication,
  ensureParentLeaveApplicationIndexes,
} from '../src/models/parentLeaveApplication';
import {
  ProtectedEvidence,
  ensureProtectedEvidenceIndexes,
} from '../src/models/protectedEvidence';
import {
  ensureParentLeaveMedicalIndexes,
  ParentLeaveMedicalEvidence,
} from '../src/models/parentLeaveMedicalEvidence';
import { ParentStudentLink } from '../src/models/parentStudentLink';
import { Notification } from '../src/models/notification';
import { createProtectedEvidenceService } from '../src/services/protected-evidence.service';
import { createPrivateFilesystemEvidenceStorage } from '../src/services/protected-evidence-storage';
import {
  associateLeaveMedical,
  readLeaveMedical,
  uploadLeaveMedical,
  inspectLeaveMedical,
} from '../src/services/parent-leave-medical.service';
import { generateAccessToken } from '../src/services/jwt.service';
import { registerSession } from '../src/services/session.service';
import { state, parentState, oid } from './helpers/parent-workspace.fixture';
import { apiHttp } from './helpers/student-workspace.fixture';
const root = () =>
  '/parent/me/children/' + state.student._id + '/leave-applications';
const identity = () => ({
  userId: String(parentState.parent._id),
  role: 'parent' as const,
});
const pdf = Buffer.from('%PDF-1.7\nSynthetic medical evidence only\n%%EOF\n');
let directory: string,
  runtime: ReturnType<typeof createProtectedEvidenceService>,
  principalToken: string;
const keys = [
  'NODE_ENV',
  'PARENT_LEAVE_ROUTING_POLICY',
  'PRINCIPAL_APPROVAL_AUTHORITY',
  'PARENT_LEAVE_EVIDENCE_RETENTION_POLICY_REF',
  'PARENT_LEAVE_EVIDENCE_RETENTION_DAYS',
] as const;
const originals = keys.map(key => process.env[key]);
before(async () => {
  await ensureParentLeaveApplicationIndexes();
  await ensureParentLeaveMedicalIndexes();
  await ensureProtectedEvidenceIndexes();
  await Notification.createIndexes();
});
beforeEach(async () => {
  await AcademicPeriod.updateOne(
    { _id: state.period._id },
    {
      startDate: addScheduleDays(state.today, -30),
      endDate: addScheduleDays(state.today, 30),
    },
  );
  process.env.NODE_ENV = 'test';
  directory = await mkdtemp(path.join(tmpdir(), 'leave-medical-test-'));
  runtime = createProtectedEvidenceService({
    storage: await createPrivateFilesystemEvidenceStorage(directory),
    maxBytes: 10000000,
    scanner: {
      scan: async input => ({
        result: 'clean',
        scannerId: 'synthetic-test-only',
        sha256: input.sha256,
      }),
    },
  });
  process.env.PARENT_LEAVE_ROUTING_POLICY = JSON.stringify({
    policy: 'shared_branch_principal',
    enabled: true,
    version: 1,
    branchIds: [String(state.branch._id)],
  });
  process.env.PRINCIPAL_APPROVAL_AUTHORITY = JSON.stringify({
    [String(parentState.verifier._id)]: {
      branchId: String(state.branch._id),
      types: ['leave'],
    },
  });
  process.env.PARENT_LEAVE_EVIDENCE_RETENTION_POLICY_REF = 'synthetic.medical';
  process.env.PARENT_LEAVE_EVIDENCE_RETENTION_DAYS = '30';
  principalToken = generateAccessToken(
    String(parentState.verifier._id),
    'principal',
  );
  await registerSession(
    String(parentState.verifier._id),
    principalToken,
    'principal',
  );
});
afterEach(async () => {
  mock.restoreAll();
  await rm(directory, { recursive: true, force: true });
  keys.forEach((key, i) => {
    if (originals[i] === undefined) delete process.env[key];
    else process.env[key] = originals[i];
  });
});
async function draft() {
  const r = await apiHttp(root(), parentState.token, {
    clientOperationId: String(oid()),
    leaveType: 'Leave',
    startDate: state.today,
    endDate: state.today,
    reason: 'Synthetic private reason',
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return String(r.json.data.applicationId);
}
async function upload(id: string, operation = 'medical-upload-operation-001') {
  return uploadLeaveMedical(
    identity(),
    parentState.token,
    String(state.student._id),
    id,
    pdf,
    'application/pdf',
    operation,
    runtime,
  );
}
async function attach(id: string, evidenceId: string) {
  return associateLeaveMedical(
    identity(),
    parentState.token,
    String(state.student._id),
    id,
    {
      evidenceId,
      expectedRevision: 0,
      applicationRevision: 0,
      clientOperationId: 'medical-association-0001',
    },
  );
}
async function submit(id: string) {
  const r = await apiHttp(root() + '/' + id + '/submit', parentState.token, {
    revision: 0,
    clientOperationId: String(oid()),
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return String(r.json.data.approvalRequestId);
}
test('authorized medical upload replays valid content and association is revisioned and idempotent', async () => {
  const id = await draft(),
    first = await upload(id),
    second = await upload(id);
  assert.equal(first.evidenceId, second.evidenceId);
  assert.equal(first.domain, 'parent_leave');
  assert.equal(first.status, 'available');
  assert.equal(await ProtectedEvidence.countDocuments(), 1);
  assert.equal((await attach(id, first.evidenceId)).revision, 1);
  assert.equal((await attach(id, first.evidenceId)).revision, 1);
  const page = await readLeaveMedical(
    identity(),
    parentState.token,
    String(state.student._id),
    id,
  );
  assert.equal(page.items.length, 1);
  assert.equal(JSON.stringify(page).includes('digest'), false);
  const selected = await ParentLeaveMedicalEvidence.findOne({
    applicationId: id,
  }).orFail();
  assert.throws(() => selected.save(), /authorized leave service/);
});
test('production upload remains 503 and ordinary leave submission remains independent', async () => {
  const id = await draft();
  await assert.rejects(
    uploadLeaveMedical(
      identity(),
      parentState.token,
      String(state.student._id),
      id,
      pdf,
      'application/pdf',
      'medical-upload-unconfigured',
    ),
    { status: 503 },
  );
  await submit(id);
});
test('foreign Parent, Student, application and revoked relationship never authorize medical operations', async () => {
  const id = await draft(),
    evidence = await upload(id);
  await assert.rejects(
    associateLeaveMedical(
      { userId: String(parentState.otherParent._id), role: 'parent' },
      parentState.otherToken,
      String(state.student._id),
      id,
      {
        evidenceId: evidence.evidenceId,
        expectedRevision: 0,
        applicationRevision: 0,
        clientOperationId: 'foreign-operation-0001',
      },
    ),
  );
  await assert.rejects(
    readLeaveMedical(identity(), parentState.token, String(oid()), id),
  );
  await assert.rejects(attach(String(oid()), evidence.evidenceId));
  await ParentStudentLink.updateOne(
    { _id: parentState.link._id },
    { $set: { status: 'revoked' } },
  );
  await assert.rejects(attach(id, evidence.evidenceId));
  assert.equal(await ParentLeaveMedicalEvidence.countDocuments(), 0);
});
test('unavailable evidence and stale association revisions are rejected without accepting files', async () => {
  const id = await draft(),
    evidence = await upload(id);
  await ProtectedEvidence.collection.updateOne(
    { evidenceId: evidence.evidenceId },
    { $set: { status: 'quarantined', scanStatus: 'pending' } },
  );
  await assert.rejects(attach(id, evidence.evidenceId), { status: 404 });
  assert.equal(await ParentLeaveMedicalEvidence.countDocuments(), 0);
});
test('submitted medical references are frozen and decision notification is generic, deduplicated and concealed on revocation', async () => {
  const id = await draft(),
    evidence = await upload(id);
  await attach(id, evidence.evidenceId);
  await submit(id);
  const row = await ParentLeaveApplication.findById(id)
    .select('+submission')
    .orFail();
  assert.equal(
    row.submission?.medicalEvidence[0]?.evidenceId,
    evidence.evidenceId,
  );
  await assert.rejects(attach(id, evidence.evidenceId), { status: 409 });
  const approvalId = String(row.approvalRequestId);
  const body = {
    action: 'request_changes',
    applicationRevision: 1,
    approvalVersion: 0,
    clientOperationId: 'leave-decision-0001',
    decisionReason: 'Synthetic correction request',
  };
  for (let i = 0; i < 2; i++) {
    const r = await apiHttp(
      '/principal/parent-leave-reviews/' + approvalId + '/decisions',
      principalToken,
      body,
    );
    assert.equal(r.status, 200, JSON.stringify(r.json));
  }
  const notices = await Notification.find({
    sourceType: 'parent_leave_application',
  }).lean();
  assert.equal(notices.length, 1);
  assert.equal(notices[0]!.title, 'A leave request was updated');
  assert.equal(notices[0]!.body.includes('Synthetic'), false);
  const inbox = await apiHttp('/notifications/me', parentState.token);
  assert.equal(inbox.json.data.total, 1);
  await ParentStudentLink.updateOne(
    { _id: parentState.link._id },
    { $set: { status: 'revoked' } },
  );
  assert.equal(
    (await apiHttp('/notifications/me?limit=1&offset=0', parentState.token))
      .json.data.total,
    0,
  );
  assert.equal(
    (await apiHttp('/notifications/' + notices[0]!._id, parentState.token))
      .status,
    404,
  );
  assert.equal(
    (
      await apiHttp(
        '/notifications/' + notices[0]!._id + '/read',
        parentState.token,
        { clientOperationId: 'revoked-medical-notice-read' },
      )
    ).status,
    404,
  );
  assert.equal(await Notification.countDocuments(), 1);
});
test('unrelated reviewer cannot retrieve medical content and unconfigured runtime never exposes a public URL', async () => {
  const id = await draft(),
    evidence = await upload(id);
  await attach(id, evidence.evidenceId);
  await submit(id);
  const row = await ParentLeaveApplication.findById(id).orFail();
  await assert.rejects(
    inspectLeaveMedical(
      {
        actorId: String(parentState.otherParent._id),
        branchId: String(state.branch._id),
        token: parentState.otherToken,
      },
      String(row.approvalRequestId),
      evidence.evidenceId,
    ),
  );
  await assert.rejects(
    inspectLeaveMedical(
      {
        actorId: String(parentState.verifier._id),
        branchId: String(state.branch._id),
        token: principalToken,
      },
      String(row.approvalRequestId),
      evidence.evidenceId,
    ),
    { status: 503 },
  );
});
import { StudentEnrollment } from '../src/models/studentEnrollment';
import { ParentLeaveDecisionOperation } from '../src/models/parentLeaveDecisionOperation';
import ApprovalRequest from '../src/models/approvalRequest';
import { decideParentLeave } from '../src/services/parent-leave-review.service';
const reader = () => ({
  actorId: String(parentState.verifier._id),
  branchId: String(state.branch._id),
  token: principalToken,
});
async function decision(
  id: string,
  action: 'approve' | 'reject' | 'request_changes',
  revision = 1,
  version = 0,
  op = 'medical-review-operation-01',
) {
  const row = await ParentLeaveApplication.findById(id).orFail();
  return apiHttp(
    '/principal/parent-leave-reviews/' + row.approvalRequestId + '/decisions',
    principalToken,
    {
      action,
      applicationRevision: revision,
      approvalVersion: version,
      clientOperationId: op,
      ...(action === 'approve'
        ? {}
        : { decisionReason: 'Synthetic administrative reason' }),
    },
  );
}
test('Principal inspection returns exact private bytes only for an authorized frozen reference', async () => {
  const id = await draft(),
    e = await upload(id);
  await attach(id, e.evidenceId);
  await submit(id);
  const row = await ParentLeaveApplication.findById(id).orFail();
  const result = await inspectLeaveMedical(
    reader(),
    String(row.approvalRequestId),
    e.evidenceId,
    runtime,
  );
  assert.deepEqual(result.content, pdf);
  result.content.fill(0);
  await assert.rejects(
    inspectLeaveMedical(
      reader(),
      String(row.approvalRequestId),
      'f'.repeat(32),
      runtime,
    ),
    { status: 404 },
  );
  await Session.updateOne(
    { token: principalToken },
    { $set: { isRevoked: true } },
  );
  await assert.rejects(
    inspectLeaveMedical(
      reader(),
      String(row.approvalRequestId),
      e.evidenceId,
      runtime,
    ),
  );
});
test('valid conflicting upload replay, invalid content and association revision conflicts preserve originals', async () => {
  const id = await draft(),
    e = await upload(id);
  await assert.rejects(
    uploadLeaveMedical(
      identity(),
      parentState.token,
      String(state.student._id),
      id,
      Buffer.from('%PDF-1.7\nDifferent synthetic document\n%%EOF\n'),
      'application/pdf',
      'medical-upload-operation-001',
      runtime,
    ),
    { code: 'operation_conflict' },
  );
  await assert.rejects(
    uploadLeaveMedical(
      identity(),
      parentState.token,
      String(state.student._id),
      id,
      Buffer.from('not a supported document'),
      'application/pdf',
      'invalid-upload-operation-001',
      runtime,
    ),
    { code: 'unsupported_content' },
  );
  await attach(id, e.evidenceId);
  await assert.rejects(
    associateLeaveMedical(
      identity(),
      parentState.token,
      String(state.student._id),
      id,
      {
        evidenceId: e.evidenceId,
        expectedRevision: 0,
        applicationRevision: 0,
        clientOperationId: 'new-association-operation',
      },
    ),
    { status: 409 },
  );
  assert.equal(await ProtectedEvidence.countDocuments(), 1);
  assert.equal(
    (
      await readLeaveMedical(
        identity(),
        parentState.token,
        String(state.student._id),
        id,
      )
    ).revision,
    1,
  );
});
test('concurrent identical associations converge and conflicting receipt reuse is denied', async () => {
  const id = await draft(),
    e = await upload(id);
  await assert.rejects(
    associateLeaveMedical(
      identity(),
      parentState.token,
      String(state.student._id),
      id,
      {
        evidenceId: e.evidenceId,
        expectedRevision: 0,
        applicationRevision: 0,
        clientOperationId: 'invalid-action-association',
        action: ['associate'],
      },
    ),
    { status: 400 },
  );
  const results = await Promise.all([
    attach(id, e.evidenceId),
    attach(id, e.evidenceId),
  ]);
  assert.deepEqual(
    results.map(r => r.revision),
    [1, 1],
  );
  const row = await ParentLeaveMedicalEvidence.findOne({
    applicationId: id,
  }).orFail();
  assert.equal(row.references.length, 1);
  assert.equal(row.receipts.length, 1);
  await assert.rejects(
    associateLeaveMedical(
      identity(),
      parentState.token,
      String(state.student._id),
      id,
      {
        evidenceId: e.evidenceId,
        expectedRevision: 1,
        applicationRevision: 0,
        clientOperationId: 'medical-association-0001',
        action: 'remove',
      },
    ),
    { status: 409 },
  );
});
test('corrected resubmission preserves old medical snapshot while current cycle may remove optional evidence', async () => {
  const id = await draft(),
    e = await upload(id);
  await attach(id, e.evidenceId);
  await submit(id);
  assert.equal((await decision(id, 'request_changes')).status, 200);
  await associateLeaveMedical(
    identity(),
    parentState.token,
    String(state.student._id),
    id,
    {
      evidenceId: e.evidenceId,
      expectedRevision: 1,
      applicationRevision: 2,
      clientOperationId: 'remove-current-document-01',
      action: 'remove',
    },
  );
  const r = await apiHttp(root() + '/' + id + '/resubmit', parentState.token, {
    leaveType: 'Revised Leave',
    startDate: state.today,
    endDate: state.today,
    reason: 'Synthetic corrected leave',
    applicationRevision: 2,
    approvalVersion: 1,
    clientOperationId: 'medical-resubmission-001',
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const row = await ParentLeaveApplication.findById(id)
    .select('+submission +priorSubmissions')
    .orFail();
  assert.equal(row.submission?.medicalEvidence.length, 0);
  assert.equal(
    row.priorSubmissions?.[0]?.medicalEvidence[0]?.evidenceId,
    e.evidenceId,
  );
  row.set('priorSubmissions.0.medicalEvidence', []);
  await assert.rejects(row.save());
  assert.equal(
    (
      await ParentLeaveApplication.findById(id)
        .select('+priorSubmissions')
        .orFail()
    ).priorSubmissions?.[0]?.medicalEvidence.length,
    1,
  );
  assert.equal(
    (await decision(id, 'reject', 3, 2, 'second-medical-decision-01')).status,
    200,
  );
  assert.equal(await Notification.countDocuments(), 2);
});
for (const action of ['approve', 'reject', 'request_changes'] as const)
  test(
    action +
      ' produces one original-requester notice and no unrelated guardian notice',
    async () => {
      const id = await draft();
      await submit(id);
      const results = await Promise.all([
        decision(id, action),
        decision(id, action),
      ]);
      for (const r of results)
        assert.equal(r.status, 200, JSON.stringify(r.json));
      const notices = await Notification.find().lean();
      assert.equal(notices.length, 1);
      assert.equal(
        String(notices[0]!.recipientUserId),
        String(parentState.parent._id),
      );
      assert.equal(
        notices[0]!.eventType,
        action === 'approve'
          ? 'approved'
          : action === 'reject'
          ? 'rejected'
          : 'changes_requested',
      );
      assert.doesNotMatch(
        JSON.stringify(notices),
        /Synthetic private|Synthetic administrative|medicalEvidence|digest|storageKey/,
      );
      assert.equal(
        (await apiHttp('/notifications/me', parentState.otherToken)).json.data
          .total,
        0,
      );
    },
  );
test('notification persistence failure rolls back decision, approval, receipt and notification atomically', async () => {
  const id = await draft();
  await submit(id);
  mock.method(Notification.collection, 'insertOne', async () => {
    throw new Error('synthetic notification persistence outage');
  });
  assert.equal((await decision(id, 'request_changes')).status, 500);
  const row = await ParentLeaveApplication.findById(id).orFail();
  assert.equal(row.state, 'pending');
  assert.equal(row.revision, 1);
  assert.equal(
    (await ApprovalRequest.findById(row.approvalRequestId).orFail()).status,
    'pending',
  );
  assert.equal(await ParentLeaveDecisionOperation.countDocuments(), 0);
  assert.equal(await Notification.countDocuments(), 0);
});
test('failure after notification write rolls back the notice with all linked state', async () => {
  const id = await draft();
  await submit(id);
  const row = await ParentLeaveApplication.findById(id).orFail();
  const original = Notification.prototype.save;
  mock.method(
    Notification.prototype,
    'save',
    async function (
      this: InstanceType<typeof Notification>,
      ...args: Parameters<typeof original>
    ) {
      const result = await original.apply(this, args);
      process.env.PARENT_LEAVE_ROUTING_POLICY = '{}';
      return result;
    },
  );
  await assert.rejects(
    decideParentLeave(reader(), String(row.approvalRequestId), {
      action: 'request_changes',
      applicationRevision: 1,
      approvalVersion: 0,
      clientOperationId: 'rollback-after-notice-001',
      decisionReason: 'Synthetic changes',
    }),
  );
  assert.equal(await Notification.countDocuments(), 0);
  assert.equal(
    (await ParentLeaveApplication.findById(id).orFail()).state,
    'pending',
  );
});
test('replaced enrollment and foreign Branch conceal medical metadata and generated inbox totals', async () => {
  const id = await draft(),
    e = await upload(id);
  await attach(id, e.evidenceId);
  await submit(id);
  assert.equal((await decision(id, 'request_changes')).status, 200);
  const row = await ParentLeaveApplication.findById(id).orFail();
  await StudentEnrollment.collection.updateOne(
    { _id: row.enrollmentId },
    { $set: { status: 'transferred' } },
  );
  await assert.rejects(
    readLeaveMedical(
      identity(),
      parentState.token,
      String(state.student._id),
      id,
    ),
  );
  const list = await apiHttp(
    '/notifications/me?limit=1&offset=0',
    parentState.token,
  );
  assert.equal(list.json.data.total, 0);
  assert.equal(list.json.data.unread, 0);
  await assert.rejects(
    inspectLeaveMedical(
      { ...reader(), branchId: String(state.foreign._id) },
      String(row.approvalRequestId),
      e.evidenceId,
      runtime,
    ),
  );
});

test('actor revocation during scanning cannot finish an authorized medical upload', async () => {
  const id = await draft();
  const isolated = createProtectedEvidenceService({
    storage: await createPrivateFilesystemEvidenceStorage(directory),
    maxBytes: 10000000,
    scanner: {
      scan: async input => {
        await ParentStudentLink.updateOne(
          { _id: parentState.link._id },
          { $set: { status: 'revoked' } },
        );
        return {
          result: 'clean',
          scannerId: 'synthetic-test-only',
          sha256: input.sha256,
        };
      },
    },
  });
  await assert.rejects(
    uploadLeaveMedical(
      identity(),
      parentState.token,
      String(state.student._id),
      id,
      pdf,
      'application/pdf',
      'revocation-upload-operation',
      isolated,
    ),
    { code: 'unauthorized' },
  );
  assert.equal(await ParentLeaveMedicalEvidence.countDocuments(), 0);
  assert.equal(
    await ProtectedEvidence.countDocuments({ status: 'available' }),
    0,
  );
});
test('authority revoked during private evidence reading prevents medical delivery', async () => {
  const id = await draft(),
    e = await upload(id);
  await attach(id, e.evidenceId);
  await submit(id);
  const row = await ParentLeaveApplication.findById(id).orFail();
  const original = runtime.readAvailable;
  const delayed = {
    ...runtime,
    readAvailable: async (...args: Parameters<typeof original>) => {
      const result = await original(...args);
      await Session.updateOne(
        { token: principalToken },
        { $set: { isRevoked: true } },
      );
      return result;
    },
  };
  await assert.rejects(
    inspectLeaveMedical(
      reader(),
      String(row.approvalRequestId),
      e.evidenceId,
      delayed,
    ),
  );
});
import app from '../src/app';
test('authenticated medical HTTP contracts enforce ownership, reviewer grants, parser limits and production 503', async () => {
  const id = await draft(),
    e = await upload(id);
  assert.equal(
    (await apiHttp(root() + '/' + id + '/medical', parentState.token)).status,
    200,
  );
  assert.equal((await apiHttp(root() + '/' + id + '/medical', '')).status, 401);
  assert.equal(
    (await apiHttp(root() + '/' + id + '/medical', parentState.otherToken))
      .status,
    404,
  );
  const association = await apiHttp(
    root() + '/' + id + '/medical/associations',
    parentState.token,
    {
      evidenceId: e.evidenceId,
      expectedRevision: 0,
      applicationRevision: 0,
      clientOperationId: 'http-medical-association',
    },
  );
  assert.equal(association.status, 200, JSON.stringify(association.json));
  await submit(id);
  const row = await ParentLeaveApplication.findById(id).orFail();
  const review =
    '/principal/parent-leave-reviews/' + row.approvalRequestId + '/medical';
  const listed = await apiHttp(review, principalToken);
  assert.equal(listed.status, 200, JSON.stringify(listed.json));
  assert.equal(listed.json.data.items[0].evidenceId, e.evidenceId);
  assert.doesNotMatch(JSON.stringify(listed.json), /digest|scanner|storageKey/);
  process.env.PRINCIPAL_APPROVAL_AUTHORITY = '{}';
  assert.equal((await apiHttp(review, principalToken)).status, 404);
  const draftId = await draft(),
    server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  try {
    const url =
        'http://127.0.0.1:' +
        (server.address() as { port: number }).port +
        '/api' +
        root() +
        '/' +
        draftId +
        '/medical',
      headers = {
        Authorization: 'Bearer ' + parentState.token,
        'Content-Type': 'application/pdf',
        'Idempotency-Key': 'http-unconfigured-operation',
      };
    const unavailable = await fetch(url, {
      method: 'POST',
      headers,
      body: pdf,
    });
    assert.equal(unavailable.status, 503);
    assert.doesNotMatch(await unavailable.text(), /stack|storageKey/);
    const oversized = await fetch(url, {
      method: 'POST',
      headers,
      body: Buffer.alloc(11 * 1024 * 1024),
    });
    assert.equal(oversized.status, 400);
    assert.deepEqual(await oversized.json(), {
      success: false,
      message: 'Invalid medical evidence request',
    });
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
