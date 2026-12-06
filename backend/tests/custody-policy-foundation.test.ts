import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { parseCustodyPolicyConfiguration, evaluateCustodyVerifierGrant } from '../src/services/custody-policy-foundation.service';
import { CustodyPolicyRevision } from '../src/models/custodyPolicyRevision';
import { CustodyVerifierGrant, ensureCustodyVerifierIndexes } from '../src/models/custodyVerifierGrant';
import { MAX_CUSTODY_POLICY_HISTORY_ENTRIES } from '../src/models/custodyPolicyHistoryIntegrity';
import Session from '../src/models/session';
import User from '../src/models/user';
import {generateAccessToken} from '../src/services/jwt.service';
import {prepareCustodyPolicy,decideCustodyPolicy} from '../src/services/custody-policy-management.service';
import { oid, put, state } from './helpers/student-workspace.fixture';

test('policy configuration accepts only explicit bounded product fields', () => {
  assert.deepEqual(parseCustodyPolicyConfiguration({separationOfDuties:'required', validityDays:30}), {separationOfDuties:'required', validityDays:30});
  assert.equal(parseCustodyPolicyConfiguration({separationOfDuties:'required', validityDays:null}), null);
});
for (const value of [null, [], {}, {separationOfDuties:'anything',validityDays:null}, {separationOfDuties:'required',validityDays:0}, {separationOfDuties:'required',validityDays:3651}, {separationOfDuties:'required',validityDays:30,approved:true}])
  test(`malformed policy configuration fails closed (${JSON.stringify(value)})`, () => assert.equal(parseCustodyPolicyConfiguration(value), null));

const policyConfiguration = { separationOfDuties: 'not_configured', validityDays: null } as const;
type PolicyHistoryFixture = { revision: number; actorId: mongoose.Types.ObjectId; action: 'draft_created' | 'draft_updated' | 'submitted_for_approval' | 'approved' | 'withdrawn'; reason: string; at: Date };
const policyHistoryEvent = (actorId: mongoose.Types.ObjectId): PolicyHistoryFixture => ({ revision: 1, actorId, action: 'draft_created', reason: 'Test fixture', at: new Date() });
const grantHistoryEvent = (actorId: mongoose.Types.ObjectId) => ({ revision: 1, actorId, action: 'created' as const, reason: 'Test fixture', at: new Date() });
const nextHistoryEvent = (revision: number, actorId: mongoose.Types.ObjectId): PolicyHistoryFixture => ({
  revision, actorId, action: 'draft_updated', reason: 'Authorized synthetic lifecycle event', at: new Date(Date.now() + revision),
});
const revokedHistoryEvent = (revision: number, actorId: mongoose.Types.ObjectId) => ({
  revision, actorId, action: 'revoked' as const, reason: 'Authorized synthetic revocation', at: new Date(Date.now() + revision),
});

async function createPolicy(actorId: mongoose.Types.ObjectId, history: PolicyHistoryFixture[] = [policyHistoryEvent(actorId)]) {
  if (history.length !== 1 || history[0].action !== 'draft_created') {
    const fixture = {_id:oid(),branchId:state.branch._id,policyId:oid(),revision:1,schemaVersion:1,status:'draft',configuration:policyConfiguration,createdBy:actorId,history};
    await mongoose.connection.db!.collection(CustodyPolicyRevision.collection.name).insertOne(fixture);
    return CustodyPolicyRevision.findById(fixture._id).select('+history').orFail();
  }
  const manager=await User.create({fullName:'Synthetic policy preparer',email:`${oid()}@test.invalid`,password:'fixture-only',role:'super_admin',isActive:true});
  const token=generateAccessToken(String(manager._id),'super_admin');
  await Session.create({token,userId:manager._id,role:'super_admin',isRevoked:false});
  process.env.CUSTODY_POLICY_MANAGEMENT_JSON=JSON.stringify([{userId:String(manager._id),branchId:String(state.branch._id),actions:['prepare']}]);
  const draft=await prepareCustodyPolicy({identity:{userId:String(manager._id),role:'super_admin'},token,branchId:String(state.branch._id)},{configuration:policyConfiguration,reason:'Synthetic fixture policy preparation'});
  return CustodyPolicyRevision.findById(draft.id).select('+history').orFail();
}

async function seedSession(userId: mongoose.Types.ObjectId, role = 'student') {
  return put(Session, { token: `custody-foundation-${oid().toHexString()}`, userId, role, isRevoked: false });
}

async function seedGrant(userId: mongoose.Types.ObjectId, branchId: mongoose.Types.ObjectId, overrides: Record<string, unknown> = {}) {
  const fixture = {
    _id: oid(), userId, branchId, scope: 'student_custody', revision: 1, status: 'active',
    validFrom: new Date(Date.now() - 60_000), validUntil: new Date(Date.now() + 60_000),
    createdBy: userId, history: [grantHistoryEvent(userId)], ...overrides,
  };
  // Raw driver access is confined to this isolated database fixture. It
  // cannot be reached through the production model or management service.
  await mongoose.connection.db!.collection(CustodyVerifierGrant.collection.name).insertOne(fixture);
  return CustodyVerifierGrant.findById(fixture._id).select('+history').orFail();
}

async function insertPolicy(branchId: mongoose.Types.ObjectId, configuration: unknown) {
  const fixture = {
    _id: oid(), branchId, policyId: oid(), revision: 1, schemaVersion: 1,
    status: 'approved', configuration, createdBy: state.user._id,
    approvedBy: state.user._id, approvedAt: new Date(), history: [policyHistoryEvent(state.user._id)],
  };
  // Intentionally bypass the Mongoose collection wrapper only inside this
  // isolated integration fixture to model corrupted persisted data.
  const rawCollection = mongoose.connection.db!.collection(CustodyPolicyRevision.collection.name);
  const inserted = await rawCollection.insertOne(fixture);
  assert.equal(String(inserted.insertedId), String(fixture._id));
  const persisted = await rawCollection.findOne({ _id: fixture._id });
  assert.ok(persisted, 'corrupted policy fixture must exist before evaluator assertions');
  return persisted;
}

test('persisted models reject approval and malformed grant state', async () => {
  const actorId = state.user._id as mongoose.Types.ObjectId;
  const policy = new CustodyPolicyRevision({
    branchId: state.branch._id, policyId: oid(), revision: 1, schemaVersion: 1,
    status: 'approved', configuration: policyConfiguration, createdBy: actorId,
    approvedBy: actorId, approvedAt: new Date(), history: [policyHistoryEvent(actorId)],
  });
  await assert.rejects(policy.validate());

  const grant = new CustodyVerifierGrant({
    userId: actorId, branchId: state.branch._id, scope: 'student_custody', revision: 1,
    status: 'active', validFrom: new Date(), validUntil: new Date(Date.now() - 1),
    createdBy: actorId, history: [grantHistoryEvent(actorId)],
  });
  await assert.rejects(grant.validate());
  assert.throws(() => new CustodyVerifierGrant({
    userId: actorId, branchId: state.branch._id, scope: 'student_custody', revision: 1,
    status: 'active', validFrom: new Date(Date.now() - 60_000), validUntil: new Date(Date.now() + 60_000),
    createdBy: actorId, history: [grantHistoryEvent(actorId)], unapprovedAuthority: true,
  }), error => error instanceof mongoose.Error.StrictModeError && /unapprovedAuthority/.test(error.message));
});

function assertDuplicateIndex(error: unknown, expectedKeyPattern: Record<string, number>) {
  assert.ok(error instanceof Error);
  assert.equal((error as Error & { code?: number }).code, 11000);
  assert.deepEqual((error as Error & { keyPattern?: Record<string, number> }).keyPattern, expectedKeyPattern);
  return true;
}

function assertImmutableHistoryError(error: unknown, path: string) {
  assert.ok(error instanceof mongoose.Error.ValidationError);
  const pathError = error.errors[path];
  assert.ok(pathError, `expected Mongoose to reject the immutable historical field ${path}`);
  assert.match(pathError.message, /immutable/);
  return true;
}

test('database indexes reject duplicate policy and verifier revisions', async () => {
  await ensureCustodyVerifierIndexes();
  const actorId = state.user._id as mongoose.Types.ObjectId;
  const policyData = {
    branchId: state.branch._id, policyId: oid(), revision: 1, schemaVersion: 1,
    status: 'draft' as const, configuration: policyConfiguration, createdBy: actorId,
    history: [policyHistoryEvent(actorId)],
  };
  const firstPolicy = await createPolicy(actorId);
  assert.equal(await CustodyPolicyRevision.countDocuments({ _id: firstPolicy._id }), 1);
  await assert.rejects(
    mongoose.connection.db!.collection(CustodyPolicyRevision.collection.name).insertOne({_id:oid(),...policyData}),
    error => assertDuplicateIndex(error, { branchId: 1, revision: 1 }),
  );

  const grantData = {
    userId: actorId, branchId: state.branch._id, scope: 'student_custody' as const, revision: 1,
    status: 'active' as const, validFrom: new Date(Date.now() - 60_000), validUntil: new Date(Date.now() + 60_000),
    createdBy: actorId, history: [grantHistoryEvent(actorId)],
  };
  const rawGrants = mongoose.connection.db!.collection(CustodyVerifierGrant.collection.name);
  const firstGrantId = oid();
  await rawGrants.insertOne({ _id: firstGrantId, ...grantData });
  assert.equal(await CustodyVerifierGrant.countDocuments({ _id: firstGrantId }), 1);
  await assert.rejects(
    rawGrants.insertOne({ _id: oid(), ...grantData }),
    error => assertDuplicateIndex(error, { userId: 1, branchId: 1, scope: 1, revision: 1 }),
  );
});

test('malformed user, Branch and session identifiers are denied before lookup', async () => {
  const base = { userId: String(state.user._id), branchId: String(state.branch._id), scope: 'student_custody' as const, sessionId: String(oid()) };
  for (const input of [
    { ...base, userId: 'not-an-object-id' },
    { ...base, branchId: '00000000000000000000000Z' },
    { ...base, sessionId: 'not-an-object-id' },
  ]) assert.deepEqual(await evaluateCustodyVerifierGrant(input), { allowed: false, reason: 'actor_unavailable' });
});

test('verifier grants and actor data cannot cross Branch boundaries', async () => {
  const session = await seedSession(state.user._id);
  assert.deepEqual(await evaluateCustodyVerifierGrant({
    userId: String(state.user._id), branchId: String(state.foreign._id), scope: 'student_custody', sessionId: String(session._id),
  }), { allowed: false, reason: 'actor_unavailable' });

  await seedGrant(state.user._id, state.foreign._id);
  assert.deepEqual(await evaluateCustodyVerifierGrant({
    userId: String(state.user._id), branchId: String(state.branch._id), scope: 'student_custody', sessionId: String(session._id),
  }), { allowed: false, reason: 'grant_unavailable' });
});

test('expired verifier grants are denied', async () => {
  const session = await seedSession(state.user._id);
  await seedGrant(state.user._id, state.branch._id, { validUntil: new Date(Date.now() - 1) });
  assert.deepEqual(await evaluateCustodyVerifierGrant({
    userId: String(state.user._id), branchId: String(state.branch._id), scope: 'student_custody', sessionId: String(session._id),
  }), { allowed: false, reason: 'grant_expired' });
});

test('revoked verifier grants are denied', async () => {
  const session = await seedSession(state.user._id);
  await seedGrant(state.user._id, state.branch._id, {
    revision: 2, status: 'revoked', revokedBy: state.user._id, revokedAt: new Date(),
    history: [grantHistoryEvent(state.user._id), { revision: 2, actorId: state.user._id, action: 'revoked', reason: 'Access removed', at: new Date() }],
  });
  assert.deepEqual(await evaluateCustodyVerifierGrant({
    userId: String(state.user._id), branchId: String(state.branch._id), scope: 'student_custody', sessionId: String(session._id),
  }), { allowed: false, reason: 'grant_unavailable' });
});

test('corrupted approved policy configuration fails closed', async () => {
  const session = await seedSession(state.user._id);
  await seedGrant(state.user._id, state.branch._id);
  await insertPolicy(state.branch._id, { ...policyConfiguration, approved: true });
  assert.deepEqual(await evaluateCustodyVerifierGrant({
    userId: String(state.user._id), branchId: String(state.branch._id), scope: 'student_custody', sessionId: String(session._id),
  }), { allowed: false, reason: 'policy_unapproved' });
});

test('grant identity edits are rejected and original persisted identities remain unchanged', async () => {
  const actorId = state.user._id as mongoose.Types.ObjectId;
  const grant = await seedGrant(actorId, state.branch._id);
  const originalGrant = { userId: String(grant.userId), branchId: String(grant.branchId), scope: grant.scope, createdBy: String(grant.createdBy) };
  grant.userId = oid(); grant.branchId = state.foreign._id; grant.scope = 'collector_identity'; grant.createdBy = state.foreign._id;
  await assert.rejects(grant.validate(), error => {
    assert.ok(error instanceof mongoose.Error.ValidationError);
    for (const path of ['userId', 'branchId', 'scope', 'createdBy']) assert.equal(error.errors[path]?.name, 'StrictModeError');
    return true;
  });
  const storedGrant = await CustodyVerifierGrant.findById(grant._id).select('+history').orFail();
  assert.deepEqual({ userId: String(storedGrant.userId), branchId: String(storedGrant.branchId), scope: storedGrant.scope, createdBy: String(storedGrant.createdBy) }, originalGrant);
});

test('policy identity edits are rejected and original persisted identities remain unchanged', async () => {
  const actorId = state.user._id as mongoose.Types.ObjectId;
  const policy = await createPolicy(actorId);
  const originalPolicy = { branchId: String(policy.branchId), policyId: String(policy.policyId), revision: policy.revision, schemaVersion: policy.schemaVersion, createdBy: String(policy.createdBy) };
  policy.branchId = state.foreign._id; policy.policyId = oid(); policy.revision = 2; policy.schemaVersion = 2; policy.createdBy = state.foreign._id;
  await assert.rejects(policy.validate(), error => {
    assert.ok(error instanceof mongoose.Error.ValidationError);
    for (const path of ['branchId', 'policyId', 'revision', 'schemaVersion', 'createdBy']) assert.equal(error.errors[path]?.name, 'StrictModeError');
    return true;
  });
  const storedPolicy = await CustodyPolicyRevision.findById(policy._id).select('+history').orFail();
  assert.deepEqual({ branchId: String(storedPolicy.branchId), policyId: String(storedPolicy.policyId), revision: storedPolicy.revision, schemaVersion: storedPolicy.schemaVersion, createdBy: String(storedPolicy.createdBy) }, originalPolicy);
});

test('even valid persisted grant and policy data can never authorize verification', async () => {
  const session = await seedSession(state.user._id);
  await seedGrant(state.user._id, state.branch._id);
  await insertPolicy(state.branch._id, policyConfiguration);
  assert.deepEqual(await evaluateCustodyVerifierGrant({
    userId: String(state.user._id), branchId: String(state.branch._id), scope: 'student_custody', sessionId: String(session._id),
  }), { allowed: false, reason: 'verification_not_implemented' });
});

test('policy lifecycle appends exactly one authorized event without changing policy revision', async () => {
  const actorId = state.user._id as mongoose.Types.ObjectId;
  const policy = await createPolicy(actorId);
  const manager=await User.findOne({role:'super_admin'}).orFail();
  const token=String((await Session.findOne({userId:manager._id}).orFail()).token);
  const actor={identity:{userId:String(manager._id),role:'super_admin' as const},token,branchId:String(state.branch._id)};
  process.env.CUSTODY_POLICY_MANAGEMENT_JSON=JSON.stringify([{userId:String(manager._id),branchId:String(state.branch._id),actions:['prepare']}]);
  await decideCustodyPolicy(actor,{policyId:String(policy._id),expectedRevision:1,action:'submit',reason:'Submit prepared policy for review'});
  const stored=await CustodyPolicyRevision.findById(policy._id).select('+history').orFail();
  assert.equal(stored.revision,1);assert.deepEqual(stored.history.map(item=>item.revision),[1,2]);assert.equal(stored.status,'pending_approval');
});

test('ordinary model consumers cannot persist grant lifecycle events', async () => {
  const actorId = state.user._id as mongoose.Types.ObjectId;
  const grant = await seedGrant(actorId, state.branch._id);
  grant.revision = 2;
  grant.status = 'revoked';
  grant.revokedBy = actorId;
  grant.revokedAt = new Date();
  grant.history.push(revokedHistoryEvent(2, actorId) as unknown as typeof grant.history[number]);
  assert.throws(() => grant.save(), /exact authorized service permit/);

  const stored = await CustodyVerifierGrant.findById(grant._id).select('+history').orFail();
  assert.equal(stored.revision, 1);
  assert.equal(stored.status, 'active');
  assert.deepEqual(stored.history.map(item => item.revision), [1]);
});

test('persisted policy history modification, removal, reordering and replacement are rejected atomically', async () => {
  const actorId = state.user._id as mongoose.Types.ObjectId;
  const originalEvents = [policyHistoryEvent(actorId), nextHistoryEvent(2, actorId)];
  const policy = await createPolicy(actorId, originalEvents);
  const original = originalEvents.map(item => ({
    revision: item.revision, actorId: String(item.actorId), action: item.action, reason: item.reason, at: item.at.toISOString(),
  }));
  const readHistory = (events: typeof policy.history) => events.map(item => ({
    revision: item.revision, actorId: String(item.actorId), action: item.action, reason: item.reason, at: item.at.toISOString(),
  }));
  const assertPolicyUnchanged = async () => {
    const persisted = await CustodyPolicyRevision.findById(policy._id).select('+history').orFail();
    assert.equal(persisted.revision, 1, 'policy business revision must remain unchanged');
    assert.deepEqual(readHistory(persisted.history), original, 'persisted policy history must remain byte-for-byte equivalent in content and order');
  };

  policy.history[0].reason = 'rewritten old event';
  policy.history.push(nextHistoryEvent(3, actorId));
  await assert.rejects(policy.validate(), error => assertImmutableHistoryError(error, 'history.0.reason'));
  await assertPolicyUnchanged();

  const remove = await CustodyPolicyRevision.findById(policy._id).select('+history').orFail();
  remove.history.splice(0, 1);
  await assert.rejects(remove.validate(), error => error instanceof mongoose.Error.ValidationError && /contiguous|append-only/.test(error.message));
  await assertPolicyUnchanged();

  const reorder = await CustodyPolicyRevision.findById(policy._id).select('+history').orFail();
  [reorder.history[0], reorder.history[1]] = [reorder.history[1], reorder.history[0]];
  await assert.rejects(reorder.validate(), error => error instanceof mongoose.Error.ValidationError && /contiguous|append-only/.test(error.message));
  await assertPolicyUnchanged();

  const replace = await CustodyPolicyRevision.findById(policy._id).select('+history').orFail();
  replace.set('history', [policyHistoryEvent(state.foreign._id), nextHistoryEvent(2, actorId)]);
  await assert.rejects(replace.validate(), error => error instanceof mongoose.Error.ValidationError && /append-only/.test(error.message));
  await assertPolicyUnchanged();

  const grant = await seedGrant(actorId, state.branch._id);
  const grantBefore = await CustodyVerifierGrant.findById(grant._id).select('+history').orFail();
  const grantOriginal = grantBefore.history.map(item => ({
    revision: item.revision, actorId: String(item.actorId), action: item.action, reason: item.reason, at: item.at.toISOString(),
  }));
  grantBefore.history[0].reason = 'rewritten grant event';
  grantBefore.revision = 2;
  grantBefore.status = 'revoked';
  grantBefore.revokedBy = actorId;
  grantBefore.revokedAt = new Date();
  grantBefore.history.push(revokedHistoryEvent(2, actorId) as unknown as typeof grantBefore.history[number]);
  await assert.rejects(grantBefore.validate(), error => assertImmutableHistoryError(error, 'history.0.reason'));
  const storedGrant = await CustodyVerifierGrant.findById(grant._id).select('+history').orFail();
  assert.equal(storedGrant.revision, 1);
  assert.deepEqual(storedGrant.history.map(item => ({
    revision: item.revision, actorId: String(item.actorId), action: item.action, reason: item.reason, at: item.at.toISOString(),
  })), grantOriginal);
});

test('persisted event revisions and business revisions cannot be reassigned', async () => {
  const actorId = state.user._id as mongoose.Types.ObjectId;
  const policy = await createPolicy(actorId);
  const originalPolicyHistory = policy.history.map(item => ({
    revision: item.revision, actorId: String(item.actorId), action: item.action, reason: item.reason, at: item.at.toISOString(),
  }));
  policy.history[0].revision = 7;
  await assert.rejects(policy.validate());
  const storedPolicy = await CustodyPolicyRevision.findById(policy._id).select('+history').orFail();
  assert.equal(storedPolicy.revision, 1);
  assert.deepEqual(storedPolicy.history.map(item => ({
    revision: item.revision, actorId: String(item.actorId), action: item.action, reason: item.reason, at: item.at.toISOString(),
  })), originalPolicyHistory);

  const grant = await seedGrant(actorId, state.branch._id);
  const originalGrantHistory = grant.history.map(item => ({
    revision: item.revision, actorId: String(item.actorId), action: item.action, reason: item.reason, at: item.at.toISOString(),
  }));
  grant.revision = 3;
  grant.history.push(revokedHistoryEvent(2, actorId) as unknown as typeof grant.history[number]);
  await assert.rejects(grant.validate(), error => error instanceof mongoose.Error.ValidationError && /exactly once/.test(error.message));
  const storedGrant = await CustodyVerifierGrant.findById(grant._id).select('+history').orFail();
  assert.equal(storedGrant.revision, 1);
  assert.deepEqual(storedGrant.history.map(item => ({
    revision: item.revision, actorId: String(item.actorId), action: item.action, reason: item.reason, at: item.at.toISOString(),
  })), originalGrantHistory);
});

test('history capacity exhaustion rejects append without truncating persisted events', async () => {
  const actorId = state.user._id as mongoose.Types.ObjectId;
  const history = Array.from({ length: MAX_CUSTODY_POLICY_HISTORY_ENTRIES }, (_, index) => ({
    revision: index + 1, actorId, action: (index === 0 ? 'draft_created' : 'draft_updated') as PolicyHistoryFixture['action'],
    reason: `Synthetic event ${index + 1}`, at: new Date(Date.now() + index),
  }));
  const policy = await createPolicy(actorId, history);
  const originalHistory = policy.history.map(item => ({
    revision: item.revision, actorId: String(item.actorId), action: item.action, reason: item.reason, at: item.at.toISOString(),
  }));
  policy.history.push(nextHistoryEvent(MAX_CUSTODY_POLICY_HISTORY_ENTRIES + 1, actorId));
  await assert.rejects(policy.validate(), error => error instanceof mongoose.Error.ValidationError && /capacity is 100; history cannot be truncated/.test(error.message));
  const stored = await CustodyPolicyRevision.findById(policy._id).select('+history').orFail();
  assert.equal(stored.history.length, MAX_CUSTODY_POLICY_HISTORY_ENTRIES);
  assert.deepEqual(stored.history.map(item => ({
    revision: item.revision, actorId: String(item.actorId), action: item.action, reason: item.reason, at: item.at.toISOString(),
  })), originalHistory);
});

test('query, replacement, bulk, aggregate and connection bulk mutation paths are denied', async () => {
  const actorId = state.user._id as mongoose.Types.ObjectId;
  const policy = await createPolicy(actorId);
  const originalHistory = (await CustodyPolicyRevision.findById(policy._id).select('+history').orFail()).history.map(item => item.toObject());

  assert.throws(() => CustodyPolicyRevision.updateOne({ _id: policy._id }, { $set: { status: 'withdrawn' } }), /typed authorized service/);
  assert.throws(() => CustodyPolicyRevision.replaceOne({ _id: policy._id }, policy.toObject()), /typed authorized service/);
  assert.throws(() => CustodyPolicyRevision.findOneAndReplace({ _id: policy._id }, policy.toObject()), /typed authorized service/);
  assert.throws(() => CustodyPolicyRevision.deleteOne({ _id: policy._id }), /typed authorized service/);
  assert.throws(() => CustodyVerifierGrant.bulkWrite([]), /typed authorized service/);
  assert.throws(() => CustodyVerifierGrant.insertMany([]), /typed authorized service/);
  assert.throws(() => CustodyVerifierGrant.bulkSave([]), /typed authorized service/);
  assert.throws(() => policy.updateOne({ status: 'withdrawn' }), /typed authorized service/);
  assert.throws(() => policy.deleteOne(), /typed authorized service/);
  assert.throws(() => CustodyPolicyRevision.collection.insertOne({ _id: oid() }), /validated CustodyPolicyRevision document save/);
  assert.throws(() => CustodyPolicyRevision.collection.updateOne({ _id: policy._id }, { $set: { status: 'withdrawn' } }), /validated CustodyPolicyRevision document save/);
  assert.throws(() => CustodyPolicyRevision.collection.bulkWrite([]), /validated CustodyPolicyRevision document save/);
  assert.throws(() => CustodyPolicyRevision.aggregate([{ $out: 'other' }]), /typed authorized service/);
  assert.throws(() => mongoose.connection.bulkWrite([{ model: 'CustodyPolicyRevision', name: 'updateOne', filter: { _id: policy._id }, update: { $set: { status: 'withdrawn' } } }]), /typed authorized service/);
  assert.throws(() => mongoose.connection.bulkWrite([{ model: 'CustodyVerifierGrant', name: 'updateOne', filter: { _id: oid() }, update: { $set: { status: 'revoked' } } }]), /typed authorized service/);

  const stored = await CustodyPolicyRevision.findById(policy._id).select('+history').orFail();
  assert.equal(stored.status, 'draft');
  assert.deepEqual(stored.history.map(item => item.toObject()), originalHistory);
});

test('concurrent direct grant lifecycle saves cannot obtain service permits', async () => {
  const actorId = state.user._id as mongoose.Types.ObjectId;
  const grant = await seedGrant(actorId, state.branch._id);
  const first = await CustodyVerifierGrant.findById(grant._id).select('+history').orFail();
  const second = await CustodyVerifierGrant.findById(grant._id).select('+history').orFail();
  const prepareRevocation = (record: typeof first, reason: string) => {
    record.revision = 2;
    record.status = 'revoked';
    record.revokedBy = actorId;
    record.revokedAt = new Date();
    record.history.push({ ...revokedHistoryEvent(2, actorId), reason } as unknown as typeof record.history[number]);
  };
  prepareRevocation(first, 'First concurrent revocation');
  prepareRevocation(second, 'Second concurrent revocation');
  assert.throws(() => first.save(), /exact authorized service permit/);
  assert.throws(() => second.save(), /exact authorized service permit/);
  const stored = await CustodyVerifierGrant.findById(grant._id).select('+history').orFail();
  assert.equal(stored.revision, 1);
  assert.equal(stored.history.length, 1);
});
