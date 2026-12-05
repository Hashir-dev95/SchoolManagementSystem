import assert from 'node:assert/strict';
import {after, beforeEach, test} from 'node:test';
import User from '../src/models/user';
import Session from '../src/models/session';
import Branch from '../src/models/branch';
import {CustodyVerifierGrant, ensureCustodyVerifierIndexes} from '../src/models/custodyVerifierGrant';
import {generateAccessToken} from '../src/services/jwt.service';
import {evaluateCustodyVerifierGrant} from '../src/services/custody-policy-foundation.service';
import {apiHttp, oid, put, state} from './helpers/student-workspace.fixture';

const prior = process.env.CUSTODY_VERIFIER_GRANT_MANAGEMENT_JSON;
const priorDays = process.env.CUSTODY_VERIFIER_GRANT_MAX_DAYS;
beforeEach(() => { delete process.env.CUSTODY_VERIFIER_GRANT_MANAGEMENT_JSON; delete process.env.CUSTODY_VERIFIER_GRANT_MAX_DAYS; });
after(() => {
  if (prior === undefined) delete process.env.CUSTODY_VERIFIER_GRANT_MANAGEMENT_JSON;
  else process.env.CUSTODY_VERIFIER_GRANT_MANAGEMENT_JSON = prior;
  if (priorDays === undefined) delete process.env.CUSTODY_VERIFIER_GRANT_MAX_DAYS;
  else process.env.CUSTODY_VERIFIER_GRANT_MAX_DAYS = priorDays;
});

async function setup() {
  const admin = await User.create({fullName: 'Synthetic Admin', email: 'grant-http-admin@test.invalid', password: 'test-private', role: 'super_admin'});
  const principal = await User.create({fullName: 'Synthetic Principal', email: 'grant-http-principal@test.invalid', password: 'test-private', role: 'principal', branchId: state.branch._id});
  const token = generateAccessToken(String(admin._id), 'super_admin');
  const login = await put(Session, {token, userId: admin._id, role: 'super_admin', isRevoked: false});
  const root = '/admin/verifier-grants';
  const selected = `branchId=${state.branch._id}&scope=student_custody`;
  const body = {branchId: String(state.branch._id), scope: 'student_custody', targetUserId: String(principal._id), requestedDays: 5};
  return {admin, principal, token, login, root, selected, body};
}
function configure(adminId: string, branchId: string, studentCustody = ['issue', 'read', 'revoke'], collectorIdentity: string[] = []) {
  process.env.CUSTODY_VERIFIER_GRANT_MANAGEMENT_JSON = JSON.stringify([{superAdminUserId: adminId, branchId, studentCustody, collectorIdentity}]);
}

test('authorized HTTP capabilities, eligible Principal, issue, list, detail and transfer-safe revoke', async () => {
  const {admin, principal, token, root, selected, body} = await setup();
  configure(String(admin._id), String(state.branch._id));
  const capabilities = await apiHttp(`${root}/capabilities`, token);
  assert.equal(capabilities.status, 200);
  assert.deepEqual(capabilities.json.data.branches.map((branch: {id: string}) => branch.id), [String(state.branch._id)]);
  assert.equal(capabilities.json.data.maxValidityDays, 90);
  assert.deepEqual(capabilities.json.data.branches[0].categories[0].actions, ['issue', 'read', 'revoke']);
  assert.equal(JSON.stringify(capabilities.json).includes('superAdminUserId'), false);
  const eligible = await apiHttp(`${root}/eligible-principals?${selected}`, token);
  assert.equal(eligible.status, 200);
  assert.deepEqual(eligible.json.data, [{id: String(principal._id), name: principal.fullName}]);
  const created = await apiHttp(root, token, body);
  assert.equal(created.status, 201);
  const grantId = created.json.data.id as string;
  const listed = await apiHttp(`${root}?${selected}&limit=1`, token);
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.json.data.map((grant: {id: string}) => grant.id), [grantId]);
  assert.equal(listed.json.data[0].principalName, principal.fullName);
  const detail = await apiHttp(`${root}/${grantId}?${selected}`, token);
  assert.equal(detail.status, 200);
  assert.deepEqual(detail.json.data.history.map((event: {action: string}) => event.action), ['created']);
  principal.branchId = state.foreign._id; await principal.save();
  const revoked = await apiHttp(`${root}/${grantId}/revoke`, token,
    {branchId: body.branchId, scope: body.scope, expectedRevision: 1, reason: 'Principal transferred to another Branch'});
  assert.equal(revoked.status, 200);
  assert.equal(revoked.json.data.status, 'revoked');
  assert.equal((await CustodyVerifierGrant.findById(grantId).orFail()).revision, 2);
});

test('missing config, unauthorized roles, missing token and revoked session fail closed', async () => {
  const {admin, principal, token, login, root, body} = await setup();
  assert.equal((await apiHttp(`${root}/capabilities`, token)).status, 403);
  assert.equal((await apiHttp(root, token, body)).status, 403);
  assert.equal((await apiHttp(`${root}/capabilities`, '')).status, 401);
  const principalToken = generateAccessToken(String(principal._id), 'principal');
  await put(Session, {token: principalToken, userId: principal._id, role: 'principal', isRevoked: false});
  configure(String(admin._id), body.branchId);
  assert.equal((await apiHttp(`${root}/capabilities`, principalToken)).status, 403);
  assert.equal((await apiHttp(root, principalToken, body)).status, 403);
  await Session.collection.updateOne({_id: login._id}, {$set: {isRevoked: true}});
  assert.equal((await apiHttp(`${root}/capabilities`, token)).status, 401);
  assert.equal(await CustodyVerifierGrant.countDocuments(), 0);
});

test('capabilities skip inactive configured Branches without hiding another authorized active Branch', async () => {
  const {admin, token, root} = await setup();
  const active = state.foreign;
  process.env.CUSTODY_VERIFIER_GRANT_MANAGEMENT_JSON = JSON.stringify([
    {superAdminUserId: String(admin._id), branchId: String(state.branch._id), studentCustody: ['read'], collectorIdentity: []},
    {superAdminUserId: String(admin._id), branchId: String(active._id), studentCustody: ['read'], collectorIdentity: []},
  ]);
  await Branch.collection.updateOne({_id: state.branch._id}, {$set: {isActive: false}});
  const response = await apiHttp(`${root}/capabilities`, token);
  assert.equal(response.status, 200);
  assert.deepEqual(response.json.data.branches.map((branch: {id: string}) => branch.id), [String(active._id)]);
});

test('foreign Branch, category and action-specific authority do not reveal grant data', async () => {
  const {admin, token, root, selected, body} = await setup();
  configure(String(admin._id), body.branchId, ['issue', 'read']);
  const created = await apiHttp(root, token, body);
  assert.equal(created.status, 201);
  const grantId = created.json.data.id as string;
  assert.equal((await apiHttp(`${root}/${grantId}?branchId=${state.foreign._id}&scope=student_custody`, token)).status, 403);
  assert.equal((await apiHttp(`${root}/${grantId}?branchId=${body.branchId}&scope=collector_identity`, token)).status, 403);
  const deniedRevoke = await apiHttp(`${root}/${grantId}/revoke`, token,
    {branchId: body.branchId, scope: body.scope, expectedRevision: 1, reason: 'Synthetic requested revocation'});
  assert.equal(deniedRevoke.status, 403);
  assert.equal((await CustodyVerifierGrant.findById(grantId).orFail()).status, 'active');
  configure(String(admin._id), body.branchId);
  assert.equal((await apiHttp(`${root}/${grantId}?${selected.replace('student_custody', 'collector_identity')}`, token)).status, 403);
});

test('malformed requests, ineligible targets, excessive validity and stale revisions are rejected', async () => {
  const {admin, token, root, body} = await setup();
  configure(String(admin._id), body.branchId);
  assert.equal((await apiHttp(root, token, {...body, createdBy: String(admin._id)})).status, 400);
  assert.equal((await apiHttp(root, token, {...body, requestedDays: 91})).status, 400);
  assert.equal((await apiHttp(root, token, {...body, targetUserId: String(state.user._id)})).status, 404);
  assert.equal((await apiHttp(root, token, {...body, targetUserId: String(oid())})).status, 404);
  assert.equal((await apiHttp(`${root}?branchId=bad&scope=student_custody`, token)).status, 400);
  assert.equal((await apiHttp(`${root}/eligible-principals?branchId=${body.branchId}&scope=collector_identity`, token)).status, 403);
  const created = await apiHttp(root, token, body);
  assert.equal(created.status, 201);
  assert.equal((await apiHttp(root, token, body)).status, 409);
  assert.equal((await apiHttp(`${root}/${created.json.data.id}/revoke`, token,
    {branchId: body.branchId, scope: body.scope, expectedRevision: 2, reason: 'Stale attempted revocation'})).status, 409);
  assert.equal((await CustodyVerifierGrant.findById(created.json.data.id).orFail()).revision, 1);
});

test('concurrent HTTP issuance has one winner and evaluator remains deny-only', async () => {
  const {admin, principal, token, root, body} = await setup();
  configure(String(admin._id), body.branchId);
  await ensureCustodyVerifierIndexes();
  const responses = await Promise.all([apiHttp(root, token, body), apiHttp(root, token, body)]);
  assert.deepEqual(responses.map(item => item.status).sort(), [201, 409]);
  assert.equal(await CustodyVerifierGrant.countDocuments(), 1);
  const principalToken = generateAccessToken(String(principal._id), 'principal');
  const login = await put(Session, {token: principalToken, userId: principal._id, role: 'principal', isRevoked: false});
  const decision = await evaluateCustodyVerifierGrant({userId: String(principal._id), branchId: body.branchId,
    scope: 'student_custody', sessionId: String(login._id)});
  assert.equal(decision.allowed, false);
});
