import assert from 'node:assert/strict';
import {after, before, beforeEach, test} from 'node:test';
import type {Server} from 'node:http';
import mongoose from 'mongoose';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import app from '../src/app';
import Branch from '../src/models/branch';
import PrincipalTask from '../src/models/principalTask';
import Session from '../src/models/session';
import User, {type UserRole} from '../src/models/user';
import {generateAccessToken} from '../src/services/jwt.service';
import {registerSession} from '../src/services/session.service';

let database: MongoMemoryReplSet;
let server: Server;
let base: string;
let branchA: mongoose.Types.ObjectId;
let branchB: mongoose.Types.ObjectId;
type Actor = {id: mongoose.Types.ObjectId; token: string};
let principal: Actor, teacher: Actor, peerTeacher: Actor, foreignTeacher: Actor, student: Actor;
const oldSecret = process.env.JWT_SECRET;

const actor = async (name: string, role: UserRole, branchId?: mongoose.Types.ObjectId): Promise<Actor> => {
  const user = await new User({fullName: name, email: `${name}@test.invalid`, password: 'fixture-only', role, branchId}).save();
  const token = generateAccessToken(String(user._id), role);
  await registerSession(String(user._id), token, role);
  return {id: user._id, token};
};

const task = (assignee: Actor, branchId = branchA) => new PrincipalTask({
  branchId, title: 'Synthetic support task', description: 'Synthetic task detail', createdBy: principal.id,
  assignedTo: assignee.id, priority: 'normal', status: 'pending', history: [],
}).save();

const request = async (path: string, method = 'GET', body?: unknown, person?: Actor) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {...(body === undefined ? {} : {'Content-Type': 'application/json'}), ...(person ? {Authorization: `Bearer ${person.token}`} : {})},
    ...(body === undefined ? {} : {body: JSON.stringify(body)}),
  });
  return {status: response.status, body: await response.json() as Record<string, unknown>};
};

before(async () => {
  process.env.JWT_SECRET = 'isolated-assigned-support-task-test-secret';
  database = await MongoMemoryReplSet.create({replSet: {count: 1}});
  await mongoose.connect(database.getUri(), {dbName: 'assigned_support_task_tests', autoIndex: false});
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  base = `http://127.0.0.1:${address.port}/api`;
});

beforeEach(async () => {
  await Promise.all([PrincipalTask.collection.deleteMany({}), Session.collection.deleteMany({}), User.collection.deleteMany({}), Branch.collection.deleteMany({})]);
  branchA = (await Branch.create({name: 'Synthetic Branch A', code: 'SYN-A', address: 'Synthetic', city: 'Test'}))._id;
  branchB = (await Branch.create({name: 'Synthetic Branch B', code: 'SYN-B', address: 'Synthetic', city: 'Test'}))._id;
  principal = await actor('principal', 'principal', branchA);
  teacher = await actor('teacher', 'teacher', branchA);
  peerTeacher = await actor('peer-teacher', 'teacher', branchA);
  foreignTeacher = await actor('foreign-teacher', 'teacher', branchB);
  student = await actor('student', 'student', branchA);
});

after(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  await mongoose.disconnect();
  if (database) await database.stop();
  if (oldSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = oldSecret;
});

test('assigned task list and detail require current Teacher role and exact Branch/account assignment', async () => {
  const own = await task(teacher);
  const peerTask = await task(peerTeacher);
  const foreignTask = await task(foreignTeacher, branchB);
  assert.equal((await request('/teacher/assigned-support-tasks')).status, 401);
  assert.equal((await request('/teacher/assigned-support-tasks', 'GET', undefined, student)).status, 403);
  assert.equal((await request('/teacher/assigned-support-tasks', 'GET', undefined, principal)).status, 403);
  const list = await request('/teacher/assigned-support-tasks', 'GET', undefined, teacher);
  assert.equal(list.status, 200);
  const rows = list.body.data as Array<Record<string, unknown>>;
  assert.deepEqual(rows.map(row => row.id), [String(own._id)]);
  assert.equal(rows[0].assignedBy, 'principal');
  assert.equal('assignedTo' in rows[0], false);
  assert.equal('createdBy' in rows[0], false);
  assert.equal('__v' in rows[0], false);
  assert.equal((await request(`/teacher/assigned-support-tasks/${peerTask._id}`, 'GET', undefined, teacher)).status, 404);
  assert.equal((await request(`/teacher/assigned-support-tasks/${foreignTask._id}`, 'GET', undefined, teacher)).status, 404);
  assert.equal((await request(`/teacher/assigned-support-tasks/${own._id}`, 'GET', undefined, teacher)).status, 200);
});

test('only the assigned Teacher can start and complete a task with attributed immutable-history entries', async () => {
  const own = await task(teacher);
  const peerTask = await task(peerTeacher);
  const denied = await request(`/teacher/assigned-support-tasks/${peerTask._id}`, 'PATCH', {action: 'start'}, teacher);
  assert.equal(denied.status, 404);
  const started = await request(`/teacher/assigned-support-tasks/${own._id}`, 'PATCH', {action: 'start'}, teacher);
  assert.equal(started.status, 200);
  assert.equal((started.body.data as Record<string, unknown>).status, 'in_progress');
  const startHistory = (started.body.data as {history: Array<{action: string; actor: string}>}).history;
  assert.deepEqual(startHistory.map(item => item.action), ['start']);
  assert.equal(startHistory[0].actor, 'teacher');
  const completed = await request(`/teacher/assigned-support-tasks/${own._id}`, 'PATCH', {action: 'complete'}, teacher);
  assert.equal(completed.status, 200);
  assert.equal((completed.body.data as Record<string, unknown>).status, 'completed');
  const doneHistory = (completed.body.data as {history: Array<{action: string}>}).history;
  assert.deepEqual(doneHistory.map(item => item.action), ['start', 'complete']);
  assert.equal((await request(`/teacher/assigned-support-tasks/${own._id}`, 'PATCH', {action: 'complete'}, teacher)).status, 409);
  const persisted = await PrincipalTask.findById(own._id).orFail();
  assert.equal(persisted.status, 'completed');
  assert.equal(persisted.history.length, 2);
  assert.equal(String(persisted.history[0].performedBy), String(teacher.id));
  assert.equal(String(persisted.history[1].performedBy), String(teacher.id));
});

test('unknown filters, extra action fields and Principal-only cancellation are rejected without mutation', async () => {
  const own = await task(teacher);
  assert.equal((await request('/teacher/assigned-support-tasks?unexpected=true', 'GET', undefined, teacher)).status, 400);
  assert.equal((await request(`/teacher/assigned-support-tasks/${own._id}`, 'PATCH', {action: 'cancel'}, teacher)).status, 400);
  assert.equal((await request(`/teacher/assigned-support-tasks/${own._id}`, 'PATCH', {action: 'start', status: 'completed'}, teacher)).status, 400);
  const persisted = await PrincipalTask.findById(own._id).orFail();
  assert.equal(persisted.status, 'pending');
  assert.equal(persisted.history.length, 0);
});

test('session revocation and Teacher Branch reassignment deny actions after login', async () => {
  const own = await task(teacher);
  await Session.updateOne({token: teacher.token}, {$set: {isRevoked: true}});
  assert.equal((await request('/teacher/assigned-support-tasks', 'GET', undefined, teacher)).status, 401);
  const freshTeacher = await actor('fresh-teacher', 'teacher', branchA);
  const secondTask = await task(freshTeacher);
  await User.updateOne({_id: freshTeacher.id}, {$set: {branchId: branchB}});
  assert.equal((await request(`/teacher/assigned-support-tasks/${secondTask._id}`, 'GET', undefined, freshTeacher)).status, 404);
  assert.equal((await request(`/teacher/assigned-support-tasks/${secondTask._id}`, 'PATCH', {action: 'start'}, freshTeacher)).status, 404);
  const ownTask = await PrincipalTask.findById(own._id).orFail();
  assert.equal(ownTask.status, 'pending');
  assert.equal(ownTask.history.length, 0);
});

test('concurrent duplicate starts have one winner and preserve a single lifecycle event', async () => {
  const own = await task(teacher);
  const [first, second] = await Promise.all([
    request(`/teacher/assigned-support-tasks/${own._id}`, 'PATCH', {action: 'start'}, teacher),
    request(`/teacher/assigned-support-tasks/${own._id}`, 'PATCH', {action: 'start'}, teacher),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [200, 409]);
  const persisted = await PrincipalTask.findById(own._id).orFail();
  assert.equal(persisted.status, 'in_progress');
  assert.equal(persisted.history.length, 1);
});
