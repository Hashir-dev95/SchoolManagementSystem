import assert from 'node:assert/strict';
import { beforeEach, after, test } from 'node:test';
import mongoose from 'mongoose';
import User from '../src/models/user';
import Session from '../src/models/session';
import { CustodyVerifierGrant, ensureCustodyVerifierIndexes } from '../src/models/custodyVerifierGrant';
import { generateAccessToken } from '../src/services/jwt.service';
import { evaluateCustodyVerifierGrant } from '../src/services/custody-policy-foundation.service';
import { issueVerifierGrant, getVerifierGrant, listVerifierGrants, revokeVerifierGrant, VerifierGrantManagementError } from '../src/services/custody-verifier-grant-management.service';
import { oid, put, state } from './helpers/student-workspace.fixture';

const oldPolicy = process.env.CUSTODY_VERIFIER_GRANT_MANAGEMENT_JSON;
const oldMaximum = process.env.CUSTODY_VERIFIER_GRANT_MAX_DAYS;
beforeEach(() => { delete process.env.CUSTODY_VERIFIER_GRANT_MANAGEMENT_JSON; delete process.env.CUSTODY_VERIFIER_GRANT_MAX_DAYS; });
after(() => {
  if (oldPolicy === undefined) delete process.env.CUSTODY_VERIFIER_GRANT_MANAGEMENT_JSON;
  else process.env.CUSTODY_VERIFIER_GRANT_MANAGEMENT_JSON = oldPolicy;
  if (oldMaximum === undefined) delete process.env.CUSTODY_VERIFIER_GRANT_MAX_DAYS;
  else process.env.CUSTODY_VERIFIER_GRANT_MAX_DAYS = oldMaximum;
});

async function setup() {
  const admin = await User.create({ fullName: 'Synthetic Administrator', email: 'grant-admin@test.invalid', password: 'synthetic-private', role: 'super_admin' });
  const target = await User.create({ fullName: 'Synthetic Principal', email: 'grant-principal@test.invalid', password: 'synthetic-private', role: 'principal', branchId: state.branch._id });
  const token = generateAccessToken(String(admin._id), 'super_admin');
  const login = await put(Session, { token, userId: admin._id, role: 'super_admin', isRevoked: false });
  const base = { identity: { userId: String(admin._id), role: 'super_admin' as const }, token, branchId: String(state.branch._id), scope: 'student_custody' as const };
  return { admin, target, login, base };
}

function configure(adminId: string, branchId: string, studentCustody: string[] = ['issue', 'read', 'revoke'], collectorIdentity: string[] = []) {
  process.env.CUSTODY_VERIFIER_GRANT_MANAGEMENT_JSON = JSON.stringify([{ superAdminUserId: adminId, branchId, studentCustody, collectorIdentity }]);
}
const denied = (code: string) => (error: unknown) => error instanceof VerifierGrantManagementError && error.code === code;

test('configured Super Admin issues, retrieves, lists and revokes one scoped Principal grant', async () => {
  const { admin, target, base } = await setup();
  configure(String(admin._id), base.branchId);
  const issued = await issueVerifierGrant({ ...base, targetUserId: String(target._id), requestedDays: 5 });
  assert.equal(issued.revision, 1); assert.equal(issued.status, 'active'); assert.equal(issued.scope, 'student_custody');
  const targetToken = generateAccessToken(String(target._id), 'principal');
  const targetSession = await put(Session, { token: targetToken, userId: target._id, role: 'principal', isRevoked: false });
  assert.deepEqual(await evaluateCustodyVerifierGrant({ userId: String(target._id), branchId: base.branchId, scope: base.scope, sessionId: String(targetSession._id) }), { allowed: false, reason: 'policy_unapproved' });
  assert.deepEqual(await evaluateCustodyVerifierGrant({ userId: String(target._id), branchId: base.branchId, scope: base.scope,
    sessionId: String(targetSession._id), now: new Date(Date.now() + 6 * 86400000) }), { allowed: false, reason: 'grant_expired' });
  assert.equal((await getVerifierGrant({ ...base, grantId: issued.id })).id, issued.id);
  assert.deepEqual((await getVerifierGrant({ ...base, grantId: issued.id })).history.map(item => item.action), ['created']);
  assert.equal((await listVerifierGrants(base)).length, 1);
  const revoked = await revokeVerifierGrant({ ...base, grantId: issued.id, expectedRevision: 1, reason: 'Synthetic authorization withdrawn' });
  assert.equal(revoked.status, 'revoked'); assert.equal(revoked.revision, 2);
  const stored = await CustodyVerifierGrant.findById(issued.id).select('+history').orFail();
  assert.deepEqual(stored.history.map(item => item.revision), [1, 2]);
  assert.deepEqual(stored.history.map(item => item.action), ['created', 'revoked']);
  assert.deepEqual((await getVerifierGrant({ ...base, grantId: issued.id })).history.map(item => item.action), ['created', 'revoked']);
  await assert.rejects(revokeVerifierGrant({ ...base, grantId: issued.id, expectedRevision: 1, reason: 'Synthetic authorization withdrawn' }), denied('conflict'));
  assert.deepEqual(await evaluateCustodyVerifierGrant({ userId: String(target._id), branchId: base.branchId, scope: base.scope, sessionId: String(targetSession._id) }), { allowed: false, reason: 'grant_unavailable' });
});

test('role alone and malformed or revoked configuration deny issuance without writes', async () => {
  const { admin, target, base } = await setup();
  const issue = () => issueVerifierGrant({ ...base, targetUserId: String(target._id), requestedDays: 5 });
  await assert.rejects(issue(), denied('management_authority_unconfigured'));
  process.env.CUSTODY_VERIFIER_GRANT_MANAGEMENT_JSON = '[{"invalid":true}]';
  await assert.rejects(issue(), denied('management_authority_unconfigured'));
  configure(String(admin._id), base.branchId, []);
  await assert.rejects(issue(), denied('management_authority_unconfigured'));
  assert.equal(await CustodyVerifierGrant.countDocuments(), 0);
});

test('foreign Branch and category grants cannot be issued or read', async () => {
  const { admin, target, base } = await setup();
  configure(String(admin._id), base.branchId);
  await assert.rejects(issueVerifierGrant({ ...base, branchId: String(state.foreign._id), targetUserId: String(target._id), requestedDays: 2 }), denied('management_authority_unconfigured'));
  await assert.rejects(issueVerifierGrant({ ...base, scope: 'collector_identity', targetUserId: String(target._id), requestedDays: 2 }), denied('management_authority_unconfigured'));
  assert.equal(await CustodyVerifierGrant.countDocuments(), 0);
});

test('inactive or wrong-role targets, stale sessions and invalid validity deny writes', async () => {
  const { admin, target, base, login } = await setup();
  configure(String(admin._id), base.branchId);
  await assert.rejects(issueVerifierGrant({ ...base, targetUserId: String(state.user._id), requestedDays: 2 }), denied('unavailable'));
  await assert.rejects(issueVerifierGrant({ ...base, targetUserId: String(admin._id), requestedDays: 2 }), denied('unavailable'));
  await assert.rejects(issueVerifierGrant({ ...base, targetUserId: String(target._id), requestedDays: 91 }), denied('invalid_identity'));
  process.env.CUSTODY_VERIFIER_GRANT_MAX_DAYS = '3';
  await assert.rejects(issueVerifierGrant({ ...base, targetUserId: String(target._id), requestedDays: 4 }), denied('invalid_identity'));
  target.isActive = false; await target.save();
  await assert.rejects(issueVerifierGrant({ ...base, targetUserId: String(target._id), requestedDays: 2 }), denied('unavailable'));
  login.isRevoked = true; await Session.collection.updateOne({ _id: login._id }, { $set: { isRevoked: true } });
  await assert.rejects(issueVerifierGrant({ ...base, targetUserId: String(target._id), requestedDays: 2 }), denied('session_unavailable'));
  assert.equal(await CustodyVerifierGrant.countDocuments(), 0);
});

test('duplicate active grant and stale revocation revision fail without changing the original', async () => {
  const { admin, target, base } = await setup(); configure(String(admin._id), base.branchId);
  const first = await issueVerifierGrant({ ...base, targetUserId: String(target._id), requestedDays: 2 });
  await assert.rejects(issueVerifierGrant({ ...base, targetUserId: String(target._id), requestedDays: 2 }), denied('conflict'));
  await assert.rejects(revokeVerifierGrant({ ...base, grantId: first.id, expectedRevision: 2, reason: 'Synthetic stale decision attempt' }), denied('conflict'));
  assert.equal(await CustodyVerifierGrant.countDocuments(), 1);
  assert.equal((await CustodyVerifierGrant.findById(first.id).orFail()).revision, 1);
});

test('current Principal cannot manage grants even when configuration names that account', async () => {
  const { target, base } = await setup();
  const token = generateAccessToken(String(target._id), 'principal');
  await put(Session, { token, userId: target._id, role: 'principal', isRevoked: false });
  configure(String(target._id), base.branchId);
  await assert.rejects(issueVerifierGrant({ ...base, identity: { userId: String(target._id), role: 'principal' }, token, targetUserId: String(target._id), requestedDays: 2 }), denied('actor_unavailable'));
  assert.equal(await CustodyVerifierGrant.countDocuments(), 0);
});

test('invalid identifiers and unconfigured authority fail closed', async () => {
  const { target, base } = await setup();
  await assert.rejects(issueVerifierGrant({ ...base, branchId: 'invalid', targetUserId: String(target._id), requestedDays: 2 }), denied('invalid_identity'));
  await assert.rejects(issueVerifierGrant({ ...base, targetUserId: String(oid()), requestedDays: 2 }), denied('management_authority_unconfigured'));
  assert.equal(await CustodyVerifierGrant.countDocuments(), 0);
});

test('ordinary model consumers cannot issue a grant without the trusted service', async () => {
  const { admin, target, base } = await setup();
  const raw = { userId: target._id, branchId: state.branch._id, scope: base.scope, revision: 1,
    status: 'active' as const, validFrom: new Date(), validUntil: new Date(Date.now() + 86400000),
    createdBy: admin._id, history: [{ revision: 1, actorId: admin._id, action: 'created', reason: 'Synthetic direct bypass attempt', at: new Date() }] };
  assert.throws(() => new CustodyVerifierGrant(raw).save(), /exact authorized service permit/);
  await assert.rejects(CustodyVerifierGrant.create(raw), /exact authorized service permit/);
  assert.equal(await CustodyVerifierGrant.countDocuments(), 0);
});

test('scope-concealed reads, bounded pagination and manager authority revocation preserve records', async () => {
  const { admin, target, base } = await setup();
  configure(String(admin._id), base.branchId, ['issue', 'read', 'revoke'], ['issue', 'read', 'revoke']);
  const custody = await issueVerifierGrant({ ...base, targetUserId: String(target._id), requestedDays: 2 });
  const collector = await issueVerifierGrant({ ...base, scope: 'collector_identity', targetUserId: String(target._id), requestedDays: 2 });
  await assert.rejects(getVerifierGrant({ ...base, grantId: collector.id }), denied('unavailable'));
  await assert.rejects(getVerifierGrant({ ...base, branchId: String(state.foreign._id), grantId: custody.id }), denied('management_authority_unconfigured'));
  assert.deepEqual((await listVerifierGrants({ ...base, limit: 1 })).map(item => item.id), [custody.id]);
  assert.deepEqual(await listVerifierGrants({ ...base, beforeId: custody.id }), []);
  await assert.rejects(listVerifierGrants({ ...base, beforeId: 'bad' }), denied('invalid_identity'));
  delete process.env.CUSTODY_VERIFIER_GRANT_MANAGEMENT_JSON;
  await assert.rejects(getVerifierGrant({ ...base, grantId: custody.id }), denied('management_authority_unconfigured'));
  await assert.rejects(revokeVerifierGrant({ ...base, grantId: custody.id, expectedRevision: 1, reason: 'Manager authority withdrawn' }), denied('management_authority_unconfigured'));
  assert.equal((await CustodyVerifierGrant.findById(custody.id).orFail()).status, 'active');
  assert.equal((await CustodyVerifierGrant.findById(collector.id).orFail()).status, 'active');
});

test('revocation cannot affect another category and replacement requires fresh issuance after explicit revoke', async () => {
  const { admin, target, base } = await setup();
  configure(String(admin._id), base.branchId, ['issue', 'read', 'revoke'], ['issue', 'read', 'revoke']);
  const custody = await issueVerifierGrant({ ...base, targetUserId: String(target._id), requestedDays: 1 });
  const collector = await issueVerifierGrant({ ...base, scope: 'collector_identity', targetUserId: String(target._id), requestedDays: 1 });
  await revokeVerifierGrant({ ...base, grantId: custody.id, expectedRevision: 1, reason: 'Synthetic scoped revocation' });
  assert.equal((await CustodyVerifierGrant.findById(collector.id).orFail()).status, 'active');
  const replacement = await issueVerifierGrant({ ...base, targetUserId: String(target._id), requestedDays: 1 });
  assert.notEqual(replacement.id, custody.id);
  assert.equal(replacement.revision, 3);
  assert.deepEqual((await getVerifierGrant({ ...base, grantId: custody.id })).history.map(item => item.action), ['created', 'revoked']);
});

test('manager can revoke the old-Branch grant after Principal transfer without granting new authority', async () => {
  const { admin, target, base } = await setup();
  configure(String(admin._id), base.branchId);
  const issued = await issueVerifierGrant({ ...base, targetUserId: String(target._id), requestedDays: 2 });
  target.branchId = state.foreign._id;
  await target.save();
  const revoked = await revokeVerifierGrant({ ...base, grantId: issued.id, expectedRevision: 1, reason: 'Principal transferred to another Branch' });
  assert.equal(revoked.status, 'revoked');
  const stored = await CustodyVerifierGrant.findById(issued.id).select('+history').orFail();
  assert.equal(String(stored.branchId), base.branchId);
  assert.deepEqual(stored.history.map(item => item.action), ['created', 'revoked']);
});

test('concurrent issuance and revocation each converge on one persisted transition', async () => {
  const { admin, target, base } = await setup();
  configure(String(admin._id), base.branchId);
  await ensureCustodyVerifierIndexes();
  const issue = () => issueVerifierGrant({ ...base, targetUserId: String(target._id), requestedDays: 2 });
  const issued = await Promise.allSettled([issue(), issue()]);
  assert.equal(issued.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(issued.filter(item => item.status === 'rejected' && denied('conflict')(item.reason)).length, 1);
  const grant = await CustodyVerifierGrant.findOne().orFail();
  assert.equal(await CustodyVerifierGrant.countDocuments(), 1);
  const revoke = () => revokeVerifierGrant({ ...base, grantId: String(grant._id), expectedRevision: 1, reason: 'Synthetic concurrent revocation' });
  const revoked = await Promise.allSettled([revoke(), revoke()]);
  assert.equal(revoked.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(revoked.filter(item => item.status === 'rejected' && denied('conflict')(item.reason)).length, 1);
  const stored = await CustodyVerifierGrant.findById(grant._id).select('+history').orFail();
  assert.equal(stored.revision, 2);
  assert.deepEqual(stored.history.map(item => item.action), ['created', 'revoked']);
});

test('history capacity and failed target validation roll back without partial mutation', async () => {
  const { admin, target, base } = await setup();
  configure(String(admin._id), base.branchId);
  const branchBefore = await mongoose.connection.db!.collection('branches').findOne({ _id: state.branch._id });
  await assert.rejects(issueVerifierGrant({ ...base, targetUserId: String(oid()), requestedDays: 2 }), denied('unavailable'));
  const branchAfter = await mongoose.connection.db!.collection('branches').findOne({ _id: state.branch._id });
  assert.equal(branchAfter?.__v, branchBefore?.__v);
  assert.equal(await CustodyVerifierGrant.countDocuments(), 0);
  const issued = await issueVerifierGrant({ ...base, targetUserId: String(target._id), requestedDays: 2 });
  const events = Array.from({ length: 100 }, (_, index) => ({ revision: index + 1, actorId: admin._id,
    action: index ? 'revoked' : 'created', reason: `Synthetic event ${index + 1}`, at: new Date(Date.now() + index) }));
  await mongoose.connection.db!.collection(CustodyVerifierGrant.collection.name).updateOne({ _id: new mongoose.Types.ObjectId(issued.id) },
    { $set: { history: events } });
  await assert.rejects(revokeVerifierGrant({ ...base, grantId: issued.id, expectedRevision: 1, reason: 'Synthetic capacity revocation' }), denied('conflict'));
  const stored = await CustodyVerifierGrant.findById(issued.id).select('+history').orFail();
  assert.equal(stored.status, 'active'); assert.equal(stored.revision, 1); assert.equal(stored.history.length, 100);
});

test('manager configuration revoked after preflight cannot issue or persist a grant', async () => {
  const { admin, target, base } = await setup();
  configure(String(admin._id), base.branchId);
  const originalStartSession = mongoose.startSession.bind(mongoose);
  mongoose.startSession = async (...args: Parameters<typeof mongoose.startSession>) => {
    delete process.env.CUSTODY_VERIFIER_GRANT_MANAGEMENT_JSON;
    return originalStartSession(...args);
  };
  try {
    await assert.rejects(issueVerifierGrant({ ...base, targetUserId: String(target._id), requestedDays: 2 }), denied('management_authority_unconfigured'));
  } finally { mongoose.startSession = originalStartSession; }
  assert.equal(await CustodyVerifierGrant.countDocuments(), 0);
});

test('session revocation after preflight cannot issue or persist a grant', async () => {
  const { admin, target, base, login } = await setup();
  configure(String(admin._id), base.branchId);
  const originalStartSession = mongoose.startSession.bind(mongoose);
  mongoose.startSession = async (...args: Parameters<typeof mongoose.startSession>) => {
    await Session.collection.updateOne({ _id: login._id }, { $set: { isRevoked: true } });
    return originalStartSession(...args);
  };
  try {
    await assert.rejects(issueVerifierGrant({ ...base, targetUserId: String(target._id), requestedDays: 2 }), denied('session_unavailable'));
  } finally { mongoose.startSession = originalStartSession; }
  assert.equal(await CustodyVerifierGrant.countDocuments(), 0);
});
