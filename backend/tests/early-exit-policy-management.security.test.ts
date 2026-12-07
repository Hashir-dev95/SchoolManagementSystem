import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import User from '../src/models/user';
import Session from '../src/models/session';
import { EarlyExitPolicyRevision, ensureEarlyExitPolicyIndexes } from '../src/models/earlyExitPolicyRevision';
import { CustodyPolicyRevision } from '../src/models/custodyPolicyRevision';
import { earlyExitPolicyState, parseEarlyExitPolicyConfiguration } from '../src/services/early-exit-policy-management.service';
import { prepareEarlyExitPolicy, decideEarlyExitPolicy } from '../src/services/early-exit-policy-management.service';
import { prepareCustodyPolicy, decideCustodyPolicy } from '../src/services/custody-policy-management.service';
import { generateAccessToken } from '../src/services/jwt.service';
import { oid, state } from './helpers/parent-workspace.fixture';
import { apiHttp } from './helpers/student-workspace.fixture';

type Manager = {
  identity: { userId: string; role: 'super_admin' };
  token: string;
  branchId: string;
};
const branchId = () => String(state.branch._id);
const policyConfiguration = { separationOfDuties: 'required' as const, authority: 'administrative_only' as const };
const reason = 'Synthetic Early Exit policy lifecycle reason';
const oldEnv = {
  management: process.env.EARLY_EXIT_POLICY_MANAGEMENT_JSON,
  binding: process.env.EARLY_EXIT_SCHOOL_AUTHORIZATION_BINDINGS_JSON,
  custody: process.env.CUSTODY_POLICY_MANAGEMENT_JSON,
};
async function manager(): Promise<Manager> {
  const user = await User.create({ fullName: 'Synthetic policy manager', email: `${oid()}@test.invalid`, password: 'test-only', role: 'super_admin', isActive: true });
  const token = generateAccessToken(String(user._id), 'super_admin');
  await Session.create({ token, userId: user._id, role: 'super_admin', isRevoked: false });
  return { identity: { userId: String(user._id), role: 'super_admin' }, token, branchId: branchId() };
}
function grants(rows: Array<{ actor: Manager; actions: string[] }>) {
  process.env.EARLY_EXIT_POLICY_MANAGEMENT_JSON = JSON.stringify(rows.map(row => ({ userId: row.actor.identity.userId, branchId: row.actor.branchId, actions: row.actions })));
}
function trustedBinding(policy: { policyId: string; revision: number; configurationDigest: string }, branch = branchId(), bindingState: 'active' | 'withdrawn' = 'active') {
  process.env.EARLY_EXIT_SCHOOL_AUTHORIZATION_BINDINGS_JSON = JSON.stringify([{
    branchId: branch,
    policyId: policy.policyId,
    revision: policy.revision,
    configurationDigest: policy.configurationDigest,
    approvalReference: 'SYNTHETIC-SCHOOL-AUTH-REF',
    state: bindingState,
  }]);
}
async function makeSubmitted(preparer: Manager) {
  const prepared = await prepareEarlyExitPolicy(preparer, { configuration: policyConfiguration, reason });
  await decideEarlyExitPolicy(preparer, { policyId: prepared.id, expectedRevision: prepared.revision, action: 'submit', reason });
  return prepared;
}

before(async () => { await ensureEarlyExitPolicyIndexes(); });
beforeEach(() => {
  delete process.env.EARLY_EXIT_POLICY_MANAGEMENT_JSON;
  delete process.env.EARLY_EXIT_SCHOOL_AUTHORIZATION_BINDINGS_JSON;
  delete process.env.CUSTODY_POLICY_MANAGEMENT_JSON;
});
after(async () => {
  for (const [key, value] of Object.entries({
    EARLY_EXIT_POLICY_MANAGEMENT_JSON: oldEnv.management,
    EARLY_EXIT_SCHOOL_AUTHORIZATION_BINDINGS_JSON: oldEnv.binding,
    CUSTODY_POLICY_MANAGEMENT_JSON: oldEnv.custody,
  })) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

test('strict administrative-only configuration and authenticated management API fail closed', async () => {
  assert.deepEqual(parseEarlyExitPolicyConfiguration(policyConfiguration), policyConfiguration);
  assert.equal(parseEarlyExitPolicyConfiguration({ ...policyConfiguration, releaseEnabled: true }), null);
  assert.equal(parseEarlyExitPolicyConfiguration({ separationOfDuties: 'not_configured', authority: 'administrative_only' }), null);
  assert.equal((await apiHttp('/admin/early-exit-policies/capabilities', '')).status, 401);
  const principal = await User.create({ fullName: 'Synthetic Principal', email: `${oid()}@test.invalid`, password: 'test-only', role: 'principal', branchId: state.branch._id, isActive: true });
  const principalToken = generateAccessToken(String(principal._id), 'principal');
  await Session.create({ token: principalToken, userId: principal._id, role: 'principal', isRevoked: false });
  assert.equal((await apiHttp('/admin/early-exit-policies/capabilities', principalToken)).status, 403);
  assert.equal(await EarlyExitPolicyRevision.countDocuments(), 0);
});

test('Branch-scoped lifecycle requires independent trusted school binding and separate actors', async () => {
  const preparer = await manager(), approver = await manager(), activator = await manager();
  grants([
    { actor: preparer, actions: ['prepare', 'read', 'approve'] },
    { actor: approver, actions: ['approve', 'read'] },
    { actor: activator, actions: ['activate', 'read'] },
  ]);
  const caps = await apiHttp('/admin/early-exit-policies/capabilities', preparer.token);
  assert.equal(caps.status, 200);
  assert.deepEqual(caps.json.data.branches[0].actions, ['prepare', 'read', 'approve']);
  const draftResponse = await apiHttp('/admin/early-exit-policies', preparer.token, { branchId: preparer.branchId, configuration: policyConfiguration, reason });
  assert.equal(draftResponse.status, 201);
  const draft = draftResponse.json.data;
  assert.equal(draft.scope, 'early_exit_administrative_decisions');
  assert.equal(draft.schoolAuthorizationBindingAvailable, false);
  const submit = await apiHttp(`/admin/early-exit-policies/${draft.id}/actions/submit`, preparer.token, { branchId: preparer.branchId, expectedRevision: 1, reason });
  assert.equal(submit.status, 200);
  assert.equal((await apiHttp(`/admin/early-exit-policies/${draft.id}/actions/approve`, preparer.token, { branchId: preparer.branchId, expectedRevision: 1, reason })).status, 403);
  assert.equal((await apiHttp(`/admin/early-exit-policies/${draft.id}/actions/approve`, approver.token, { branchId: approver.branchId, expectedRevision: 1, reason })).status, 403);
  trustedBinding(draft);
  assert.equal((await apiHttp(`/admin/early-exit-policies/${draft.id}/actions/approve`, preparer.token, { branchId: preparer.branchId, expectedRevision: 1, reason })).status, 403);
  const approved = await apiHttp(`/admin/early-exit-policies/${draft.id}/actions/approve`, approver.token, { branchId: approver.branchId, expectedRevision: 1, reason });
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  assert.equal(approved.json.data.schoolAuthorizationBindingAvailable, true);
  assert.equal((await apiHttp(`/admin/early-exit-policies/${draft.id}/actions/activate`, approver.token, { branchId: approver.branchId, expectedRevision: 1, reason })).status, 403);
  const active = await apiHttp(`/admin/early-exit-policies/${draft.id}/actions/activate`, activator.token, { branchId: activator.branchId, expectedRevision: 1, reason });
  assert.equal(active.status, 200, JSON.stringify(active.json));
  assert.equal(active.json.data.status, 'active');
  const detail = await apiHttp(`/admin/early-exit-policies/${draft.id}?branchId=${preparer.branchId}`, preparer.token);
  assert.equal(detail.status, 200);
  assert.equal(detail.json.data.history.length, 4);
  assert.equal('schoolApprovalReference' in detail.json.data, false);
  assert.equal((await apiHttp(`/admin/early-exit-policies/${draft.id}?branchId=${String(state.foreign._id)}`, preparer.token)).status, 403);
  const persisted = await EarlyExitPolicyRevision.findById(draft.id).select('+history +schoolApprovalReference').orFail();
  assert.equal(persisted.approvedBy?.toString(), approver.identity.userId);
  assert.equal(persisted.activatedBy?.toString(), activator.identity.userId);
  assert.equal(await EarlyExitPolicyRevision.countDocuments({ branchId: state.branch._id, status: 'active' }), 1);
});

test('withdrawn or mismatched deployment binding denies activation and decision-time policy use', async () => {
  const preparer = await manager(), approver = await manager(), activator = await manager();
  grants([{ actor: preparer, actions: ['prepare', 'read'] }, { actor: approver, actions: ['approve'] }, { actor: activator, actions: ['activate'] }]);
  const draft = await makeSubmitted(preparer);
  trustedBinding({ ...draft, configurationDigest: 'f'.repeat(64) });
  await assert.rejects(decideEarlyExitPolicy(approver, { policyId: draft.id, expectedRevision: 1, action: 'approve', reason }), { code: 'school_authorization' });
  trustedBinding(draft, branchId(), 'withdrawn');
  await assert.rejects(decideEarlyExitPolicy(approver, { policyId: draft.id, expectedRevision: 1, action: 'approve', reason }), { code: 'school_authorization' });
  const withdrawn = await decideEarlyExitPolicy(preparer, { policyId: draft.id, expectedRevision: 1, action: 'withdraw', reason });
  assert.equal(withdrawn.status, 'withdrawn');
  assert.equal(await EarlyExitPolicyRevision.countDocuments({ status: 'active' }), 0);
});

test('approved policy content is immutable and direct document persistence is denied', async () => {
  const preparer = await manager(), approver = await manager();
  grants([{ actor: preparer, actions: ['prepare', 'read'] }, { actor: approver, actions: ['approve'] }]);
  const draft = await makeSubmitted(preparer);
  trustedBinding(draft);
  await decideEarlyExitPolicy(approver, { policyId: draft.id, expectedRevision: 1, action: 'approve', reason });
  const document = await EarlyExitPolicyRevision.findById(draft.id).select('+history +schoolApprovalReference').orFail();
  document.configuration = { separationOfDuties: 'not_configured', authority: 'administrative_only' };
  assert.throws(() => document.save(), /authorized lifecycle service/);
  const retained = await EarlyExitPolicyRevision.findById(draft.id).select('+history').lean();
  assert.equal(retained?.status, 'approved');
  assert.deepEqual(retained?.configuration, policyConfiguration);
  assert.deepEqual(retained?.history.map(event => event.action), ['draft_created', 'submitted_for_approval', 'approved']);
});

test('concurrent activation yields one Branch policy and one conflict', async () => {
  const preparer = await manager(), approver = await manager(), activatorOne = await manager(), activatorTwo = await manager();
  grants([
    { actor: preparer, actions: ['prepare'] },
    { actor: approver, actions: ['approve'] },
    { actor: activatorOne, actions: ['activate'] },
    { actor: activatorTwo, actions: ['activate'] },
  ]);
  const draft = await makeSubmitted(preparer);
  trustedBinding(draft);
  await decideEarlyExitPolicy(approver, { policyId: draft.id, expectedRevision: 1, action: 'approve', reason });
  const results = await Promise.allSettled([
    decideEarlyExitPolicy(activatorOne, { policyId: draft.id, expectedRevision: 1, action: 'activate', reason }),
    decideEarlyExitPolicy(activatorTwo, { policyId: draft.id, expectedRevision: 1, action: 'activate', reason }),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected').length, 1);
  assert.equal(await EarlyExitPolicyRevision.countDocuments({ branchId: state.branch._id, status: 'active' }), 1);
  const history = await EarlyExitPolicyRevision.findById(draft.id).select('+history').orFail();
  assert.equal(history.history.filter(event => event.action === 'activated').length, 1);
});

test('an active custody policy cannot satisfy Early Exit policy authority', async () => {
  const custodyPreparer = await manager(), custodyApprover = await manager(), custodyActivator = await manager();
  process.env.CUSTODY_POLICY_MANAGEMENT_JSON = JSON.stringify([
    { userId: custodyPreparer.identity.userId, branchId: custodyPreparer.branchId, actions: ['prepare'] },
    { userId: custodyApprover.identity.userId, branchId: custodyApprover.branchId, actions: ['approve'] },
    { userId: custodyActivator.identity.userId, branchId: custodyActivator.branchId, actions: ['activate'] },
  ]);
  const custodyDraft = await prepareCustodyPolicy(custodyPreparer, { configuration: { separationOfDuties: 'not_configured', validityDays: null }, reason });
  await decideCustodyPolicy(custodyPreparer, { policyId: custodyDraft.id, expectedRevision: 1, action: 'submit', reason });
  await decideCustodyPolicy(custodyApprover, { policyId: custodyDraft.id, expectedRevision: 1, action: 'approve', reason, approvalReference: 'SYNTHETIC-CUSTODY-REF' });
  await decideCustodyPolicy(custodyActivator, { policyId: custodyDraft.id, expectedRevision: 1, action: 'activate', reason });
  assert.equal(await CustodyPolicyRevision.countDocuments({ branchId: state.branch._id, status: 'active' }), 1);
  assert.equal(await EarlyExitPolicyRevision.countDocuments({ branchId: state.branch._id, status: 'active' }), 0);
  assert.equal(await earlyExitPolicyState(branchId()), 'unconfigured');
});
