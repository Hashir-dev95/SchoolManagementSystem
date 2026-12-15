import assert from 'node:assert/strict';
import {after, before, beforeEach, test} from 'node:test';
import type {Server} from 'node:http';
import mongoose from 'mongoose';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import app from '../src/app';
import User, {type UserRole} from '../src/models/user';
import Branch from '../src/models/branch';
import Session from '../src/models/session';
import {generateAccessToken} from '../src/services/jwt.service';
import {registerSession} from '../src/services/session.service';
import {ensureTeacherAccountIndex} from '../src/services/teacher-provisioning.service';
import {comparePassword} from '../src/utils/password';
import {ROLE_PERMISSIONS} from '../src/constants/rolePermissions';
import {PERMISSIONS} from '../src/constants/permissions';

// This suite owns its replica set and never loads the configured database URI.
let db: MongoMemoryReplSet, server: Server, base: string, branchId: string, admin: string, adminId: string;
const originalSecret = process.env.JWT_SECRET;
const originalGrants = process.env.FINANCE_ACCOUNT_PROVISIONERS_JSON;
const actor = async (role: UserRole) => {
  const user = await new User({fullName: 'Synthetic actor', email: `${new mongoose.Types.ObjectId()}@example.com`,
    password: 'fixture-hash', role, ...(role === 'super_admin' ? {} : {branchId})}).save();
  const token = generateAccessToken(String(user._id), role);
  await registerSession(String(user._id), token, role);
  return {token, id: String(user._id)};
};
const http = async (path: string, token?: string, body?: unknown) => {
  const response = await fetch(`${base}${path}`, {method: body === undefined ? 'GET' : 'POST',
    headers: {...(token ? {Authorization: `Bearer ${token}`} : {}), 'Content-Type': 'application/json'},
    ...(body === undefined ? {} : {body: JSON.stringify(body)})});
  return {status: response.status, json: await response.json() as {data: {id: string; role: string; branchId: string} | Array<{id: string}>}};
};
const body = () => ({fullName: 'Synthetic Account', email: 'new@example.com', password: 'SyntheticPassword123!', branchId});
const path = '/admin/account-provisioning';

before(async () => {
  process.env.JWT_SECRET = 'owned-account-provisioning-test-secret';
  db = await MongoMemoryReplSet.create({replSet: {count: 1}});
  await mongoose.connect(db.getUri(), {autoIndex: false});
  await ensureTeacherAccountIndex();
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  base = `http://127.0.0.1:${address.port}/api`;
});
beforeEach(async () => {
  delete process.env.FINANCE_ACCOUNT_PROVISIONERS_JSON;
  for (const model of Object.values(mongoose.models))
    await mongoose.connection.db!.collection(model.collection.name).deleteMany({});
  branchId = String((await Branch.create({name: 'Synthetic Branch', code: 'SB', address: 'Test', city: 'Test'}))._id);
  ({token: admin, id: adminId} = await actor('super_admin'));
});
after(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await mongoose.disconnect();
  if (db) await db.stop();
  if (originalSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = originalSecret;
  if (originalGrants === undefined) delete process.env.FINANCE_ACCOUNT_PROVISIONERS_JSON;
  else process.env.FINANCE_ACCOUNT_PROVISIONERS_JSON = originalGrants;
});

test('Parent login is provisioned without granting a guardian relationship', async () => {
  const created = await http(`${path}/parent`, admin, body());
  assert.equal(created.status, 201);
  const data = created.json.data;
  assert.ok(!Array.isArray(data));
  assert.equal(data.role, 'parent');
  assert.equal(data.branchId, branchId);
  assert.deepEqual(Object.keys(data).sort(), ['id', 'fullName', 'email', 'role', 'branchId', 'isActive', 'createdAt'].sort());
  const user = await User.findById(data.id);
  assert.ok(user);
  assert.ok(await comparePassword(body().password, user.password));
  assert.equal((await http('/auth/login', undefined, {email: body().email, password: body().password})).status, 200);
  assert.equal(await mongoose.connection.db!.collection('parentstudentlinks').countDocuments({}), 0);
  assert.equal((await http(`${path}/parent`, admin, body())).status, 409);
});

test('Finance provisioning requires an explicit exact actor and Branch grant', async () => {
  assert.equal((await http(`${path}/finance/branches`, admin)).status, 403);
  assert.equal((await http(`${path}/finance`, admin, body())).status, 403);
  process.env.FINANCE_ACCOUNT_PROVISIONERS_JSON = '[{"userId":"invalid"}]';
  assert.equal((await http(`${path}/finance`, admin, body())).status, 403);
  process.env.FINANCE_ACCOUNT_PROVISIONERS_JSON = JSON.stringify([{userId: adminId, branchId}]);
  const branches = await http(`${path}/finance/branches`, admin);
  assert.equal(branches.status, 200);
  assert.deepEqual(branches.json.data, [{id: branchId, name: 'Synthetic Branch', code: 'SB'}]);
  const other = String((await Branch.create({name: 'Other Branch', code: 'OB', address: 'Test', city: 'Test'}))._id);
  assert.equal((await http(`${path}/finance`, admin, {...body(), branchId: other})).status, 403);
  const created = await http(`${path}/finance`, admin, body());
  assert.equal(created.status, 201);
  assert.ok(!Array.isArray(created.json.data));
  assert.equal(created.json.data.role, 'finance');
  assert.ok(!ROLE_PERMISSIONS.parent.includes(PERMISSIONS.FINANCE_ACCOUNTS_PROVISION));
});

test('authentication, role, active Branch, strict input and revoked sessions fail closed', async () => {
  assert.equal((await http(`${path}/parent`, undefined, body())).status, 401);
  const teacher = await actor('teacher');
  assert.equal((await http(`${path}/parent`, teacher.token, body())).status, 403);
  assert.equal((await http(`${path}/teacher`, admin, body())).status, 400);
  assert.equal((await http(`${path}/parent`, admin, {...body(), role: 'super_admin'})).status, 400);
  await Branch.updateOne({_id: branchId}, {$set: {isActive: false}});
  assert.equal((await http(`${path}/parent`, admin, body())).status, 404);
  await Session.updateOne({token: admin}, {$set: {isRevoked: true}});
  assert.equal((await http(`${path}/parent`, admin, body())).status, 401);
  assert.equal(await User.countDocuments({email: body().email}), 0);
});
