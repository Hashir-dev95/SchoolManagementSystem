import assert from 'node:assert/strict';
import { after, before, beforeEach, test, mock } from 'node:test';
import { createServer, type Server } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createPrivateFilesystemEvidenceStorage } from '../src/services/protected-evidence-storage';
import { createProtectedEvidenceService } from '../src/services/protected-evidence.service';
import Branch from '../src/models/branch';
import User from '../src/models/user';
import Session from '../src/models/session';
import Student from '../src/models/student';
import { StudentEnrollment } from '../src/models/studentEnrollment';
import { AcademicPeriod } from '../src/models/academicPeriod';
import SchoolClass from '../src/models/schoolClass';
import Section from '../src/models/section';
import { ParentStudentLink } from '../src/models/parentStudentLink';
import { StudentCustodyState } from '../src/models/gateFoundation';
import { PickupPerson, PickupAuthorization, PickupSubmission, PickupCustodyPolicy, pickupDigest } from '../src/models/pickupAuthorization';
import ApprovalRequest from '../src/models/approvalRequest';
import { ProtectedEvidence, ensureProtectedEvidenceIndexes } from '../src/models/protectedEvidence';
import {CustodyEvidenceAccessAudit, ensureCustodyEvidenceAccessAuditIndexes} from '../src/models/custodyEvidenceAccessAudit';
import type * as StudentCustodyRecordModels from '../src/models/studentCustodyRecord';
import type * as CollectorVerificationRecordModels from '../src/models/collectorVerificationRecord';
import { generateAccessToken } from '../src/services/jwt.service';
import { pickupFingerprint } from '../src/services/pickup-authorization.policy';
import { schoolDateTime } from '../src/services/school-date.service';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'synthetic-integration-only-secret';
let evidenceRoot = '';
let mobileEvidenceRoot = '';
let scannerBarrier: { signalStarted: () => void; wait: Promise<void> } | null = null;
let retrievalBarrier: {signalStarted: () => void; wait: Promise<void>} | null = null;

let replSet: MongoMemoryReplSet;
let server: Server;
let baseUrl = '';
let branch: mongoose.Types.ObjectId;
let parentId: mongoose.Types.ObjectId;
let principalId: mongoose.Types.ObjectId;
let studentId: mongoose.Types.ObjectId;
let enrollmentId: mongoose.Types.ObjectId;
let parentLinkId: mongoose.Types.ObjectId;
let authorizationId: mongoose.Types.ObjectId;
let pickupApprovalId: mongoose.Types.ObjectId;
let pickupPersonId: mongoose.Types.ObjectId;
let parentToken: string;
let principalToken: string;
let parentSessionId: mongoose.Types.ObjectId;
let periodId: mongoose.Types.ObjectId;
let classId: mongoose.Types.ObjectId;
let sectionId: mongoose.Types.ObjectId;
let ensureStudentCustodyRecordIndexes: typeof StudentCustodyRecordModels.ensureStudentCustodyRecordIndexes;
let ensureStudentCustodyVerificationIndexes: typeof import('../src/models/studentCustodyVerification').ensureStudentCustodyVerificationIndexes;
let StudentCustodyRecord: typeof StudentCustodyRecordModels.StudentCustodyRecord;
let StudentCustodyRecordEvent: typeof StudentCustodyRecordModels.StudentCustodyRecordEvent;
let StudentCustodyRecordEvidence: typeof StudentCustodyRecordModels.StudentCustodyRecordEvidence;
let StudentCustodyRecordOperation: typeof StudentCustodyRecordModels.StudentCustodyRecordOperation;
let ensureCollectorVerificationRecordIndexes: typeof CollectorVerificationRecordModels.ensureCollectorVerificationRecordIndexes;
let ensureCollectorIdentityVerificationIndexes: typeof import('../src/models/collectorIdentityVerification').ensureCollectorIdentityVerificationIndexes;
let CollectorVerificationRecord: typeof CollectorVerificationRecordModels.CollectorVerificationRecord;
let CollectorVerificationRecordEvent: typeof CollectorVerificationRecordModels.CollectorVerificationRecordEvent;
let CollectorVerificationRecordEvidence: typeof CollectorVerificationRecordModels.CollectorVerificationRecordEvidence;
let CollectorVerificationRecordOperation: typeof CollectorVerificationRecordModels.CollectorVerificationRecordOperation;
let mobileParentService: typeof import('../../src/services/parent/parentService').parentService;
let mobilePickupService: typeof import('../../src/services/parent/pickupAuthorizationService').pickupAuthorizationService;
let mobileCustodyService: typeof import('../../src/services/custody/custodyRecordService').custodyRecordService;
let mobileEvidencePath = '';
const oid = () => new mongoose.Types.ObjectId();
const operation = (prefix: string) => `${prefix}-${randomUUID()}`;
const pdf = Buffer.from('%PDF-1.7\nsynthetic private evidence\n%%EOF\n', 'ascii');

async function insert(model: { collection: { name: string } }, data: Record<string, unknown>) {
  const row = { _id: oid(), ...data };
  await mongoose.connection.db!.collection(model.collection.name).insertOne(row);
  return row as any;
}
async function identity(userId: mongoose.Types.ObjectId, role: string) {
  const token = generateAccessToken(String(userId), role as any);
  const session = await Session.create({ token, userId, role, isRevoked: false });
  return { token, sessionId: session._id };
}
async function call(token: string | undefined, method: string, route: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body) } : {}),
  });
  return { status: response.status, json: await response.json() as any };
}
const custodyBase = () => `/api/parent/me/children/${studentId}/custody-records`;
const collectorBase = () => `/api/parent/me/pickup-authorizations/${authorizationId}/collector-verification-records`;

before(async () => {
  evidenceRoot = await mkdtemp(path.join(tmpdir(), 'custody-http-'));
  mobileEvidenceRoot = await mkdtemp(path.join(tmpdir(), 'custody-mobile-http-'));
  mobileEvidencePath = path.join(mobileEvidenceRoot, 'synthetic-custody-evidence.pdf');
  await writeFile(mobileEvidencePath, pdf);
  const storage = await createPrivateFilesystemEvidenceStorage(evidenceRoot);
  const evidenceRuntime = createProtectedEvidenceService({
    storage: {...storage, async read(key, maxBytes) {const bytes = await storage.read(key, maxBytes); const barrier = retrievalBarrier;
      if (barrier) {barrier.signalStarted(); await barrier.wait;} return bytes;}}, maxBytes: 10_000_000,
    scanner: { async scan({ sha256 }) {
      const barrier = scannerBarrier;
      if (barrier) { barrier.signalStarted(); await barrier.wait; }
      return { result: 'clean' as const, scannerId: 'synthetic-test-only', sha256 };
    } },
  });
  mock.module(pathToFileURL(path.resolve(process.cwd(), 'src/services/protected-evidence-runtime.ts')), {
    exports: { protectedEvidenceRuntime: evidenceRuntime },
  });
  // The application API adapter, fetch client, Express routes, authorization,
  // MongoDB and evidence service remain real. These are the two host-only
  // mobile boundary shims: build-time API origin and native file transport.
  mock.module(pathToFileURL(path.resolve(process.cwd(), '../src/services/api/apiConfig.ts')), {
    exports: { getApiBaseUrl: () => `${baseUrl}/api` },
  });
  mock.module(pathToFileURL(path.resolve(process.cwd(), '../node_modules/react-native-blob-util/index.js')), {
    exports: {
      default: {
        config: () => ({
          fetch: (method: string, url: string, headers: Record<string, string>, body: { file: string }) => {
            const bytes = readFileSync(body.file);
            const request = fetch(url, { method, headers, body: new Uint8Array(bytes) }).then(response => ({
              ok: response.ok,
              status: response.status,
              json: () => response.json(),
            }));
            return Object.assign(request, {
              uploadProgress: (callback: (sent: number, total: number) => void) => {
                queueMicrotask(() => callback(bytes.byteLength, bytes.byteLength));
                return request;
              },
              cancel: async () => undefined,
            });
          },
        }),
      },
    },
  });
  // Install test storage before importing guarded models, because those
  // models load their fixed services during module initialization.
  const studentModels = await import('../src/models/studentCustodyRecord');
  ensureStudentCustodyRecordIndexes = studentModels.ensureStudentCustodyRecordIndexes;
  StudentCustodyRecord = studentModels.StudentCustodyRecord;
  StudentCustodyRecordEvent = studentModels.StudentCustodyRecordEvent;
  StudentCustodyRecordEvidence = studentModels.StudentCustodyRecordEvidence;
  StudentCustodyRecordOperation = studentModels.StudentCustodyRecordOperation;
  const collectorModels = await import('../src/models/collectorVerificationRecord');
  ensureCollectorVerificationRecordIndexes = collectorModels.ensureCollectorVerificationRecordIndexes;
  CollectorVerificationRecord = collectorModels.CollectorVerificationRecord;
  CollectorVerificationRecordEvent = collectorModels.CollectorVerificationRecordEvent;
  CollectorVerificationRecordEvidence = collectorModels.CollectorVerificationRecordEvidence;
  CollectorVerificationRecordOperation = collectorModels.CollectorVerificationRecordOperation;
  const verificationModels = await import('../src/models/studentCustodyVerification');
  ensureStudentCustodyVerificationIndexes = verificationModels.ensureStudentCustodyVerificationIndexes;
  const collectorIdentityModels = await import('../src/models/collectorIdentityVerification');
  ensureCollectorIdentityVerificationIndexes = collectorIdentityModels.ensureCollectorIdentityVerificationIndexes;
  const verifierModels = await import('../src/models/custodyVerifierGrant');
  const { default: app } = await import('../src/app');
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri(), { dbName: 'custody_record_http_integration', autoIndex: false });
  await Promise.all([
    ensureProtectedEvidenceIndexes(), ensureStudentCustodyRecordIndexes(), ensureStudentCustodyVerificationIndexes(), verifierModels.ensureCustodyVerifierIndexes(), ensureCollectorVerificationRecordIndexes(), ensureCollectorIdentityVerificationIndexes(), ensureCustodyEvidenceAccessAuditIndexes(),
  ]);
  await new Promise<void>(resolve => { server = createServer(app).listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test HTTP server did not bind');
  baseUrl = `http://127.0.0.1:${address.port}`;
  const mobileServices = await Promise.all([
    import('../../src/services/parent/parentService'),
    import('../../src/services/parent/pickupAuthorizationService'),
    import('../../src/services/custody/custodyRecordService'),
  ]);
  mobileParentService = mobileServices[0].parentService;
  mobilePickupService = mobileServices[1].pickupAuthorizationService;
  mobileCustodyService = mobileServices[2].custodyRecordService;
});

beforeEach(async () => {
  scannerBarrier = null;
  retrievalBarrier = null;
  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON = '[]';
  process.env.CUSTODY_EVIDENCE_RETENTION_POLICY_REF = 'retention.synthetic-test.v1';
  process.env.CUSTODY_EVIDENCE_RETENTION_DAYS = '365';
  process.env.CUSTODY_EVIDENCE_ACCESS_AUDIT_RETENTION_DAYS = '365';
  delete process.env.CUSTODY_EVIDENCE_INSPECTION_AUTHORITY_JSON;
  delete process.env.PICKUP_AUTHORIZATION_ROUTING_POLICY;
  delete process.env.PRINCIPAL_APPROVAL_AUTHORITY;
  for (const collection of await mongoose.connection.db!.collections()) await collection.deleteMany({});
  const branchDoc = await insert(Branch, { name: 'Synthetic review branch', code: `B${randomUUID().slice(0, 6).toUpperCase()}`, address: 'Synthetic', city: 'Synthetic', isActive: true }); branch = branchDoc._id;
  const parent = await insert(User, { fullName: 'Synthetic parent', email: `${randomUUID()}@example.invalid`, password: 'test-only', role: 'parent', branchId: branch, isActive: true }); parentId = parent._id;
  const principal = await insert(User, { fullName: 'Synthetic reviewer', email: `${randomUUID()}@example.invalid`, password: 'test-only', role: 'principal', branchId: branch, isActive: true }); principalId = principal._id;
  const p = await insert(AcademicPeriod, { branchId: branch, name: 'Test period', code: `P${randomUUID().slice(0, 5)}`, startDate: '2026-01-01', endDate: '2026-12-31', status: 'active', createdBy: principalId, updatedBy: principalId }); periodId = p._id;
  const c = await insert(SchoolClass, { branchId: branch, academicPeriodId: periodId, name: 'Test class', code: `C${randomUUID().slice(0, 5)}`, academicYear: '2026', isActive: true }); classId = c._id;
  const s = await insert(Section, { branchId: branch, classId, name: 'Test section', code: `S${randomUUID().slice(0, 5)}`, isActive: true }); sectionId = s._id;
  const studentUser = await insert(User, { fullName: 'Synthetic student', email: `${randomUUID()}@example.invalid`, password: 'test-only', role: 'student', branchId: branch, isActive: true });
  const student = await insert(Student, { userId: studentUser._id, branchId: branch, classId, sectionId, admissionNumber: `A${randomUUID().slice(0, 8)}`, isActive: true }); studentId = student._id;
  const enrollment = await StudentEnrollment.create({ studentId, branchId: branch, academicPeriodId: periodId, classId, sectionId, status: 'active', effectiveFrom: new Date(Date.now() - 60_000), reason: 'Synthetic test enrollment', createdBy: principalId, updatedBy: principalId }); enrollmentId = enrollment._id;
  const link = await insert(ParentStudentLink, { parentUserId: parentId, studentId, branchId: branch, relationship: 'guardian', status: 'verified', isActive: true, createdBy: principalId, verifiedBy: principalId, verifiedAt: new Date(Date.now() - 1000) }); parentLinkId = link._id;
  const parentIdentity = await identity(parentId, 'parent'); parentToken = parentIdentity.token; parentSessionId = parentIdentity.sessionId;
  principalToken = (await identity(principalId, 'principal')).token;

  const payload = { fullName: 'Synthetic collector', relationship: 'guardian', phone: '+15551234567', validFromDate: '2026-01-01', validUntilDate: '2026-12-31', notes: '' };
  const submittedFingerprint = pickupFingerprint(studentId, payload);
  const proposalCreatedAt = new Date(Date.now() - 4000);
  const proposalSubmittedAt = new Date(Date.now() - 1000);
  const policy = await insert(PickupCustodyPolicy, { branchId: branch, revision: 1, status: 'unconfigured', activationEnabled: false });
  const person = await insert(PickupPerson, {
    requesterId: parentId, parentStudentLinkId: parentLinkId, studentId, branchId: branch, enrollmentId,
    academicPeriodId: periodId, classId, sectionId, ...payload, verificationState: 'proposed', revision: 0,
    history: [{ action: 'created', revision: 0, actorId: parentId, at: new Date(Date.now() - 2000), fingerprint: pickupDigest([payload.fullName, payload.relationship, payload.phone]) }],
  }); pickupPersonId = person._id;
  authorizationId = oid(); const approvalId = oid(); pickupApprovalId = approvalId; const submissionId = oid();
  await insert(PickupAuthorization, {
    _id: authorizationId, studentId, branchId: branch, requesterId: parentId, parentStudentLinkId: parentLinkId,
    enrollmentId, academicPeriodId: periodId, classId, sectionId, pickupPersonId, policyId: policy._id, policyRevision: 1,
    validFromDate: payload.validFromDate, validUntilDate: payload.validUntilDate, notes: '', state: 'pending', revision: 1,
    approvalRequestId: approvalId, submissionId, cycle: 1, operationalStatus: 'inactive',
    history: [
      { action: 'created', revision: 0, actorId: parentId, at: proposalCreatedAt, fingerprint: '0'.repeat(64) },
      { action: 'submitted', revision: 1, actorId: parentId, at: proposalSubmittedAt, fingerprint: submittedFingerprint },
    ],
  });
  await insert(ApprovalRequest, { _id: approvalId, entityType: 'pickup_authorization', entityId: authorizationId, approvalType: 'pickup_authorization', requesterId: parentId, branchId: branch, reason: 'Synthetic proposal', status: 'pending', pickupRevision: 1, __v: 0, history: [{ action: 'submitted', performedBy: parentId, createdAt: proposalSubmittedAt }] });
  await insert(PickupSubmission, {
    _id: submissionId, authorizationId, pickupPersonId, branchId: branch, requesterId: parentId, studentId,
    applicationRevision: 1, personRevision: 0, cycle: 1, payload,
    fingerprint: submittedFingerprint, routingVersion: 1, policyId: policy._id, policyRevision: 1,
    submittedAt: proposalSubmittedAt,
  });
});

test('authenticated Parent can list the seeded proposal used by collector-record scope', async () => {
  const { pickupSubject } = await import('../src/services/pickup-authorization-access.service');
  const { pickupDTO, readPickupGraph } = await import('../src/services/pickup-authorization-read.service');
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const row = await PickupAuthorization.findById(authorizationId)
        .select('+history +notes')
        .session(session);
      assert.ok(row);
      await row.validate();
      const subject = await pickupSubject(row, session);
      assert.equal(String(subject.link._id), String(parentLinkId));
      const graph = await readPickupGraph(row, session);
      const dto = await pickupDTO(graph, session, false);
      assert.equal(dto.eligibility.operationallyEligible, false);
    });
  } finally {
    await session.endSession();
  }
  const page = await mobilePickupService.list(parentToken, String(studentId));
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0]?.authorizationId, String(authorizationId));
  assert.equal(page.items[0]?.pickupPersonId, String(pickupPersonId));
  assert.equal(page.items[0]?.state, 'pending');
  assert.equal(page.items[0]?.eligibility.operationallyEligible, false);
});

after(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  await mongoose.disconnect();
  await replSet.stop();
  if (evidenceRoot) await rm(evidenceRoot, { recursive: true, force: true });
  if (mobileEvidenceRoot) await rm(mobileEvidenceRoot, { recursive: true, force: true });
  delete process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON;
  delete process.env.CUSTODY_EVIDENCE_RETENTION_POLICY_REF;
  delete process.env.CUSTODY_EVIDENCE_RETENTION_DAYS;
  delete process.env.CUSTODY_EVIDENCE_ACCESS_AUDIT_RETENTION_DAYS;
  delete process.env.CUSTODY_EVIDENCE_INSPECTION_AUTHORITY_JSON;
});

test('mobile Parent and Principal adapters complete authenticated custody workflow over real HTTP and MongoDB', async () => {
  const children = await mobileParentService.children(parentToken);
  const selectedChild = children.items.find(child => child.studentId === String(studentId));
  assert.ok(selectedChild, 'Parent child context must come from the authenticated verified-child API');
  assert.equal(selectedChild.enrollment.enrollmentId, String(enrollmentId));
  await assert.rejects(
    mobileCustodyService.parentStudent.list('', selectedChild.studentId, selectedChild.enrollment.enrollmentId),
    error => error instanceof Error && 'status' in error && error.status === 401,
  );
  await assert.rejects(
    mobileCustodyService.principal.list(parentToken, 'student', selectedChild.studentId, selectedChild.enrollment.enrollmentId),
    error => error instanceof Error && 'status' in error && error.status === 403,
  );

  const createId = operation('mobile-custody-create');
  const created = await mobileCustodyService.parentStudent.create(parentToken, selectedChild.studentId, selectedChild.enrollment.enrollmentId, 'Mobile adapter custody draft', createId);
  assert.equal(created.state, 'draft');
  assert.equal(created.revision, 1);
  const replay = await mobileCustodyService.parentStudent.create(parentToken, selectedChild.studentId, selectedChild.enrollment.enrollmentId, 'Mobile adapter custody draft', createId);
  assert.equal(replay.id, created.id, 'same-payload retry must resolve to the original record');
  const recordCountAfterReplay = await StudentCustodyRecord.countDocuments({ createdBy: parentId });
  await assert.rejects(
    mobileCustodyService.parentStudent.create(parentToken, selectedChild.studentId, selectedChild.enrollment.enrollmentId, 'Conflicting mobile payload', createId),
    error => error instanceof Error && 'status' in error && error.status === 409,
  );
  assert.equal(await StudentCustodyRecord.countDocuments({ createdBy: parentId }), recordCountAfterReplay, 'conflicting operation replay cannot create another record');
  await assert.rejects(
    mobileCustodyService.parentStudent.detail(parentToken, selectedChild.studentId, String(oid())),
    error => error instanceof Error && 'status' in error && error.status === 404,
  );
  await assert.rejects(
    mobileCustodyService.principal.detail(principalToken, 'student', created.id),
    error => error instanceof Error && 'status' in error && error.status === 404,
  );
  const listed = await mobileCustodyService.parentStudent.list(parentToken, selectedChild.studentId, selectedChild.enrollment.enrollmentId);
  assert.ok(listed.items.some(item => item.id === created.id));
  assert.equal((await mobileCustodyService.parentStudent.detail(parentToken, selectedChild.studentId, created.id)).record.summary, 'Mobile adapter custody draft');

  const edited = await mobileCustodyService.parentStudent.edit(parentToken, selectedChild.studentId, created.id, created.revision, 'Mobile adapter edited custody draft', operation('mobile-custody-edit'));
  assert.equal(edited.revision, 2);
  await assert.rejects(
    mobileCustodyService.parentStudent.edit(parentToken, selectedChild.studentId, created.id, created.revision, 'Stale revision edit', operation('mobile-custody-stale')),
    error => error instanceof Error && 'status' in error && error.status === 409,
  );
  assert.equal((await StudentCustodyRecord.findById(created.id).lean())?.revision, 2, 'stale revision rejection must preserve the current record');
  const staged = {
    path: mobileEvidencePath,
    byteLength: pdf.byteLength,
    sha256: createHash('sha256').update(pdf).digest('hex'),
  };
  const progress: number[] = [];
  const evidence = await mobileCustodyService.uploadEvidenceFile(
    parentToken, 'student', selectedChild.studentId, created.id, 'application/pdf', staged,
    operation('mobile-custody-upload'), { onProgress: (sent, total) => progress.push(sent, total) },
  );
  assert.equal(evidence.status, 'available');
  const storedEvidence = await ProtectedEvidence.findOne({ evidenceId: evidence.evidenceId }).select('+sha256').lean();
  assert.equal(storedEvidence?.sha256, staged.sha256, 'native file bridge must transmit the exact staged bytes');
  assert.equal(storedEvidence?.status, 'available');
  assert.equal('storageObjectKey' in evidence, false);
  assert.deepEqual(progress, [pdf.byteLength, pdf.byteLength]);
  const attached = await mobileCustodyService.associateEvidence(parentToken, 'student', selectedChild.studentId, created.id, evidence.evidenceId, edited.revision, operation('mobile-custody-attach'));
  assert.equal(attached.revision, 3);
  const submitted = await mobileCustodyService.parentStudent.action(parentToken, selectedChild.studentId, created.id, 'submit', attached.revision, operation('mobile-custody-submit'));
  assert.equal(submitted.state, 'submitted');

  const receiptBeforeRejectedUpload = await StudentCustodyRecordOperation.countDocuments();
  const retainedPolicy = process.env.CUSTODY_EVIDENCE_RETENTION_POLICY_REF;
  delete process.env.CUSTODY_EVIDENCE_RETENTION_POLICY_REF;
  try {
    await assert.rejects(
      mobileCustodyService.uploadEvidenceFile(parentToken, 'student', selectedChild.studentId, created.id, 'application/pdf', staged, operation('mobile-custody-unavailable')),
      error => error instanceof Error && 'status' in error && error.status === 503,
    );
  } finally {
    if (retainedPolicy === undefined) delete process.env.CUSTODY_EVIDENCE_RETENTION_POLICY_REF;
    else process.env.CUSTODY_EVIDENCE_RETENTION_POLICY_REF = retainedPolicy;
  }
  assert.equal(await StudentCustodyRecordOperation.countDocuments(), receiptBeforeRejectedUpload, '503 evidence outage must not mutate record-operation history');

  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON = JSON.stringify([{
    principalUserId: String(principalId), branchId: String(branch),
    studentCustody: ['read', 'request_changes', 'complete_review'], collectorVerification: [],
  }]);
  const principalPage = await mobileCustodyService.principal.list(principalToken, 'student', selectedChild.studentId, selectedChild.enrollment.enrollmentId);
  assert.ok(principalPage.items.some(record => record.id === created.id));
  const reviewDetail = await mobileCustodyService.principal.detail(principalToken, 'student', created.id);
  assert.equal(reviewDetail.record.state, 'submitted');
  const changes = await mobileCustodyService.principal.action(principalToken, 'student', created.id, 'request_changes', submitted.revision, 'Please correct the synthetic details', operation('mobile-custody-changes'));
  assert.equal(changes.state, 'changes_requested');
  const corrected = await mobileCustodyService.parentStudent.edit(parentToken, selectedChild.studentId, created.id, changes.revision, 'Corrected mobile custody details', operation('mobile-custody-correct'));
  const resubmitted = await mobileCustodyService.parentStudent.action(parentToken, selectedChild.studentId, created.id, 'submit', corrected.revision, operation('mobile-custody-resubmit'));
  const completed = await mobileCustodyService.principal.action(principalToken, 'student', created.id, 'complete_review', resubmitted.revision, 'Synthetic administrative completeness review', operation('mobile-custody-complete'));
  assert.equal(completed.state, 'review_completed');

  const persisted = await StudentCustodyRecord.findById(created.id).lean();
  assert.equal(persisted?.createdBy.toString(), String(parentId));
  assert.equal(persisted?.branchId.toString(), String(branch));
  assert.equal(persisted?.enrollmentId.toString(), String(enrollmentId));
  assert.equal(persisted?.state, 'review_completed');
  assert.equal(persisted?.revision, 8);
  assert.equal(await StudentCustodyRecordEvent.countDocuments({ recordId: created.id }), 8);
  assert.equal(await StudentCustodyRecordEvidence.countDocuments({ recordId: created.id }), 1);
  assert.equal(await StudentCustodyRecordOperation.countDocuments({ actorId: { $in: [parentId, principalId] } }), 8, 'create replay adds no receipt; each accepted mutation has one durable operation receipt');
  assert.equal(await StudentCustodyState.countDocuments(), 0, 'administrative review must not create operational custody state');
  const history = await mobileCustodyService.parentStudent.detail(parentToken, selectedChild.studentId, created.id);
  assert.equal(history.record.evidence.length, 1);
  assert.ok(history.history.some(entry => entry.action === 'changes_requested'));
  assert.ok(history.history.some(entry => entry.action === 'review_completed'));
});

test('mobile Parent collector and Principal adapters preserve proposal scope and non-operational review', async () => {
  const children = await mobileParentService.children(parentToken);
  const selectedChild = children.items.find(child => child.studentId === String(studentId));
  assert.ok(selectedChild);
  // The shared test fixture has a hand-seeded proposal for lower-level security
  // tests. Remove it here and create the collector scope through the actual
  // canonical mobile pickup API so every persisted provenance link is valid.
  await Promise.all([
    PickupAuthorization.collection.deleteMany({ branchId: branch }),
    PickupSubmission.collection.deleteMany({ branchId: branch }),
    PickupPerson.collection.deleteMany({ branchId: branch }),
    ApprovalRequest.collection.deleteMany({ branchId: branch, approvalType: 'pickup_authorization' }),
  ]);
  process.env.PICKUP_AUTHORIZATION_ROUTING_POLICY = JSON.stringify({
    policy: 'shared_branch_principal', version: 1, enabled: true, branchIds: [String(branch)],
  });
  process.env.PRINCIPAL_APPROVAL_AUTHORITY = JSON.stringify({
    [String(principalId)]: { branchId: String(branch), types: ['pickup_authorization'] },
  });
  const proposalCreate = await mobilePickupService.write(parentToken, selectedChild.studentId, {
    kind: 'create',
    body: {
      fullName: 'Synthetic mobile collector', relationship: 'guardian', phone: '+15551234567',
      validFromDate: schoolDateTime().date, validUntilDate: '2026-12-31', notes: '',
      clientOperationId: operation('mobile-pickup-create'),
    },
  });
  assert.equal(proposalCreate.authorization.eligibility.operationallyEligible, false);
  const proposalSubmit = await mobilePickupService.write(parentToken, selectedChild.studentId, {
    kind: 'submit', id: proposalCreate.authorizationId,
    body: {
      clientOperationId: operation('mobile-pickup-submit'),
      applicationRevision: proposalCreate.operationRevision,
      personRevision: proposalCreate.operationPersonRevision,
    },
  });
  assert.equal(proposalSubmit.operationState, 'pending');
  assert.equal(proposalSubmit.authorization.eligibility.operationallyEligible, false);
  const proposals = await mobilePickupService.list(parentToken, selectedChild.studentId);
  const proposal = proposals.items.find(item => item.authorizationId === proposalCreate.authorizationId);
  assert.ok(proposal, 'collector record scope must come from the Parent pickup proposal service');

  const created = await mobileCustodyService.parentCollector.create(parentToken, proposal.authorizationId, 'Mobile collector verification draft', operation('mobile-collector-create'));
  assert.equal(created.state, 'draft');
  const edited = await mobileCustodyService.parentCollector.edit(parentToken, proposal.authorizationId, created.id, created.revision, 'Edited collector verification draft', operation('mobile-collector-edit'));
  const staged = { path: mobileEvidencePath, byteLength: pdf.byteLength, sha256: createHash('sha256').update(pdf).digest('hex') };
  const evidence = await mobileCustodyService.uploadEvidenceFile(parentToken, 'collector', proposal.authorizationId, created.id, 'application/pdf', staged, operation('mobile-collector-upload'));
  assert.equal(evidence.status, 'available');
  const storedEvidence = await ProtectedEvidence.findOne({ evidenceId: evidence.evidenceId }).select('+sha256').lean();
  assert.equal(storedEvidence?.sha256, staged.sha256);
  assert.equal('storageObjectKey' in evidence, false);
  const attached = await mobileCustodyService.associateEvidence(parentToken, 'collector', proposal.authorizationId, created.id, evidence.evidenceId, edited.revision, operation('mobile-collector-attach'));
  const submitted = await mobileCustodyService.parentCollector.action(parentToken, proposal.authorizationId, created.id, 'submit', attached.revision, operation('mobile-collector-submit'));
  assert.equal(submitted.state, 'submitted');

  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON = JSON.stringify([{
    principalUserId: String(principalId), branchId: String(branch), studentCustody: [], collectorVerification: ['read', 'request_changes', 'complete_review'],
  }]);
  const queue = await mobileCustodyService.principal.list(principalToken, 'collector', proposal.authorizationId);
  assert.ok(queue.items.some(row => row.id === created.id));
  assert.equal((await mobileCustodyService.principal.detail(principalToken, 'collector', created.id)).record.state, 'submitted');
  const changed = await mobileCustodyService.principal.action(principalToken, 'collector', created.id, 'request_changes', submitted.revision, 'Correct the synthetic collector record', operation('mobile-collector-changes'));
  const corrected = await mobileCustodyService.parentCollector.edit(parentToken, proposal.authorizationId, created.id, changed.revision, 'Corrected collector record', operation('mobile-collector-correct'));
  const resubmitted = await mobileCustodyService.parentCollector.action(parentToken, proposal.authorizationId, created.id, 'submit', corrected.revision, operation('mobile-collector-resubmit'));
  const reviewed = await mobileCustodyService.principal.action(principalToken, 'collector', created.id, 'complete_review', resubmitted.revision, 'Synthetic administrative record review', operation('mobile-collector-complete'));
  assert.equal(reviewed.state, 'review_completed');

  const stored = await CollectorVerificationRecord.findById(created.id).lean();
  assert.equal(stored?.state, 'review_completed');
  assert.equal(stored?.branchId.toString(), String(branch));
  assert.equal(stored?.studentId.toString(), String(studentId));
  assert.equal(stored?.enrollmentId.toString(), String(enrollmentId));
  assert.equal(stored?.pickupAuthorizationId.toString(), proposal.authorizationId);
  assert.equal(stored?.pickupPersonId.toString(), proposal.pickupPersonId);
  assert.equal(stored?.submissionCycle, 1);
  assert.equal(await CollectorVerificationRecordEvent.countDocuments({ recordId: created.id }), 8);
  assert.equal(await CollectorVerificationRecordEvidence.countDocuments({ recordId: created.id }), 1);
  assert.equal(await CollectorVerificationRecordOperation.countDocuments(), 8);
  const proposalAfter = await PickupAuthorization.findById(proposal.authorizationId).lean();
  const personAfter = await PickupPerson.findById(proposal.pickupPersonId).lean();
  assert.equal(proposalAfter?.operationalStatus, 'inactive');
  assert.equal(personAfter?.verificationState, 'proposed');
  assert.equal(personAfter?.revision, 0);
  assert.equal(await StudentCustodyState.countDocuments(), 0);
});

test('authenticated Parent custody workflow is owner-scoped and Principal review is explicitly configured and non-operational', async () => {
  const createOperation = operation('custody-create');
  const create = await call(parentToken, 'POST', custodyBase(), { enrollmentId: String(enrollmentId), summary: 'Private custody record', operationId: createOperation });
  assert.equal(create.status, 201, JSON.stringify(create.json)); assert.equal(create.json.data.state, 'draft');
  const recordId = create.json.data.id as string;
  const replay = await call(parentToken, 'POST', custodyBase(), { enrollmentId: String(enrollmentId), summary: 'Private custody record', operationId: createOperation });
  assert.equal(replay.status, 201); assert.equal(replay.json.data.id, recordId);

  const otherParent = await insert(User, { fullName: 'Second guardian', email: `${randomUUID()}@example.invalid`, password: 'test-only', role: 'parent', branchId: branch, isActive: true });
  await insert(ParentStudentLink, { parentUserId: otherParent._id, studentId, branchId: branch, relationship: 'guardian', status: 'verified', isActive: true, createdBy: principalId, verifiedBy: principalId, verifiedAt: new Date(Date.now() - 1000) });
  const otherToken = (await identity(otherParent._id, 'parent')).token;
  const otherCreate = await call(otherToken, 'POST', custodyBase(), { enrollmentId: String(enrollmentId), summary: 'Other private record', operationId: operation('custody-create') });
  assert.equal(otherCreate.status, 201);
  const ownSecond = await call(parentToken, 'POST', custodyBase(), { enrollmentId: String(enrollmentId), summary: 'Second owned custody record', operationId: operation('custody-create') });
  assert.equal(ownSecond.status, 201);
  const ownList = await call(parentToken, 'GET', `${custodyBase()}?enrollmentId=${enrollmentId}&limit=1`);
  assert.equal(ownList.status, 200); assert.equal(ownList.json.data.items.length, 1); assert.ok(ownList.json.data.nextCursor);
  const nextPage = await call(parentToken, 'GET', `${custodyBase()}?enrollmentId=${enrollmentId}&limit=1&cursor=${encodeURIComponent(ownList.json.data.nextCursor)}`);
  assert.equal(nextPage.status, 200); assert.equal(nextPage.json.data.items.length, 1); assert.equal(nextPage.json.data.nextCursor, null);
  assert.deepEqual(new Set([...ownList.json.data.items, ...nextPage.json.data.items].map((row: any) => row.id)), new Set([recordId, ownSecond.json.data.id]));
  assert.equal((await call(parentToken, 'GET', `${custodyBase()}/${otherCreate.json.data.id}`)).status, 404);
  assert.equal((await call(parentToken, 'POST', custodyBase(), { enrollmentId: String(enrollmentId), summary: 'Forged', operationId: operation('forged'), branchId: String(oid()), requesterId: String(oid()) })).status, 400);

  const upload = await call(parentToken, 'POST', `${custodyBase()}/${recordId}/evidence`, pdf, { 'Content-Type': 'application/pdf', 'Idempotency-Key': operation('custody-evidence') });
  assert.equal(upload.status, 201); assert.equal(upload.json.data.status, 'available');
  assert.equal('storageObjectKey' in upload.json.data, false); assert.equal('content' in upload.json.data, false);
  const attached = await call(parentToken, 'POST', `${custodyBase()}/${recordId}/evidence-associations`, { evidenceId: upload.json.data.evidenceId, expectedRevision: 1, operationId: operation('custody-attach') });
  assert.equal(attached.status, 201, JSON.stringify(attached.json)); assert.equal(attached.json.data.revision, 2);
  const submitted = await call(parentToken, 'POST', `${custodyBase()}/${recordId}/actions/submit`, { expectedRevision: 2, operationId: operation('custody-submit'), reason: 'Submit for administrative completeness' });
  assert.equal(submitted.status, 200); assert.equal(submitted.json.data.state, 'submitted');

  assert.equal((await call(principalToken, 'GET', `/api/principal/custody-records/${recordId}`)).status, 404, 'Principal role and permission alone must not grant detail access');
  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON = JSON.stringify([{ principalUserId: String(principalId), branchId: String(branch), studentCustody: ['read'], collectorVerification: [] }]);
  const ungrantedAction = await call(principalToken, 'POST', `/api/principal/custody-records/${recordId}/actions/complete_review`, { expectedRevision: 3, operationId: operation('ungranted-review'), reason: 'Not configured' });
  assert.equal(ungrantedAction.status, 403, 'Read permission/configuration does not grant the complete_review action');
  assert.equal((await StudentCustodyRecord.findById(recordId).lean())?.state, 'submitted');
  assert.equal((await StudentCustodyRecord.findById(recordId).lean())?.revision, 3);
  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON = JSON.stringify([{ principalUserId: String(principalId), branchId: String(branch), studentCustody: ['read', 'complete_review'], collectorVerification: [] }]);
  const detail = await call(principalToken, 'GET', `/api/principal/custody-records/${recordId}`);
  assert.equal(detail.status, 200); assert.equal(detail.json.data.record.state, 'submitted');
  const complete = await call(principalToken, 'POST', `/api/principal/custody-records/${recordId}/actions/complete_review`, { expectedRevision: 3, operationId: operation('custody-review'), reason: 'Administrative record completeness reviewed' });
  assert.equal(complete.status, 200); assert.equal(complete.json.data.state, 'review_completed');
  assert.equal(await StudentCustodyState.countDocuments(), 0, 'Administrative completion does not create custody state');
  assert.equal(await StudentCustodyRecordEvent.countDocuments({ recordId }), 4);
  const parentReceipts = await StudentCustodyRecordOperation.find({ actorId: parentId }).select('+fingerprint +result').lean();
  assert.equal(parentReceipts.length, 4, JSON.stringify(parentReceipts.map(row => row.clientOperationId)));
  assert.equal(await StudentCustodyRecordOperation.countDocuments(), 6, 'Other guardian and Principal each have a separate receipt; create replay adds none');
  assert.equal(await StudentCustodyRecordOperation.countDocuments({ actorId: principalId }), 1);
  assert.equal(await StudentCustodyRecordOperation.countDocuments({ actorId: otherParent._id }), 1);
  assert.equal((await ProtectedEvidence.findOne({ evidenceId: upload.json.data.evidenceId }).lean())?.status, 'available');

  const revocationTarget = await call(parentToken, 'POST', custodyBase(), { enrollmentId: String(enrollmentId), summary: 'Revocation race draft', operationId: operation('custody-create') });
  assert.equal(revocationTarget.status, 201);
  let signalScanner!: () => void;
  let releaseScanner!: () => void;
  const scannerStarted = new Promise<void>(resolve => { signalScanner = resolve; });
  const scannerRelease = new Promise<void>(resolve => { releaseScanner = resolve; });
  scannerBarrier = { signalStarted: signalScanner, wait: scannerRelease };
  const pendingUpload = call(parentToken, 'POST', `${custodyBase()}/${revocationTarget.json.data.id}/evidence`, pdf, { 'Content-Type': 'application/pdf', 'Idempotency-Key': operation('revoked-upload') });
  await scannerStarted;
  await ParentStudentLink.collection.updateOne({ _id: parentLinkId }, { $set: { status: 'revoked', isActive: false } });
  releaseScanner(); scannerBarrier = null;
  assert.equal((await pendingUpload).status, 404);
  const unchangedDuringUpload = await StudentCustodyRecord.findById(revocationTarget.json.data.id).lean();
  assert.equal(unchangedDuringUpload?.state, 'draft'); assert.equal(unchangedDuringUpload?.revision, 1);
  assert.equal(await StudentCustodyRecordEvent.countDocuments({ recordId: revocationTarget.json.data.id }), 1);
  assert.equal(await StudentCustodyRecordEvidence.countDocuments({ recordId: revocationTarget.json.data.id }), 0);
  assert.equal((await ProtectedEvidence.findOne({ resourceId: revocationTarget.json.data.id }).lean())?.status, 'failed');

  assert.equal((await call(parentToken, 'GET', `${custodyBase()}/${recordId}`)).status, 404);
  assert.equal((await call(principalToken, 'GET', `/api/principal/custody-records/${recordId}`)).status, 404, 'Revoked requester relationship also conceals reviewer access');
  assert.equal(await StudentCustodyRecord.countDocuments({ _id: recordId }), 1, 'Revocation conceals access but retains records');
  await Session.collection.updateOne({ _id: parentSessionId }, { $set: { isRevoked: true } });
  assert.equal((await call(parentToken, 'GET', `${custodyBase()}/${recordId}`)).status, 401);
  await Session.collection.updateOne({ userId: parentId }, { $set: { isRevoked: true } });
  assert.equal((await call(parentToken, 'GET', `${custodyBase()}/${recordId}`)).status, 401);
});

test('formal Student custody verification requires activated policy, independent active grant and current evidence, and never authorizes release', async () => {
  const created = await call(parentToken, 'POST', custodyBase(), { enrollmentId: String(enrollmentId), summary: 'Synthetic formal custody verification claim', operationId: operation('verify-create') });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const recordId = created.json.data.id as string;
  const uploaded = await call(parentToken, 'POST', `${custodyBase()}/${recordId}/evidence`, pdf, { 'Content-Type': 'application/pdf', 'Idempotency-Key': operation('verify-evidence') });
  assert.equal(uploaded.status, 201);
  const attached = await call(parentToken, 'POST', `${custodyBase()}/${recordId}/evidence-associations`, { evidenceId: uploaded.json.data.evidenceId, expectedRevision: 1, operationId: operation('verify-attach') });
  assert.equal(attached.status, 201);
  const submitted = await call(parentToken, 'POST', `${custodyBase()}/${recordId}/actions/submit`, { expectedRevision: 2, operationId: operation('verify-submit'), reason: 'Synthetic submission for administrative review' });
  assert.equal(submitted.status, 200);
  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON = JSON.stringify([{ principalUserId: String(principalId), branchId: String(branch), studentCustody: ['read', 'complete_review'], collectorVerification: [] }]);
  const completed = await call(principalToken, 'POST', `/api/principal/custody-records/${recordId}/actions/complete_review`, { expectedRevision: 3, operationId: operation('verify-review'), reason: 'Synthetic administrative completeness review' });
  assert.equal(completed.status, 200, JSON.stringify(completed.json));

  const verifier = await insert(User, { fullName: 'Synthetic independent verifier', email: `${randomUUID()}@example.invalid`, password: 'test-only', role: 'principal', branchId: branch, isActive: true });
  const verifierToken = (await identity(verifier._id, 'principal')).token;
  const policyPreparer = await insert(User, { fullName: 'Synthetic policy preparer', email: `${randomUUID()}@example.invalid`, password: 'test-only', role: 'super_admin', isActive: true });
  const policyApprover = await insert(User, { fullName: 'Synthetic policy approver', email: `${randomUUID()}@example.invalid`, password: 'test-only', role: 'super_admin', isActive: true });
  const policyActivator = await insert(User, { fullName: 'Synthetic policy activator', email: `${randomUUID()}@example.invalid`, password: 'test-only', role: 'super_admin', isActive: true });
  const grantIssuer = await insert(User, { fullName: 'Synthetic grant issuer', email: `${randomUUID()}@example.invalid`, password: 'test-only', role: 'super_admin', isActive: true });
  const reviewerActions = [
    { principalUserId: String(principalId), branchId: String(branch), studentCustody: ['read', 'complete_review', 'read_verification', 'verify'], collectorVerification: [] },
    { principalUserId: String(verifier._id), branchId: String(branch), studentCustody: ['read', 'read_verification', 'verify', 'revoke_verification', 'invalidate_verification'], collectorVerification: [] },
  ];
  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON = JSON.stringify(reviewerActions);
  const policyModels = await import('../src/models/custodyPolicyRevision');
  const grantModels = await import('../src/models/custodyVerifierGrant');
  const policyObjectId = oid();
  const now = new Date();
  const policyHistory = [
    { revision: 1, actorId: policyPreparer._id, action: 'draft_created', reason: 'Synthetic isolated test policy preparation', at: new Date(now.getTime() - 4000) },
    { revision: 2, actorId: policyPreparer._id, action: 'submitted_for_approval', reason: 'Synthetic isolated test policy submission', at: new Date(now.getTime() - 3000) },
    { revision: 3, actorId: policyApprover._id, action: 'approved', reason: 'Synthetic isolated test approval', at: new Date(now.getTime() - 2000) },
    { revision: 4, actorId: policyActivator._id, action: 'activated', reason: 'Synthetic isolated test activation', at: new Date(now.getTime() - 1000) },
  ];
  await mongoose.connection.db!.collection(policyModels.CustodyPolicyRevision.collection.name).insertOne({
    _id: policyObjectId, branchId: branch, policyId: oid(), revision: 1, schemaVersion: 1, status: 'active',
    configuration: { separationOfDuties: 'required', validityDays: 30 }, createdBy: policyPreparer._id,
    approvedBy: policyApprover._id, approvedAt: policyHistory[2]?.at, activatedBy: policyActivator._id,
    activatedAt: policyHistory[3]?.at, approvalReference: 'SYNTHETIC-APPROVAL-TEST-ONLY', history: policyHistory,
    createdAt: policyHistory[0]?.at, updatedAt: now, __v: 0,
  });
  const verificationGrantId = oid();
  const grantCollection = mongoose.connection.db!.collection(grantModels.CustodyVerifierGrant.collection.name);
  const grantDocument = (grantId: mongoose.Types.ObjectId, userId: mongoose.Types.ObjectId) => ({
    _id: grantId, userId, branchId: branch, scope: 'student_custody', revision: 1, status: 'active',
    validFrom: new Date(now.getTime() - 60_000), validUntil: new Date(now.getTime() + 86_400_000), createdBy: grantIssuer._id,
    history: [{ revision: 1, actorId: grantIssuer._id, action: 'created', reason: 'Synthetic isolated test grant', at: new Date(now.getTime() - 1000) }],
    createdAt: now, updatedAt: now, __v: 0,
  });
  const initialRead = await call(verifierToken, 'GET', `/api/principal/custody-records/${recordId}/verification`);
  assert.equal(initialRead.status, 200, JSON.stringify(initialRead.json)); assert.deepEqual(initialRead.json.data.actions, [], 'an active policy without an explicit verifier grant exposes no decision action');
  await grantCollection.insertOne(grantDocument(verificationGrantId, verifier._id));
  await grantCollection.insertOne(grantDocument(oid(), principalId));
  const policyCollection = mongoose.connection.db!.collection(policyModels.CustodyPolicyRevision.collection.name);
  const makeDecisionBody = (operationName: string) => ({ expectedRecordRevision: completed.json.data.revision, operationId: operation(operationName), action: 'decision', outcome: 'verified', reason: 'Synthetic explicit reviewer decision for security test' });
  await grantCollection.updateOne({ _id: verificationGrantId }, { $set: { 'history.0.actorId': verifier._id } });
  const selfIssuedGrantRead = await call(verifierToken, 'GET', `/api/principal/custody-records/${recordId}/verification`);
  assert.deepEqual(selfIssuedGrantRead.json.data.actions, [], 'a verifier who appears in the persisted grant history receives no decision capability');
  const selfIssuedGrantDecision = await call(verifierToken, 'POST', `/api/principal/custody-records/${recordId}/verification`, makeDecisionBody('self-issued-grant'));
  assert.equal(selfIssuedGrantDecision.status, 404, 'denied verifier/grant overlap remains concealed');
  await grantCollection.updateOne({ _id: verificationGrantId }, { $set: { 'history.0.actorId': grantIssuer._id } });
  await policyCollection.updateOne({ _id: policyObjectId }, { $set: { 'history.3.actorId': verifier._id } });
  const selfActivatedPolicyRead = await call(verifierToken, 'GET', `/api/principal/custody-records/${recordId}/verification`);
  assert.deepEqual(selfActivatedPolicyRead.json.data.actions, [], 'a verifier who appears in the persisted policy history receives no decision capability');
  const selfActivatedPolicyDecision = await call(verifierToken, 'POST', `/api/principal/custody-records/${recordId}/verification`, makeDecisionBody('self-activated-policy'));
  assert.equal(selfActivatedPolicyDecision.status, 404, 'denied verifier/policy-history overlap remains concealed');
  await policyCollection.updateOne({ _id: policyObjectId }, { $set: { 'history.3.actorId': policyActivator._id } });
  const read = await call(verifierToken, 'GET', `/api/principal/custody-records/${recordId}/verification`);
  assert.equal(read.status, 200, JSON.stringify(read.json));
  assert.deepEqual(read.json.data.actions, ['decision']);
  const decisionBody = makeDecisionBody('formal-decision');
  const selfApproval = await call(principalToken, 'POST', `/api/principal/custody-records/${recordId}/verification`, { ...decisionBody, operationId: operation('self-review') });
  assert.equal(selfApproval.status, 404, 'the administrative reviewer cannot verify the same record and the record remains concealed');
  const stale = await call(verifierToken, 'POST', `/api/principal/custody-records/${recordId}/verification`, { ...decisionBody, expectedRecordRevision: completed.json.data.revision - 1, operationId: operation('stale-decision') });
  assert.equal(stale.status, 409);
  await grantCollection.updateOne({ _id: verificationGrantId }, { $set: { validUntil: new Date(Date.now() - 1000) } });
  const expired = await call(verifierToken, 'POST', `/api/principal/custody-records/${recordId}/verification`, { ...decisionBody, operationId: operation('expired-decision') });
  assert.equal(expired.status, 403);
  await grantCollection.updateOne({ _id: verificationGrantId }, { $set: { validUntil: new Date(Date.now() + 86_400_000) } });
  const evidenceId = uploaded.json.data.evidenceId as string;
  const evidenceRow = await ProtectedEvidence.findOne({ evidenceId }).lean();
  assert.ok(evidenceRow);
  await ProtectedEvidence.collection.updateOne({ _id: evidenceRow?._id }, { $set: { status: 'failed' } });
  const unavailableEvidence = await call(verifierToken, 'POST', `/api/principal/custody-records/${recordId}/verification`, { ...decisionBody, operationId: operation('unavailable-evidence') });
  assert.equal(unavailableEvidence.status, 503);
  await ProtectedEvidence.collection.updateOne({ _id: evidenceRow?._id }, { $set: { status: 'available' } });
  const [decision, concurrentReplay] = await Promise.all([
    call(verifierToken, 'POST', `/api/principal/custody-records/${recordId}/verification`, decisionBody),
    call(verifierToken, 'POST', `/api/principal/custody-records/${recordId}/verification`, decisionBody),
  ]);
  assert.equal(decision.status, 201, JSON.stringify(decision.json));
  assert.equal(concurrentReplay.status, 201, JSON.stringify(concurrentReplay.json));
  assert.equal(concurrentReplay.json.data.id, decision.json.data.id, 'concurrent equivalent requests converge on one decision identity');
  assert.equal(decision.json.data.outcome, 'verified');
  assert.equal(decision.json.data.policyRevision, 1);
  assert.equal(decision.json.data.evidence.length, 1);
  const replay = await call(verifierToken, 'POST', `/api/principal/custody-records/${recordId}/verification`, decisionBody);
  assert.equal(replay.status, 201); assert.equal(replay.json.data.id, decision.json.data.id);
  const changedReplay = await call(verifierToken, 'POST', `/api/principal/custody-records/${recordId}/verification`, { ...decisionBody, outcome: 'not_verified' });
  assert.equal(changedReplay.status, 409);
  await ProtectedEvidence.collection.updateOne({ _id: evidenceRow?._id }, { $set: { status: 'failed' } });
  const staleEvidenceRead = await call(verifierToken, 'GET', `/api/principal/custody-records/${recordId}/verification`);
  assert.equal(staleEvidenceRead.status, 200);
  assert.equal(staleEvidenceRead.json.data.status, 'evidence_unavailable', 'historical decision remains retained but its evidence is not presented as currently available');
  await ProtectedEvidence.collection.updateOne({ _id: evidenceRow?._id }, { $set: { status: 'available' } });
  const genericBypass = await call(verifierToken, 'POST', `/api/principal/custody-records/${recordId}/actions/verify`, { expectedRevision: completed.json.data.revision, operationId: operation('generic-bypass'), reason: 'Attempt generic mutation route' });
  assert.equal(genericBypass.status, 404);
  const { StudentCustodyVerification } = await import('../src/models/studentCustodyVerification');
  const stored = await StudentCustodyVerification.find({ recordId }).lean();
  assert.equal(stored.length, 1); assert.equal(stored[0]?.recordRevision, completed.json.data.revision);
  const evaluator = await import('../src/services/custody-policy-foundation.service');
  assert.equal((await evaluator.evaluateCustodyVerifierGrant({ userId: String(verifier._id), branchId: String(branch), scope: 'student_custody', sessionId: String((await Session.findOne({ token: verifierToken }).lean())?._id) })).allowed, false, 'operational evaluator remains deny-only after formal verification exists');
  assert.equal((await StudentCustodyRecord.findById(recordId).lean())?.state, 'review_completed');
  assert.equal((await StudentCustodyRecord.findById(recordId).lean())?.revision, completed.json.data.revision);
  assert.equal(await StudentCustodyState.countDocuments(), 0, 'Formal verification does not mutate operational custody state or authorize physical release');
  assert.throws(() => StudentCustodyVerification.updateOne({ _id: stored[0]?._id }, { $set: { reason: 'tampered' } }), /append-only/);
  assert.throws(() => mongoose.connection.collection(StudentCustodyVerification.collection.name).deleteOne({ _id: stored[0]?._id }), /authorized service writer/);
  assert.equal(await StudentCustodyVerification.countDocuments({ recordId }), 1);
});

test('authenticated collector workflow preserves proposed identity and explicit reviewer scope', async () => {
  const created = await call(parentToken, 'POST', collectorBase(), { summary: 'Private collector record', operationId: operation('collector-create') });
  assert.equal(created.status, 201, JSON.stringify(created.json)); assert.equal(created.json.data.state, 'draft');
  assert.equal(created.json.data.pickupPersonId, String(pickupPersonId));
  const recordId = created.json.data.id as string;
  const upload = await call(parentToken, 'POST', `${collectorBase()}/${recordId}/evidence`, pdf, { 'Content-Type': 'application/pdf', 'Idempotency-Key': operation('collector-evidence') });
  assert.equal(upload.status, 201, JSON.stringify(upload.json)); assert.equal(upload.json.data.status, 'available');
  const attached = await call(parentToken, 'POST', `${collectorBase()}/${recordId}/evidence-associations`, { evidenceId: upload.json.data.evidenceId, expectedRevision: 1, operationId: operation('collector-attach') });
  assert.equal(attached.status, 201, JSON.stringify(attached.json)); assert.equal(attached.json.data.revision, 2);
  const submitted = await call(parentToken, 'POST', `${collectorBase()}/${recordId}/actions/submit`, { expectedRevision: 2, operationId: operation('collector-submit'), reason: 'Submit for administrative completeness' });
  assert.equal(submitted.status, 200); assert.equal(submitted.json.data.state, 'submitted');
  const unrelatedCustody = await call(parentToken, 'POST', custodyBase(), { enrollmentId: String(enrollmentId), summary: 'Independent custody category fixture', operationId: operation('custody-create') });
  assert.equal(unrelatedCustody.status, 201, JSON.stringify(unrelatedCustody.json));
  assert.equal((await call(principalToken, 'GET', `/api/principal/collector-verification-records/${recordId}`)).status, 404);
  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON = JSON.stringify([{ principalUserId: String(principalId), branchId: String(branch), studentCustody: [], collectorVerification: ['read', 'request_changes'] }]);
  const queue = await call(principalToken, 'GET', `/api/principal/collector-verification-records?authorizationId=${authorizationId}&limit=1`);
  assert.equal(queue.status, 200); assert.deepEqual(queue.json.data.items.map((row: any) => row.id), [recordId]);
  const detail = await call(principalToken, 'GET', `/api/principal/collector-verification-records/${recordId}`);
  assert.equal(detail.status, 200); assert.equal(detail.json.data.record.state, 'submitted');
  assert.equal((await call(principalToken, 'GET', `/api/principal/custody-records/${unrelatedCustody.json.data.id}`)).status, 404, 'Collector review configuration does not grant Student custody review');
  const genericAttempt = await call(principalToken, 'PATCH', `/api/approval-requests/${pickupApprovalId}`, { action: 'approved', reason: 'attempt generic bypass' });
  assert.notEqual(genericAttempt.status, 200);
  assert.equal((await ApprovalRequest.findById(pickupApprovalId).lean())?.status, 'pending');
  const decision = await call(principalToken, 'POST', `/api/principal/collector-verification-records/${recordId}/actions/request_changes`, { expectedRevision: 3, operationId: operation('collector-review'), reason: 'Provide a current identity document for review' });
  assert.equal(decision.status, 200); assert.equal(decision.json.data.state, 'changes_requested');
  const persistedPerson = await PickupPerson.findById(pickupPersonId).lean();
  assert.equal(persistedPerson?.verificationState, 'proposed');
  assert.equal((await PickupAuthorization.findById(authorizationId).lean())?.operationalStatus, 'inactive');
  assert.equal(await StudentCustodyState.countDocuments(), 0);
  assert.equal(await CollectorVerificationRecordEvent.countDocuments({ recordId }), 4);
  assert.equal(await CollectorVerificationRecordOperation.countDocuments(), 4);
  assert.equal(await CollectorVerificationRecord.countDocuments({ _id: recordId }), 1);
  await PickupPerson.collection.updateOne({ _id: pickupPersonId }, { $inc: { revision: 1 } });
  assert.equal((await call(parentToken, 'GET', `${collectorBase()}/${recordId}`)).status, 404);
  assert.equal(await CollectorVerificationRecord.countDocuments({ _id: recordId }), 1, 'Stale identity conceals access without deleting the administrative record');
  assert.equal(await CollectorVerificationRecord.countDocuments({ _id: recordId }), 1);
});

test('formal collector identity verification requires independent collector authority, current evidence and never activates pickup', async () => {
  const created = await call(parentToken, 'POST', collectorBase(), { summary: 'Synthetic collector identity claim', operationId: operation('identity-create') });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const recordId = created.json.data.id as string;
  const uploaded = await call(parentToken, 'POST', `${collectorBase()}/${recordId}/evidence`, pdf, { 'Content-Type': 'application/pdf', 'Idempotency-Key': operation('identity-evidence') });
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.json));
  const attached = await call(parentToken, 'POST', `${collectorBase()}/${recordId}/evidence-associations`, { evidenceId: uploaded.json.data.evidenceId, expectedRevision: 1, operationId: operation('identity-attach') });
  assert.equal(attached.status, 201);
  const submitted = await call(parentToken, 'POST', `${collectorBase()}/${recordId}/actions/submit`, { expectedRevision: 2, operationId: operation('identity-submit'), reason: 'Synthetic collector identity submission' });
  assert.equal(submitted.status, 200);
  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON = JSON.stringify([{ principalUserId: String(principalId), branchId: String(branch), studentCustody: [], collectorVerification: ['read', 'complete_review'] }]);
  const reviewed = await call(principalToken, 'POST', `/api/principal/collector-verification-records/${recordId}/actions/complete_review`, { expectedRevision: 3, operationId: operation('identity-review'), reason: 'Synthetic administrative completeness review' });
  assert.equal(reviewed.status, 200, JSON.stringify(reviewed.json));

  const verifier = await insert(User, { fullName: 'Synthetic collector verifier', email: `${randomUUID()}@example.invalid`, password: 'test-only', role: 'principal', branchId: branch, isActive: true });
  const verifierToken = (await identity(verifier._id, 'principal')).token;
  const preparer = await insert(User, { fullName: 'Synthetic policy preparer', email: `${randomUUID()}@example.invalid`, password: 'test-only', role: 'super_admin', isActive: true });
  const approver = await insert(User, { fullName: 'Synthetic policy approver', email: `${randomUUID()}@example.invalid`, password: 'test-only', role: 'super_admin', isActive: true });
  const activator = await insert(User, { fullName: 'Synthetic policy activator', email: `${randomUUID()}@example.invalid`, password: 'test-only', role: 'super_admin', isActive: true });
  const issuer = await insert(User, { fullName: 'Synthetic grant issuer', email: `${randomUUID()}@example.invalid`, password: 'test-only', role: 'super_admin', isActive: true });
  const now = new Date();
  const policy = await import('../src/models/custodyPolicyRevision');
  const grant = await import('../src/models/custodyVerifierGrant');
  const policyId = oid();
  const policyTimes = [new Date(now.getTime() - 4000), new Date(now.getTime() - 3000), new Date(now.getTime() - 2000), new Date(now.getTime() - 1000)];
  await mongoose.connection.db!.collection(policy.CustodyPolicyRevision.collection.name).insertOne({
    _id: policyId, branchId: branch, policyId: oid(), revision: 1, schemaVersion: 1, status: 'active',
    configuration: { separationOfDuties: 'required', validityDays: 30 }, createdBy: preparer._id,
    approvedBy: approver._id, approvedAt: policyTimes[2], activatedBy: activator._id, activatedAt: policyTimes[3],
    approvalReference: 'SYNTHETIC-COLLECTOR-APPROVAL-TEST-ONLY',
    history: [
      { revision: 1, actorId: preparer._id, action: 'draft_created', reason: 'Synthetic fixture', at: policyTimes[0] },
      { revision: 2, actorId: preparer._id, action: 'submitted_for_approval', reason: 'Synthetic fixture', at: policyTimes[1] },
      { revision: 3, actorId: approver._id, action: 'approved', reason: 'Synthetic fixture', at: policyTimes[2] },
      { revision: 4, actorId: activator._id, action: 'activated', reason: 'Synthetic fixture', at: policyTimes[3] },
    ], createdAt: policyTimes[0], updatedAt: now,
  });
  const grantId = oid();
  const grants = mongoose.connection.db!.collection(grant.CustodyVerifierGrant.collection.name);
  const grantRow = (scope: 'student_custody'|'collector_identity', userId = verifier._id, id = grantId) => ({
    _id: id, userId, branchId: branch, scope, revision: 1, status: 'active',
    validFrom: new Date(now.getTime() - 60_000), validUntil: new Date(now.getTime() + 86_400_000), createdBy: issuer._id,
    history: [{ revision: 1, actorId: issuer._id, action: 'created', reason: 'Synthetic isolated test grant', at: new Date(now.getTime() - 1000) }],
    createdAt: now, updatedAt: now,
  });
  await grants.insertOne(grantRow('student_custody'));
  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON = JSON.stringify([
    { principalUserId: String(principalId), branchId: String(branch), studentCustody: [], collectorVerification: ['read', 'complete_review'] },
    { principalUserId: String(verifier._id), branchId: String(branch), studentCustody: [], collectorVerification: ['read_identity_verification', 'verify_identity', 'revoke_identity_verification', 'invalidate_identity_verification'] },
  ]);
  const route = `/api/principal/collector-verification-records/${recordId}/verification`;
  assert.equal((await call(undefined, 'GET', route)).status, 401);
  assert.equal((await call(parentToken, 'GET', route)).status, 403);
  const wrongCategoryRead = await call(verifierToken, 'GET', route);
  assert.equal(wrongCategoryRead.status, 200); assert.deepEqual(wrongCategoryRead.json.data.actions, [], 'Student custody grant does not authorize collector identity verification');
  const wrongCategoryDecision = await call(verifierToken, 'POST', route, { expectedRecordRevision: reviewed.json.data.revision, operationId: operation('identity-wrong-category'), action: 'decision', outcome: 'verified', reason: 'Synthetic identity decision' });
  assert.equal(wrongCategoryDecision.status, 403);
  await grants.deleteOne({ _id: grantId }); await grants.insertOne(grantRow('collector_identity'));
  const adminGrantId = oid(); await grants.insertOne(grantRow('collector_identity', principalId, adminGrantId));
  const foreignBranch = await insert(Branch, { name: 'Synthetic foreign branch', code: `F${randomUUID().slice(0, 5)}`, address: 'Synthetic', city: 'Synthetic', isActive: true });
  const foreignPrincipal = await insert(User, { fullName: 'Synthetic foreign reviewer', email: `${randomUUID()}@example.invalid`, password: 'test-only', role: 'principal', branchId: foreignBranch._id, isActive: true });
  const foreignToken = (await identity(foreignPrincipal._id, 'principal')).token;
  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON = JSON.stringify([
    { principalUserId: String(principalId), branchId: String(branch), studentCustody: [], collectorVerification: ['read', 'complete_review', 'read_identity_verification', 'verify_identity'] },
    { principalUserId: String(verifier._id), branchId: String(branch), studentCustody: [], collectorVerification: ['read_identity_verification', 'verify_identity', 'revoke_identity_verification', 'invalidate_identity_verification'] },
    { principalUserId: String(foreignPrincipal._id), branchId: String(foreignBranch._id), studentCustody: [], collectorVerification: ['read_identity_verification', 'verify_identity'] },
  ]);
  const selfReviewRead = await call(principalToken, 'GET', route);
  assert.equal(selfReviewRead.status, 200); assert.deepEqual(selfReviewRead.json.data.actions, [], 'the administrative completeness reviewer cannot verify the same collector record');
  const selfReviewDecision = await call(principalToken, 'POST', route, { expectedRecordRevision: reviewed.json.data.revision, operationId: operation('identity-self-review'), action: 'decision', outcome: 'verified', reason: 'Self-review attempt' });
  assert.equal(selfReviewDecision.status, 404);
  assert.equal((await call(foreignToken, 'GET', route)).status, 404, 'foreign Branch verification history remains concealed');
  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON = JSON.stringify([
    { principalUserId: String(principalId), branchId: String(branch), studentCustody: [], collectorVerification: ['read', 'complete_review'] },
    { principalUserId: String(verifier._id), branchId: String(branch), studentCustody: [], collectorVerification: ['read_identity_verification', 'verify_identity', 'revoke_identity_verification', 'invalidate_identity_verification'] },
  ]);
  const currentRead = await call(verifierToken, 'GET', route);
  assert.equal(currentRead.status, 200, JSON.stringify(currentRead.json)); assert.deepEqual(currentRead.json.data.actions, ['decision']);
  assert.equal(currentRead.json.data.identityRevision, 0);
  const evidenceRow = await ProtectedEvidence.findOne({ evidenceId: uploaded.json.data.evidenceId }).lean(); assert.ok(evidenceRow);
  await ProtectedEvidence.collection.updateOne({ _id: evidenceRow?._id }, { $set: { status: 'failed' } });
  const unavailable = await call(verifierToken, 'POST', route, { expectedRecordRevision: reviewed.json.data.revision, operationId: operation('identity-evidence-failed'), action: 'decision', outcome: 'verified', reason: 'Synthetic identity decision' });
  assert.equal(unavailable.status, 503);
  await ProtectedEvidence.collection.updateOne({ _id: evidenceRow?._id }, { $set: { status: 'available' } });

  const decisionBody = { expectedRecordRevision: reviewed.json.data.revision, operationId: operation('identity-decision'), action: 'decision', outcome: 'verified', reason: 'Synthetic independent collector identity review' };
  const [first, concurrent] = await Promise.all([call(verifierToken, 'POST', route, decisionBody), call(verifierToken, 'POST', route, decisionBody)]);
  assert.equal(first.status, 201, JSON.stringify(first.json)); assert.equal(concurrent.status, 201, JSON.stringify(concurrent.json));
  assert.equal(first.json.data.id, concurrent.json.data.id, 'concurrent identical operations reuse one immutable decision');
  assert.equal(first.json.data.identityRevision, 0); assert.equal(first.json.data.evidence.length, 1);
  const staleDecision = await call(verifierToken, 'POST', route, { ...decisionBody, expectedRecordRevision: reviewed.json.data.revision - 1, operationId: operation('identity-stale-revision') });
  assert.equal(staleDecision.status, 409);
  const changedReplay = await call(verifierToken, 'POST', route, { ...decisionBody, outcome: 'not_verified' });
  assert.equal(changedReplay.status, 409);
  const detail = await call(verifierToken, 'GET', route);
  assert.equal(detail.status, 200); assert.equal(detail.json.data.status, 'verified'); assert.deepEqual(detail.json.data.actions, ['revoked', 'invalidated']);
  const revoked = await call(verifierToken, 'POST', route, { expectedRecordRevision: reviewed.json.data.revision, operationId: operation('identity-revoke'), action: 'revoked', reason: 'Synthetic identity decision revocation' });
  assert.equal(revoked.status, 201, JSON.stringify(revoked.json)); assert.equal(revoked.json.data.action, 'revoked');
  const replacementDecision = await call(verifierToken, 'POST', route, { expectedRecordRevision: reviewed.json.data.revision, operationId: operation('identity-replacement-decision'), action: 'decision', outcome: 'not_verified', reason: 'Synthetic follow-up human review' });
  assert.equal(replacementDecision.status, 201, JSON.stringify(replacementDecision.json)); assert.equal(replacementDecision.json.data.outcome, 'not_verified');
  const invalidated = await call(verifierToken, 'POST', route, { expectedRecordRevision: reviewed.json.data.revision, operationId: operation('identity-invalidate'), action: 'invalidated', reason: 'Synthetic identity decision invalidation' });
  assert.equal(invalidated.status, 201, JSON.stringify(invalidated.json)); assert.equal(invalidated.json.data.action, 'invalidated');
  const genericBypass = await call(verifierToken, 'POST', `/api/principal/collector-verification-records/${recordId}/actions/verify_identity`, { expectedRevision: reviewed.json.data.revision, operationId: operation('identity-generic-bypass'), reason: 'Attempt generic mutation' });
  assert.equal(genericBypass.status, 404);
  const { CollectorIdentityVerification } = await import('../src/models/collectorIdentityVerification');
  assert.equal(await CollectorIdentityVerification.countDocuments({ recordId }), 4);
  assert.throws(() => CollectorIdentityVerification.updateOne({ recordId }, { $set: { reason: 'changed' } }), /append-only/);
  assert.throws(() => mongoose.connection.collection(CollectorIdentityVerification.collection.name).deleteOne({ recordId }), /authorized service writer/);
  const history = await CollectorIdentityVerification.find({ recordId }).sort({ revision: 1 }).lean();
  assert.deepEqual(history.map(item => [item.revision, item.action, item.outcome ?? null]), [[1, 'decision', 'verified'], [2, 'revoked', null], [3, 'decision', 'not_verified'], [4, 'invalidated', null]]);
  const person = await PickupPerson.findById(pickupPersonId).lean();
  assert.equal(person?.verificationState, 'proposed');
  assert.equal((await PickupAuthorization.findById(authorizationId).lean())?.operationalStatus, 'inactive');
  assert.equal(await StudentCustodyState.countDocuments(), 0);
  await grants.updateOne({ _id: grantId }, { $set: { status: 'revoked', revokedBy: issuer._id, revokedAt: now } });
  const revokedGrantRead = await call(verifierToken, 'GET', route);
  assert.deepEqual(revokedGrantRead.json.data.actions, [], 'revoked collector grant removes decision capabilities without deleting history');
  const deniedAfterRevocation = await call(verifierToken, 'POST', route, { ...decisionBody, operationId: operation('identity-revoked-grant') });
  assert.equal(deniedAfterRevocation.status, 403);
  assert.equal(await CollectorIdentityVerification.countDocuments({ recordId }), 4);
});

test('collector identity revision change during evidence scan prevents availability and leaves record history untouched', async () => {
  const created = await call(parentToken, 'POST', collectorBase(), { summary: 'Identity-race collector record', operationId: operation('collector-create') });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  let signalScanner!: () => void;
  let releaseScanner!: () => void;
  const scannerStarted = new Promise<void>(resolve => { signalScanner = resolve; });
  const scannerRelease = new Promise<void>(resolve => { releaseScanner = resolve; });
  scannerBarrier = { signalStarted: signalScanner, wait: scannerRelease };
  const recordId = created.json.data.id as string;
  const pendingUpload = call(parentToken, 'POST', `${collectorBase()}/${recordId}/evidence`, pdf, { 'Content-Type': 'application/pdf', 'Idempotency-Key': operation('stale-collector-upload') });
  await scannerStarted;
  await PickupPerson.collection.updateOne({ _id: pickupPersonId }, { $inc: { revision: 1 } });
  releaseScanner(); scannerBarrier = null;
  assert.equal((await pendingUpload).status, 404);
  const stored = await CollectorVerificationRecord.findById(recordId).lean();
  assert.equal(stored?.state, 'draft'); assert.equal(stored?.revision, 1);
  assert.equal(await CollectorVerificationRecordEvent.countDocuments({ recordId }), 1);
  assert.equal(await CollectorVerificationRecordEvidence.countDocuments({ recordId }), 0);
  assert.equal((await ProtectedEvidence.findOne({ resourceId: recordId }).lean())?.status, 'failed');
});

test('authentication, policy parsing, Branch scope, evidence availability and malformed revisions fail closed', async () => {
  assert.equal((await call(undefined, 'GET', `${custodyBase()}?enrollmentId=${enrollmentId}`)).status, 401);
  const invalidToken = await fetch(`${baseUrl}${custodyBase()}?enrollmentId=${enrollmentId}`, { headers: { Authorization: 'Bearer invalid-token' } });
  assert.equal(invalidToken.status, 401);
  const created = await call(parentToken, 'POST', custodyBase(), { enrollmentId: String(enrollmentId), summary: 'Policy test', operationId: operation('custody-create') });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  await User.collection.updateOne({ _id: parentId }, { $set: { role: 'student' } });
  assert.equal((await call(parentToken, 'GET', `${custodyBase()}/${created.json.data.id}`)).status, 401);
  await User.collection.updateOne({ _id: parentId }, { $set: { role: 'parent' } });
  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON = '{malformed';
  assert.equal((await call(principalToken, 'GET', `/api/principal/custody-records/${created.json.data.id}`)).status, 404);
  const foreignBranch = await insert(Branch, { name: 'Foreign branch', code: `F${randomUUID().slice(0, 5)}`, address: 'Synthetic', city: 'Synthetic', isActive: true });
  const foreignPrincipal = await insert(User, { fullName: 'Foreign Principal', email: `${randomUUID()}@example.invalid`, password: 'test-only', role: 'principal', branchId: foreignBranch._id, isActive: true });
  const foreignToken = (await identity(foreignPrincipal._id, 'principal')).token;
  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON = JSON.stringify([{ principalUserId: String(foreignPrincipal._id), branchId: String(foreignBranch._id), studentCustody: ['read'], collectorVerification: [] }]);
  assert.equal((await call(foreignToken, 'GET', `/api/principal/custody-records/${created.json.data.id}`)).status, 404);
  assert.equal((await call(parentToken, 'PATCH', `${custodyBase()}/${created.json.data.id}`, { expectedRevision: 999, operationId: operation('bad-rev'), summary: 'Changed', reason: 'Update' })).status, 409);
  await StudentEnrollment.collection.updateOne({ _id: enrollmentId }, { $set: { status: 'transferred', effectiveTo: new Date() } });
  assert.equal((await call(parentToken, 'GET', `${custodyBase()}/${created.json.data.id}`)).status, 404);
  assert.equal(await StudentCustodyRecord.countDocuments({ _id: created.json.data.id }), 1);
});

async function inspectionFixture(kind: 'student' | 'collector') {
  const base = kind === 'student' ? custodyBase() : collectorBase();
  const created = await call(parentToken, 'POST', base, kind === 'student'
    ? {enrollmentId: String(enrollmentId), summary: 'Synthetic inspection record', operationId: operation('inspect-create')}
    : {summary: 'Synthetic collector inspection', operationId: operation('inspect-create')});
  assert.equal(created.status, 201);
  const recordId = created.json.data.id as string;
  const upload = await call(parentToken, 'POST', `${base}/${recordId}/evidence`, pdf,
    {'Content-Type': 'application/pdf', 'Idempotency-Key': operation('inspect-upload')});
  assert.equal(upload.status, 201);
  assert.equal(upload.json.data.status, 'available');
  const evidenceId = upload.json.data.evidenceId as string;
  assert.equal((await call(parentToken, 'POST', `${base}/${recordId}/evidence-associations`,
    {evidenceId, expectedRevision: 1, operationId: operation('inspect-attach')})).status, 201);
  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON = JSON.stringify([{principalUserId: String(principalId), branchId: String(branch),
    studentCustody: kind === 'student' ? ['read'] : [], collectorVerification: kind === 'collector' ? ['read'] : []}]);
  const route = `/api/principal/${kind === 'student' ? 'custody-records' : 'collector-verification-records'}/${recordId}/evidence/${evidenceId}`;
  return {recordId, evidenceId, route};
}
function configureInspection(kind: 'student' | 'collector') {
  process.env.CUSTODY_EVIDENCE_INSPECTION_AUTHORITY_JSON = JSON.stringify([{principalUserId: String(principalId), branchId: String(branch),
    studentCustody: kind === 'student', collectorVerification: kind === 'collector'}]);
}
async function inspect(token: string | undefined, route: string) {
  return fetch(`${baseUrl}${route}`, {headers: token ? {Authorization: `Bearer ${token}`} : {}});
}

test('Principal Student document inspection requires distinct authority and audits the exact private transfer', async () => {
  const {recordId, evidenceId, route} = await inspectionFixture('student');
  assert.equal((await inspect(principalToken, route)).status, 404, 'ordinary review permission does not grant document access');
  configureInspection('student');
  assert.equal((await inspect(undefined, route)).status, 401);
  assert.equal((await inspect(parentToken, route)).status, 403);
  const foreign = await inspectionFixture('student');
  assert.equal((await inspect(principalToken, route.replace(evidenceId, foreign.evidenceId))).status, 404);
  const response = await inspect(principalToken, route);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.match(response.headers.get('cache-control') ?? '', /no-store/);
  assert.match(response.headers.get('content-disposition') ?? '', /supporting-document\.pdf/);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), pdf);
  const audit = await CustodyEvidenceAccessAudit.findOne({recordId, evidenceId, outcome: 'authorized_attempt'}).lean();
  assert.ok(audit);
  assert.equal(String(audit.actorId), String(principalId));
  assert.equal(String(audit.branchId), String(branch));
  assert.equal(JSON.stringify(audit).includes('storageObjectKey'), false);
  delete process.env.CUSTODY_EVIDENCE_INSPECTION_AUTHORITY_JSON;
  assert.equal((await inspect(principalToken, route)).status, 404, 'revoked inspection configuration takes immediate effect');
  assert.equal((await ProtectedEvidence.findOne({evidenceId}).lean())?.status, 'available');
});

test('Principal collector inspection preserves proposal binding and denies unavailable evidence', async () => {
  const {recordId, evidenceId, route} = await inspectionFixture('collector');
  configureInspection('collector');
  const response = await inspect(principalToken, route);
  assert.equal(response.status, 200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), pdf);
  assert.equal((await CustodyEvidenceAccessAudit.countDocuments({recordId, evidenceId, outcome: 'authorized_attempt'})), 1);
  await ProtectedEvidence.collection.updateOne({evidenceId}, {$set: {status: 'quarantined', scanStatus: 'pending'}});
  const unavailable = await inspect(principalToken, route);
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.text()).includes('synthetic private evidence'), false);
  await ProtectedEvidence.collection.updateOne({evidenceId}, {$set: {status: 'available', scanStatus: 'clean'}});
  await PickupPerson.collection.updateOne({_id: pickupPersonId}, {$inc: {revision: 1}});
  assert.equal((await inspect(principalToken, route)).status, 404, 'stale collector identity conceals its prior document');
});

test('document endpoint rechecks session, actor, Branch, enrollment, retention and digest', async () => {
  const {recordId, evidenceId, route} = await inspectionFixture('student');
  configureInspection('student');
  const login = await Session.findOne({token: principalToken}).orFail();
  await Session.collection.updateOne({_id: login._id}, {$set: {isRevoked: true}});
  assert.equal((await inspect(principalToken, route)).status, 401);
  await Session.collection.updateOne({_id: login._id}, {$set: {isRevoked: false}});
  await User.collection.updateOne({_id: principalId}, {$set: {isActive: false}});
  assert.equal((await inspect(principalToken, route)).status, 401);
  await User.collection.updateOne({_id: principalId}, {$set: {isActive: true}});
  await Branch.collection.updateOne({_id: branch}, {$set: {isActive: false}});
  assert.equal((await inspect(principalToken, route)).status, 404);
  await Branch.collection.updateOne({_id: branch}, {$set: {isActive: true}});
  await StudentEnrollment.collection.updateOne({_id: enrollmentId}, {$set: {status: 'transferred', effectiveTo: new Date()}});
  assert.equal((await inspect(principalToken, route)).status, 404);
  await StudentEnrollment.collection.updateOne({_id: enrollmentId}, {$set: {status: 'active', effectiveTo: null}});
  await ProtectedEvidence.collection.updateOne({evidenceId}, {$set: {createdAt: new Date(Date.now() - 3 * 86_400_000)}});
  process.env.CUSTODY_EVIDENCE_RETENTION_DAYS = '1';
  assert.equal((await inspect(principalToken, route)).status, 404, 'expired retention cannot serve bytes');
  process.env.CUSTODY_EVIDENCE_RETENTION_DAYS = '365';
  await ProtectedEvidence.collection.updateOne({evidenceId}, {$set: {scanDigest: '0'.repeat(64)}});
  assert.equal((await inspect(principalToken, route)).status, 503);
  assert.equal(await CustodyEvidenceAccessAudit.countDocuments({recordId, evidenceId, outcome: 'authorized_attempt'}), 0);
});

test('inspection authority revoked during private storage read prevents delivery', async () => {
  const {recordId, evidenceId, route} = await inspectionFixture('student');
  configureInspection('student');
  let started!: () => void; let release!: () => void;
  const waiting = new Promise<void>(resolve => {started = resolve;});
  retrievalBarrier = {signalStarted: started, wait: new Promise<void>(resolve => {release = resolve;})};
  const pending = inspect(principalToken, route);
  await waiting;
  delete process.env.CUSTODY_EVIDENCE_INSPECTION_AUTHORITY_JSON;
  release(); retrievalBarrier = null;
  const response = await pending;
  assert.equal(response.status, 404);
  assert.equal((await response.text()).includes('synthetic private evidence'), false);
  assert.equal(await CustodyEvidenceAccessAudit.countDocuments({recordId, evidenceId, outcome: 'authorized_attempt'}), 0);
});

test('evidence deleted while private storage is reading cannot be delivered or audited as authorized', async () => {
  const {recordId, evidenceId, route} = await inspectionFixture('student');
  configureInspection('student');
  let started!: () => void; let release!: () => void;
  const waiting = new Promise<void>(resolve => {started = resolve;});
  retrievalBarrier = {signalStarted: started, wait: new Promise<void>(resolve => {release = resolve;})};
  const pending = inspect(principalToken, route);
  await waiting;
  await ProtectedEvidence.collection.updateOne({evidenceId}, {$set: {status: 'deleted', deletedAt: new Date()}});
  release(); retrievalBarrier = null;
  const response = await pending;
  assert.equal(response.status, 404);
  assert.equal((await response.text()).includes('synthetic private evidence'), false);
  assert.equal(await CustodyEvidenceAccessAudit.countDocuments({recordId, evidenceId, outcome: 'authorized_attempt'}), 0);
});

