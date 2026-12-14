import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import User from '../src/models/user';
import Session from '../src/models/session';
import { ensureFinanceIndexes } from '../src/models/finance';
import * as hfin1Service from '../src/services/hfin1-payroll.service';
import { ensureHfin1PayrollIndexes } from '../src/services/hfin1-payroll.service';
import { generateAccessToken } from '../src/services/jwt.service';
import { registerSession } from '../src/services/session.service';
import { apiHttp, state } from './helpers/finance.fixture';
import { oid } from './helpers/student-workspace.fixture';
import type {Types} from 'mongoose';

type TestRole = 'super_admin' | 'principal' | 'finance' | 'teacher';
type Actor = { userId: string; role: TestRole; token: string };
let actors: Record<'superAdmin' | 'principal' | 'finance' | 'teacher' | 'foreignFinance', Actor>;
const originalAuthority = process.env.H_FIN_1_AUTHORITY_JSON;
const originalComponents = process.env.H_FIN_1_COMPONENTS_JSON;
const operationId = (suffix: string) => `hfin1_test_${suffix}_001`;
type RunRecord = { _id: Types.ObjectId; state: string; preparedBy: Types.ObjectId; submittedBy?: Types.ObjectId; items: Array<{userId: Types.ObjectId}> };
type ItemRecord = { _id: Types.ObjectId; runId: Types.ObjectId; netMinor: number; liabilityStatus: string; grossMinor: number; payoutEligible: boolean };
type PayslipRecord = { _id: Types.ObjectId; paymentStatus: string };
type EmploymentRecord = { _id: Types.ObjectId; userId: Types.ObjectId; branchId: Types.ObjectId; status: string; eligibleRoleAtApproval: string; effectiveFrom: string; revision: number; preparedBy: Types.ObjectId; approvedBy: Types.ObjectId; approvedAt: Date; history: unknown[] };
type CompensationRecord = { _id: Types.ObjectId; employmentId: Types.ObjectId; userId: Types.ObjectId; branchId: Types.ObjectId; revision: number; revisionNumber: number; effectiveFrom: string; currency: 'PKR'; components: Array<{code: string; kind: 'earning' | 'deduction'; amountMinor: number}>; grossMinor: number; deductionMinor: number; netMinor: number; status: string; preparedBy: Types.ObjectId; approvedBy: Types.ObjectId; approvedAt: Date; history: unknown[] };
const payrollRunModel = mongoose.model<RunRecord>('PayrollRun');
const payrollItemModel = mongoose.model<ItemRecord>('PayrollItem');
const payrollPayslipModel = mongoose.model<PayslipRecord>('PayrollPayslip');
const staffEmploymentModel = mongoose.model<EmploymentRecord>('StaffEmployment');
const compensationRevisionModel = mongoose.model<CompensationRecord>('CompensationRevision');

async function actor(role: TestRole, branchId: unknown, email: string): Promise<Actor> {
  const user = await User.create({
    fullName: email,
    email: `${email}@hfin1.test.invalid`,
    password: 'synthetic-test-password',
    role,
    ...(branchId ? { branchId } : {}),
  });
  const userId = String(user._id);
  const token = generateAccessToken(userId, role);
  await registerSession(userId, token, role);
  return { userId, role, token };
}

function configure() {
  const caps = {
    superAdmin: ['staff.employment.view', 'staff.employment.prepare', 'staff.employment.submit', 'staff.employment.approve', 'payroll.compensation.view', 'payroll.run.view'],
    principal: ['staff.employment.view', 'staff.employment.approve', 'payroll.compensation.view', 'payroll.compensation.approve', 'payroll.run.view', 'payroll.run.approve'],
    finance: ['staff.employment.view', 'payroll.compensation.view', 'payroll.compensation.prepare', 'payroll.compensation.submit', 'payroll.run.view', 'payroll.run.prepare', 'payroll.run.submit', 'staff.payslip.viewOwn'],
    teacher: ['staff.payslip.viewOwn'],
  };
  caps.principal.push('staff.payslip.viewOwn');
  const grants = [
    { userId: actors.superAdmin.userId, branchId: String(state.branch._id), capabilities: caps.superAdmin, maxAmountMinor: 10000000 },
    { userId: actors.principal.userId, branchId: String(state.branch._id), capabilities: caps.principal, maxAmountMinor: 10000000 },
    { userId: actors.finance.userId, branchId: String(state.branch._id), capabilities: caps.finance, maxAmountMinor: 10000000 },
    { userId: actors.teacher.userId, branchId: String(state.branch._id), capabilities: caps.teacher, maxAmountMinor: 10000000 },
    { userId: actors.foreignFinance.userId, branchId: String(state.foreign._id), capabilities: caps.finance, maxAmountMinor: 10000000 },
  ];
  process.env.H_FIN_1_AUTHORITY_JSON = JSON.stringify(grants);
  process.env.H_FIN_1_COMPONENTS_JSON = JSON.stringify([
    { code: 'base', kind: 'earning', maxAmountMinor: 10000000 },
    { code: 'withholding', kind: 'deduction', maxAmountMinor: 10000000 },
  ]);
}

const post = (path: string, body: unknown, who: Actor) => apiHttp(`/hfin1${path}`, who.token, body);
const get = (path: string, who?: Actor) => apiHttp(`/hfin1${path}`, who?.token ?? '');

before(async () => {
  await ensureFinanceIndexes();
  await ensureHfin1PayrollIndexes();
});

beforeEach(async () => {
  actors = {
    superAdmin: await actor('super_admin', undefined, `super-${oid()}`),
    principal: await actor('principal', state.branch._id, `principal-${oid()}`),
    finance: await actor('finance', state.branch._id, `finance-${oid()}`),
    teacher: await actor('teacher', state.branch._id, `teacher-${oid()}`),
    foreignFinance: await actor('finance', state.foreign._id, `foreign-finance-${oid()}`),
  };
  configure();
});

after(() => {
  if (originalAuthority === undefined) delete process.env.H_FIN_1_AUTHORITY_JSON;
  else process.env.H_FIN_1_AUTHORITY_JSON = originalAuthority;
  if (originalComponents === undefined) delete process.env.H_FIN_1_COMPONENTS_JSON;
  else process.env.H_FIN_1_COMPONENTS_JSON = originalComponents;
});

test('authenticated employment to approved compensation to monthly liability to owner payslip flow', async () => {
  assert.match(String(state.branch._id), /^[a-f\d]{24}$/i, 'isolated fixture Branch identifier is valid');
  const employmentResponse = await post('/employments', {
    userId: actors.teacher.userId,
    branchId: String(state.branch._id),
    effectiveFrom: '2026-01-01',
    reason: 'Synthetic approved position',
    operationId: operationId('employment_prepare'),
  }, actors.superAdmin);
  assert.equal(employmentResponse.status, 201, JSON.stringify(employmentResponse.json));
  const employment = employmentResponse.json.data;
  assert.equal(employment.status, 'draft');
  const submittedEmployment = await post(`/employments/${employment.id}/submit`, {
    branchId: String(state.branch._id), expectedRevision: 1, reason: 'Ready for independent review', operationId: operationId('employment_submit'),
  }, actors.superAdmin);
  assert.equal(submittedEmployment.status, 200, JSON.stringify(submittedEmployment.json));
  const principalCapabilities = await get('/capabilities', actors.principal);
  assert.equal(principalCapabilities.status, 200, JSON.stringify(principalCapabilities.json));
  assert.ok(principalCapabilities.json.data.capabilities.includes('staff.employment.approve'));
  const staleEmploymentDecision = await post(`/employments/${employment.id}/decision`, {
    branchId: String(state.branch._id), decision: 'approve', expectedRevision: 1, reason: 'Stale synthetic decision', operationId: operationId('employment_stale_decision'),
  }, actors.principal);
  assert.equal(staleEmploymentDecision.status, 409, JSON.stringify(staleEmploymentDecision.json));
  const selfApproval = await post(`/employments/${employment.id}/decision`, {
    branchId: String(state.branch._id), decision: 'approve', expectedRevision: 2, reason: 'Not independent', operationId: operationId('employment_self_approve'),
  }, actors.superAdmin);
  assert.equal(selfApproval.status, 403);
  const approvedEmployment = await post(`/employments/${employment.id}/decision`, {
    branchId: String(state.branch._id), decision: 'approve', expectedRevision: 2, reason: 'Independent synthetic approval', operationId: operationId('employment_approve'),
  }, actors.principal);
  assert.equal(approvedEmployment.status, 200, JSON.stringify(approvedEmployment.json));
  assert.equal(approvedEmployment.json.data.status, 'approved');

  const compensationResponse = await post('/compensation', {
    employmentId: employment.id, effectiveFrom: '2026-01-01',
    components: [{ code: 'base', kind: 'earning', amountMinor: 90000 }, { code: 'withholding', kind: 'deduction', amountMinor: 10000 }],
    reason: 'Synthetic fixed monthly compensation', operationId: operationId('comp_prepare'),
  }, actors.finance);
  assert.equal(compensationResponse.status, 201, JSON.stringify(compensationResponse.json));
  const compensation = compensationResponse.json.data;
  assert.equal(compensation.netMinor, 80000);
  const submittedComp = await post(`/compensation/${compensation.id}/submit`, { expectedRevision: 1, reason: 'Ready for approval', operationId: operationId('comp_submit') }, actors.finance);
  assert.equal(submittedComp.status, 200, JSON.stringify(submittedComp.json));
  const staleCompDecision = await post(`/compensation/${compensation.id}/decision`, { decision: 'approve', expectedRevision: 1, reason: 'Stale synthetic decision', operationId: operationId('comp_stale_decision') }, actors.principal);
  assert.equal(staleCompDecision.status, 409, JSON.stringify(staleCompDecision.json));
  const approvedComp = await post(`/compensation/${compensation.id}/decision`, { decision: 'approve', expectedRevision: 2, reason: 'Independent compensation approval', operationId: operationId('comp_approve') }, actors.principal);
  assert.equal(approvedComp.status, 200, JSON.stringify(approvedComp.json));
  assert.equal(approvedComp.json.data.status, 'approved');

  const preparedRun = await post('/payroll-runs', { periodKey: '2026-12', branchId: String(state.branch._id), operationId: operationId('run_prepare') }, actors.finance);
  assert.equal(preparedRun.status, 201, JSON.stringify(preparedRun.json));
  const run = preparedRun.json.data;
  assert.equal(run.itemCount, 1);
  assert.equal(run.totalGrossMinor, 90000);
  assert.equal(run.totalDeductionMinor, 10000);
  assert.equal(run.totalNetMinor, 80000);
  const validated = await post(`/payroll-runs/${run.id}/validate`, { branchId: String(state.branch._id), expectedRevision: 1, operationId: operationId('run_validate') }, actors.finance);
  assert.equal(validated.status, 200, JSON.stringify(validated.json));
  const submitted = await post(`/payroll-runs/${run.id}/submit`, { branchId: String(state.branch._id), expectedRevision: 2, expectedDigest: run.inputDigest, operationId: operationId('run_submit') }, actors.finance);
  assert.equal(submitted.status, 200, JSON.stringify(submitted.json));
  const staleRunDecision = await post(`/payroll-runs/${run.id}/decision`, { branchId: String(state.branch._id), decision: 'approve', expectedRevision: 2, expectedDigest: run.inputDigest, reason: 'Stale synthetic decision', operationId: operationId('run_stale_decision') }, actors.principal);
  assert.equal(staleRunDecision.status, 409, JSON.stringify(staleRunDecision.json));
  const runDecision = { branchId: String(state.branch._id), decision: 'approve', expectedRevision: 3, expectedDigest: run.inputDigest, reason: 'Independent synthetic payroll approval', operationId: operationId('run_approve') };
  const legacyPayslip = mongoose.model<{_id: Types.ObjectId; teacherId: Types.ObjectId; branchId: Types.ObjectId; period: string}>('StaffPayslip');
  const legacyId = new mongoose.Types.ObjectId();
  await mongoose.connection.db!.collection(legacyPayslip.collection.name).insertOne({
    _id: legacyId, teacherId: new mongoose.Types.ObjectId(actors.teacher.userId), branchId: state.foreign._id, period: '2026-12',
  });
  const priorBranchCollision = await post(`/payroll-runs/${run.id}/decision`, runDecision, actors.principal);
  assert.equal(priorBranchCollision.status, 409, JSON.stringify(priorBranchCollision.json));
  assert.equal(await payrollItemModel.countDocuments({ runId: run.id }), 0);
  assert.equal((await payrollRunModel.findById(run.id).lean())?.state, 'pending');
  await mongoose.connection.db!.collection(legacyPayslip.collection.name).deleteOne({ _id: legacyId });
  const approvedRun = await post(`/payroll-runs/${run.id}/decision`, runDecision, actors.principal);
  assert.equal(approvedRun.status, 200, JSON.stringify(approvedRun.json));
  assert.equal(approvedRun.json.data.state, 'approved');
  const items = await payrollItemModel.find({ runId: run.id }).lean();
  assert.equal(items.length, 1);
  assert.equal(items[0].netMinor, 80000);
  assert.equal(items[0].liabilityStatus, 'approved');
  assert.equal(items[0].payoutEligible, true);
  const own = await get('/my/payslips', actors.teacher);
  assert.equal(own.status, 200, JSON.stringify(own.json));
  assert.equal(own.json.data.items.length, 1);
  assert.equal(own.json.data.items[0].netMinor, 80000);
  assert.equal(own.json.data.items[0].paymentStatus, 'not_recorded');
  assert.equal(own.json.data.items[0].status, 'released');
  const foreign = await get(`/my/payslips/${own.json.data.items[0].id}`, actors.finance);
  assert.equal(foreign.status, 404);
  const generated = await payrollPayslipModel.findById(own.json.data.items[0].id).lean();
  assert.equal(generated?.paymentStatus, 'not_recorded');
});

test('missing configuration, unauthenticated requests, wrong role and Branch grants deny writes', async () => {
  assert.match(String(state.branch._id), /^[a-f\d]{24}$/i, 'isolated fixture Branch identifier is valid');
  delete process.env.H_FIN_1_AUTHORITY_JSON;
  const missingGrant = await post('/employments', { userId: actors.teacher.userId, branchId: String(state.branch._id), effectiveFrom: '2026-01-01', reason: 'No grant test', operationId: operationId('no_grant') }, actors.superAdmin);
  assert.equal(missingGrant.status, 403, JSON.stringify(missingGrant.json));
  configure();
  assert.equal((await get('/capabilities')).status, 401);
  const wrongRole = await post('/employments', { userId: actors.teacher.userId, branchId: String(state.branch._id), effectiveFrom: '2026-01-01', reason: 'Wrong role test', operationId: operationId('wrong_role') }, actors.teacher);
  assert.equal(wrongRole.status, 403, JSON.stringify(wrongRole.json));
  assert.equal((await post('/payroll-runs', { periodKey: '2026-12', branchId: String(state.branch._id), operationId: operationId('foreign_branch') }, actors.foreignFinance)).status, 403);
  assert.equal((await get('/employments', actors.principal)).status, 200);
  await Session.updateOne({ token: actors.principal.token, isRevoked: false }, { $set: { isRevoked: true } });
  assert.equal((await get('/employments', actors.principal)).status, 401);
});

test('H-FIN persistence models are not service exports and reject writes outside authorized transactions', async () => {
  const exportedNames = Object.keys(hfin1Service);
  assert.equal(exportedNames.some(name => /model|writer|permit|persistencecontext/i.test(name)), false);
  const model = payrollRunModel;
  const previousCount = await model.countDocuments({});
  await assert.rejects(
    model.updateOne({ _id: new mongoose.Types.ObjectId() }, { $set: { state: 'approved' } }),
    /H-FIN persistence writes require an authorized service transaction/,
  );
  assert.equal(await model.countDocuments({}), previousCount);
  await assert.rejects(
    model.insertMany([{ _id: new mongoose.Types.ObjectId(), state: 'approved' }]),
    /H-FIN persistence writes require an authorized service transaction/,
  );
  assert.equal(await model.countDocuments({}), previousCount);
});

test('own payslip reads require an explicit persisted role and Branch capability grant', async () => {
  const grants = JSON.parse(process.env.H_FIN_1_AUTHORITY_JSON ?? '[]') as Array<{ userId: string; capabilities: string[] }>;
  process.env.H_FIN_1_AUTHORITY_JSON = JSON.stringify(grants.map(grant => grant.userId === actors.teacher.userId
    ? { ...grant, capabilities: grant.capabilities.filter(capability => capability !== 'staff.payslip.viewOwn') }
    : grant));
  const denied = await get('/my/payslips', actors.teacher);
  assert.equal(denied.status, 403, JSON.stringify(denied.json));
});

test('payroll replay is idempotent, conflicting replay is rejected, and zero-net liability is never payout eligible', async () => {
  // Deliberately unreachable approved source state: use raw writes only in the
  // isolated MongoMemory replica-set fixture, never through production APIs.
  const employmentId = new mongoose.Types.ObjectId();
  const compensationId = new mongoose.Types.ObjectId();
  await mongoose.connection.db!.collection(staffEmploymentModel.collection.name).insertOne({
    _id: employmentId, userId: new mongoose.Types.ObjectId(actors.teacher.userId), branchId: state.branch._id,
    eligibleRoleAtApproval: 'teacher', effectiveFrom: '2026-01-01', status: 'approved', revision: 1,
    preparedBy: new mongoose.Types.ObjectId(actors.superAdmin.userId), approvedBy: new mongoose.Types.ObjectId(actors.principal.userId), approvedAt: new Date(), history: [],
  });
  await mongoose.connection.db!.collection(compensationRevisionModel.collection.name).insertOne({
    _id: compensationId, employmentId, userId: new mongoose.Types.ObjectId(actors.teacher.userId), branchId: state.branch._id,
    revision: 1, revisionNumber: 1, effectiveFrom: '2026-01-01', currency: 'PKR',
    components: [{ code: 'base', kind: 'earning', amountMinor: 0 }], grossMinor: 0, deductionMinor: 0, netMinor: 0,
    status: 'approved', preparedBy: new mongoose.Types.ObjectId(actors.finance.userId), approvedBy: new mongoose.Types.ObjectId(actors.principal.userId), approvedAt: new Date(), history: [],
  });
  assert.equal(await staffEmploymentModel.countDocuments({ _id: employmentId, status: 'approved' }), 1);
  const compensation = await compensationRevisionModel.findById(compensationId).lean();
  assert.equal(compensation?.netMinor, 0);
  const createPayload = { periodKey: '2026-12', branchId: String(state.branch._id), operationId: operationId('zero_run') };
  const [first, concurrentReplay] = await Promise.all([
    post('/payroll-runs', createPayload, actors.finance),
    post('/payroll-runs', createPayload, actors.finance),
  ]);
  assert.equal(first.status, 201, JSON.stringify(first.json));
  assert.equal(concurrentReplay.status, 201, JSON.stringify(concurrentReplay.json));
  assert.equal(concurrentReplay.json.data.id, first.json.data.id);
  const line = first.json.data.items[0];
  assert.equal(line.netMinor, 0);
  const replay = await post('/payroll-runs', { periodKey: '2026-12', branchId: String(state.branch._id), operationId: operationId('zero_run') }, actors.finance);
  assert.equal(replay.status, 201, JSON.stringify(replay.json));
  assert.equal(replay.json.data.id, first.json.data.id);
  assert.equal(await payrollRunModel.countDocuments({ branchId: state.branch._id, periodKey: '2026-12' }), 1);
  const changedReplay = await post('/payroll-runs', { periodKey: '2026-11', branchId: String(state.branch._id), operationId: operationId('zero_run') }, actors.finance);
  assert.equal(changedReplay.status, 409, JSON.stringify(changedReplay.json));

  const validated = await post(`/payroll-runs/${first.json.data.id}/validate`, { branchId: String(state.branch._id), expectedRevision: 1, operationId: operationId('zero_validate') }, actors.finance);
  assert.equal(validated.status, 200, JSON.stringify(validated.json));
  const submitted = await post(`/payroll-runs/${first.json.data.id}/submit`, { branchId: String(state.branch._id), expectedRevision: 2, expectedDigest: first.json.data.inputDigest, operationId: operationId('zero_submit') }, actors.finance);
  assert.equal(submitted.status, 200, JSON.stringify(submitted.json));
  const submittedRow = await payrollRunModel.findById(first.json.data.id).lean();
  assert.equal(submittedRow?.state, 'pending');
  assert.notEqual(String(submittedRow?.preparedBy), actors.principal.userId);
  assert.notEqual(String(submittedRow?.submittedBy), actors.principal.userId);
  assert.equal((submittedRow?.items as Array<{ userId: unknown }>).every(item => String(item.userId) !== actors.principal.userId), true);
  const principalPayrollCapabilities = await get('/capabilities', actors.principal);
  assert.ok(principalPayrollCapabilities.json.data.capabilities.includes('payroll.run.approve'), JSON.stringify(principalPayrollCapabilities.json));
  const approved = await post(`/payroll-runs/${first.json.data.id}/decision`, { branchId: String(state.branch._id), decision: 'approve', expectedRevision: 3, expectedDigest: first.json.data.inputDigest, reason: 'Approve auditable zero-net salary liability', operationId: operationId('zero_approve') }, actors.principal);
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  const items = await payrollItemModel.find({ runId: first.json.data.id }).lean();
  assert.equal(items.length, 1);
  assert.equal(items[0].liabilityStatus, 'approved');
  assert.equal(items[0].grossMinor, 0);
  assert.equal(items[0].netMinor, 0);
  assert.equal(items[0].payoutEligible, false);
  const duplicateEntitlement = await post('/payroll-runs', { periodKey: '2026-12', branchId: String(state.branch._id), operationId: operationId('zero_second_run') }, actors.finance);
  assert.equal(duplicateEntitlement.status, 409, JSON.stringify(duplicateEntitlement.json));
});
