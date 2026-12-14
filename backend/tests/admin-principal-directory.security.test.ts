import assert from 'node:assert/strict';
import {after, before, beforeEach, test} from 'node:test';
import type {Server} from 'node:http';
import mongoose from 'mongoose';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import app from '../src/app';
import Branch from '../src/models/branch';
import Session from '../src/models/session';
import User, {type UserRole} from '../src/models/user';
import {generateAccessToken} from '../src/services/jwt.service';
import {registerSession} from '../src/services/session.service';

let database: MongoMemoryReplSet;
let server: Server;
let base: string;
let branchA: string;
let branchB: string;
let adminToken: string;
let teacherToken: string;
let branchAdminToken: string;
const priorSecret = process.env.JWT_SECRET;

const actor = async (name: string, role: UserRole, branchId?: string) => {
  const user = await new User({
    fullName: name,
    email: `${new mongoose.Types.ObjectId()}@test.invalid`,
    password: 'fixture-only-secret',
    role,
    branchId,
  }).save();
  const token = generateAccessToken(String(user._id), role);
  await registerSession(String(user._id), token, role);
  return {id: String(user._id), token};
};

const request = async (query: string, token?: string) => {
  const response = await fetch(`${base}/admin/principals${query}`, {
    headers: token ? {Authorization: `Bearer ${token}`} : {},
  });
  return {status: response.status, body: await response.json() as any};
};

before(async () => {
  process.env.JWT_SECRET = 'isolated-principal-directory-security-test-secret';
  database = await MongoMemoryReplSet.create({replSet: {count: 1}});
  await mongoose.connect(database.getUri(), {dbName: 'principal_directory_tests', autoIndex: false});
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  base = `http://127.0.0.1:${address.port}/api`;
});

beforeEach(async () => {
  await Promise.all([User.collection.deleteMany({}), Session.collection.deleteMany({}), Branch.collection.deleteMany({})]);
  branchA = String((await Branch.create({name: 'Main Campus', code: 'MAIN', address: 'Synthetic', city: 'Test'}))._id);
  branchB = String((await Branch.create({name: 'Other Campus', code: 'OTHER', address: 'Synthetic', city: 'Test'}))._id);
  adminToken = (await actor('Directory Administrator', 'super_admin')).token;
  teacherToken = (await actor('Teacher', 'teacher', branchA)).token;
  branchAdminToken = (await actor('Branch-bound Administrator', 'super_admin', branchA)).token;
});

after(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  await mongoose.disconnect();
  if (database) await database.stop();
  if (priorSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = priorSecret;
});

test('Principal directory requires authentication and Super Admin role', async () => {
  assert.equal((await request(`?branchId=${branchA}`)).status, 401);
  assert.equal((await request(`?branchId=${branchA}`, teacherToken)).status, 403);
  assert.equal((await request('?', adminToken)).status, 400);
});

test('Principal directory is Branch-scoped and returns only an allow-listed projection', async () => {
  const own = await actor('Synthetic Principal One', 'principal', branchA);
  const ownTwo = await actor('Synthetic Principal Two', 'principal', branchA);
  const foreign = await actor('Foreign Principal', 'principal', branchB);
  const response = await request(`?branchId=${branchA}`, adminToken);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.data.principals.map((row: {id: string}) => row.id).sort(), [own.id, ownTwo.id].sort());
  assert.ok(!response.body.data.principals.some((row: {id: string}) => row.id === foreign.id));
  for (const row of response.body.data.principals) {
    assert.deepEqual(Object.keys(row).sort(), ['branchId', 'createdAt', 'email', 'fullName', 'id', 'isActive']);
    assert.equal(row.branchId, branchA);
    assert.equal('password' in row, false);
  }
});

test('search is literal, status filters are explicit and non-global administrators are denied', async () => {
  await actor('Principal [A]', 'principal', branchA);
  const inactive = await actor('Inactive Principal', 'principal', branchA);
  await User.updateOne({_id: inactive.id}, {$set: {isActive: false}});
  const activeMatch = await request(`?branchId=${branchA}&search=%5BA%5D&status=active`, adminToken);
  assert.equal(activeMatch.status, 200);
  assert.deepEqual(activeMatch.body.data.principals.map((row: {fullName: string}) => row.fullName), ['Principal [A]']);
  const inactiveMatch = await request(`?branchId=${branchA}&status=inactive`, adminToken);
  assert.equal(inactiveMatch.body.data.principals.length, 1);
  assert.equal(inactiveMatch.body.data.principals[0].id, inactive.id);
  assert.equal((await request(`?branchId=${branchA}`, branchAdminToken)).status, 403);
});

test('directory bounds pages and rejects unknown or malformed query fields', async () => {
  for (let index = 0; index < 51; index += 1)
    await actor(`Principal ${index}`, 'principal', branchA);
  const first = await request(`?branchId=${branchA}`, adminToken);
  assert.equal(first.status, 200);
  assert.equal(first.body.data.principals.length, 50);
  assert.equal(typeof first.body.data.nextBeforeId, 'string');
  const next = await request(`?branchId=${branchA}&beforeId=${first.body.data.nextBeforeId}`, adminToken);
  assert.equal(next.body.data.principals.length, 1);
  assert.equal(next.body.data.nextBeforeId, null);
  assert.equal((await request(`?branchId=${branchA}&unexpected=true`, adminToken)).status, 400);
  assert.equal((await request(`?branchId=${branchA}&status=all&beforeId=bad`, adminToken)).status, 400);
});
