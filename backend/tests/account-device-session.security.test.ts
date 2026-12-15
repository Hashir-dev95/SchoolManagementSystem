import assert from 'node:assert/strict';
import {after, before, beforeEach, test} from 'node:test';
import type {Server} from 'node:http';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import app from '../src/app';
import User, {type UserRole} from '../src/models/user';
import Session from '../src/models/session';
import {generateAccessToken} from '../src/services/jwt.service';
import {registerSession} from '../src/services/session.service';

let database: MongoMemoryReplSet;
let server: Server;
let base: string;
const originalSecret = process.env.JWT_SECRET;
const objectId = () => new mongoose.Types.ObjectId();

const account = async (role: UserRole = 'parent') => {
  const user = await User.create({
    fullName: `Synthetic ${role}`,
    email: `${objectId()}@session.test.invalid`,
    password: 'synthetic-only-password',
    role,
  });
  const token = generateAccessToken(String(user._id), role);
  const session = await registerSession(String(user._id), token, role);
  return {user, token, sessionId: String(session._id)};
};

const request = async (
  path: string,
  actor?: {token: string},
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(actor ? {Authorization: `Bearer ${actor.token}`} : {}),
      ...(body === undefined ? {} : {'Content-Type': 'application/json'}),
    },
    ...(body === undefined ? {} : {body: JSON.stringify(body)}),
  });
  return {status: response.status, json: await response.json() as any};
};

before(async () => {
  process.env.JWT_SECRET = 'isolated-account-session-security-secret';
  database = await MongoMemoryReplSet.create({replSet: {count: 1}});
  await mongoose.connect(database.getUri(), {dbName: 'account_device_sessions', autoIndex: false});
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as {port: number}).port}/api`;
});

beforeEach(async () => {
  await Session.collection.deleteMany({});
  await User.collection.deleteMany({});
});

after(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await mongoose.disconnect();
  if (database) await database.stop();
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
});

test('authenticated account roles can list only their own app sessions with a safe DTO', async () => {
  for (const role of ['parent', 'student', 'teacher', 'principal', 'finance', 'counselor', 'gate_staff', 'super_admin'] as const) {
    const actor = await account(role);
    const result = await request('/account/device-sessions', actor);
    assert.equal(result.status, 200, role);
    assert.equal(result.json.data.total, 1, role);
    assert.equal(result.json.data.items[0].current, true, role);
    const serialized = JSON.stringify(result.json.data);
    for (const secret of [actor.token, 'userId', 'revokedBy', 'password', 'secret']) {
      assert.equal(serialized.includes(secret), false, `${role} DTO leaked ${secret}`);
    }
  }
});

test('unauthenticated and invalid account sessions are denied', async () => {
  assert.equal((await request('/account/device-sessions')).status, 401);
  const actor = await account();
  await User.updateOne({_id: actor.user._id}, {$set: {isActive: false}});
  assert.equal((await request('/account/device-sessions', actor)).status, 401);
});

test('another account session is concealed and remains unchanged', async () => {
  const owner = await account('parent');
  const stranger = await account('parent');
  const initialSnapshot = await Session.findById(stranger.sessionId).lean();
  const result = await request(`/account/device-sessions/${stranger.sessionId}/revoke`, owner, {});
  const currentSnapshot = await Session.findById(stranger.sessionId).lean();
  assert.equal(result.status, 404);
  assert.equal(currentSnapshot?.isRevoked, initialSnapshot?.isRevoked);
  assert.equal(currentSnapshot?.revokedAt, undefined);
});

test('current session cannot be revoked through device management', async () => {
  const actor = await account();
  const result = await request(`/account/device-sessions/${actor.sessionId}/revoke`, actor, {});
  assert.equal(result.status, 409);
  assert.equal((await Session.findById(actor.sessionId))?.isRevoked, false);
});

test('own secondary session revocation is idempotent and invalidates its next request', async () => {
  const actor = await account();
  const secondaryToken = jwt.sign(
    {userId: String(actor.user._id), role: 'parent', nonce: String(objectId())},
    process.env.JWT_SECRET!,
    {expiresIn: '1d'},
  );
  const secondary = await registerSession(String(actor.user._id), secondaryToken, 'parent');
  const initialResponse = await request('/account/device-sessions', {token: secondaryToken});
  assert.equal(initialResponse.status, 200);
  const path = `/account/device-sessions/${secondary._id}/revoke`;
  const first = await request(path, actor, {});
  const second = await request(path, actor, {});
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(first.json.data.revoked, true);
  assert.equal(second.json.data.revoked, true);
  assert.equal((await request('/account/device-sessions', {token: secondaryToken})).status, 401);
});

test('unsupported query and body fields and malformed session IDs are rejected', async () => {
  const actor = await account();
  assert.equal((await request('/account/device-sessions?userId=anything', actor)).status, 400);
  assert.equal((await request('/account/device-sessions/not-an-object-id/revoke', actor, {})).status, 400);
  assert.equal((await request(`/account/device-sessions/${actor.sessionId}/revoke`, actor, {userId: String(actor.user._id)})).status, 400);
});
