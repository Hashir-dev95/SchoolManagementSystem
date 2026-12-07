import assert from 'node:assert/strict';
import { before, beforeEach, after, afterEach, mock, test } from 'node:test';
import type { Server } from 'node:http';
import app from '../src/app';
import User from '../src/models/user';
import Session from '../src/models/session';
import { StudentEnrollment } from '../src/models/studentEnrollment';
import { ParentStudentLink } from '../src/models/parentStudentLink';
import { GateEvent, ensureGateEventIndexes } from '../src/models/gateEvent';
import {
  ensureGateFoundationIndexes,
  GateStaffAssignment,
  StudentCustodyState,
} from '../src/models/gateFoundation';
import {
  createGate,
  assignGateOperator,
} from '../src/services/gate-administration.service';
import {
  consumeGateEventPermit,
  recordGateEvent,
} from '../src/services/gate-event.service';
import {
  requireAutomatedReleaseAuthority,
  requireGateDuty,
} from '../src/services/gate-authority.service';
import { generateAccessToken } from '../src/services/jwt.service';
import { registerSession } from '../src/services/session.service';
import { Notification } from '../src/models/notification';
import { state, parentState, oid } from './helpers/parent-workspace.fixture';
let server: Server,
  base: string,
  operator: { id: string; token: string },
  gateId: string,
  assignmentId: string;
const old = process.env.GATE_ADMIN_BRANCH_IDS;
const identity = () => ({ userId: operator.id, role: 'gate_staff' as const });
const command = (id = 'observe') => ({
  studentId: String(state.student._id),
  enrollmentId: String(state.enrollment._id),
  type: 'entry_observed',
  clientOperationId: id,
});
async function http(path: string, token: string, body?: unknown) {
  const result = await fetch(base + '/api' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: result.status, body: await result.json() };
}
const path = () => '/gate/observations/' + gateId + '/' + assignmentId;
const parentPath = () =>
  '/parent/me/children/' + state.student._id + '/gate-events';
before(async () => {
  await ensureGateFoundationIndexes();
  await ensureGateEventIndexes();
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  base =
    'http://127.0.0.1:' + String((server.address() as { port: number }).port);
});
after(async () => {
  if (old === undefined) delete process.env.GATE_ADMIN_BRANCH_IDS;
  else process.env.GATE_ADMIN_BRANCH_IDS = old;
  await new Promise<void>(resolve => server.close(() => resolve()));
});
afterEach(() => mock.restoreAll());
beforeEach(async () => {
  process.env.GATE_ADMIN_BRANCH_IDS = JSON.stringify([
    String(state.branch._id),
  ]);
  const admin = await User.create({
    fullName: 'Synthetic Gate Admin',
    email: oid() + '@example.invalid',
    password: 'test-only',
    role: 'super_admin',
    isActive: true,
  });
  const adminToken = generateAccessToken(String(admin._id), 'super_admin');
  await registerSession(String(admin._id), adminToken, 'super_admin');
  const adminIdentity = {
    userId: String(admin._id),
    role: 'super_admin' as const,
  };
  const staff = await User.create({
    fullName: 'Synthetic Gate Operator',
    email: oid() + '@example.invalid',
    password: 'test-only',
    role: 'gate_staff',
    branchId: state.branch._id,
    isActive: true,
  });
  operator = {
    id: String(staff._id),
    token: generateAccessToken(String(staff._id), 'gate_staff'),
  };
  await registerSession(operator.id, operator.token, 'gate_staff');
  const gate = await createGate(
    adminIdentity,
    adminToken,
    String(state.branch._id),
    {
      code: 'TEST',
      name: 'Synthetic Gate',
      reason: 'Synthetic school gate setup',
      clientOperationId: 'gate',
    },
  );
  gateId = gate.id;
  const assignment = await assignGateOperator(
    adminIdentity,
    adminToken,
    String(state.branch._id),
    gateId,
    {
      operatorId: operator.id,
      duties: ['entry_record'],
      validFrom: new Date(Date.now() - 60000).toISOString(),
      validUntil: new Date(Date.now() + 3600000).toISOString(),
      reason: 'Synthetic school assignment',
      clientOperationId: 'assign',
    },
  );
  assignmentId = assignment.id;
});
test('authorized entry is attributed, immutable, idempotent and does not authorize release', async () => {
  const original = await http(path(), operator.token, command());
  assert.equal(original.status, 200, JSON.stringify(original.body));
  const replay = await http(path(), operator.token, command());
  assert.equal(replay.body.data.id, original.body.data.id);
  assert.equal(await GateEvent.countDocuments(), 1);
  const row = await GateEvent.findById(original.body.data.id).orFail();
  assert.equal(String(row.operatorId), operator.id);
  assert.equal(row.recordedAt instanceof Date, true);
  assert.throws(() => row.save(), /authorized observation service/);
  assert.throws(
    () =>
      GateEvent.updateOne(
        { _id: row._id },
        { $set: { type: 'entry_retracted' } },
      ),
    /typed authorized service/,
  );
  assert.equal(
    (await GateEvent.findById(row._id).orFail()).type,
    'entry_observed',
  );
  assert.equal(consumeGateEventPermit(row, null), false);
  assert.equal(await StudentCustodyState.countDocuments(), 0);
  assert.equal(await Notification.countDocuments(), 1);
  assert.throws(() => requireAutomatedReleaseAuthority());
  assert.throws(() =>
    requireGateDuty(
      { assignment: { duties: ['entry_record', 'exit_confirm'] } },
      'exit_confirm',
    ),
  );
});
test('append-only correction retains original and last-confirmed becomes Unknown', async () => {
  assert.equal(
    (await http(parentPath(), parentState.token)).body.data.lastConfirmedEvent,
    null,
  );
  const original = await http(path(), operator.token, command());
  const correction = await http(path(), operator.token, {
    ...command('correct'),
    type: 'entry_retracted',
    correctsEventId: original.body.data.id,
    reason: 'Synthetic entry was recorded in error',
  });
  assert.equal(correction.status, 200, JSON.stringify(correction.body));
  const history = await http(parentPath(), parentState.token);
  assert.equal(history.body.data.items.length, 2);
  assert.equal(history.body.data.lastConfirmedEvent, null);
  assert.equal(await GateEvent.countDocuments(), 2);
  assert.equal(
    history.body.data.items.some(
      (event: { reason?: string; operatorId?: string }) =>
        event.reason || event.operatorId,
    ),
    false,
  );
});
test('concurrent equivalent requests converge and conflicting replay is rejected', async () => {
  const results = await Promise.all([
    http(path(), operator.token, command()),
    http(path(), operator.token, command()),
  ]);
  for (const result of results)
    assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(results[0].body.data.id, results[1].body.data.id);
  assert.equal(await GateEvent.countDocuments(), 1);
  assert.equal(
    (
      await http(path(), operator.token, {
        ...command(),
        type: 'entry_retracted',
        correctsEventId: results[0].body.data.id,
        reason: 'Synthetic correction conflict',
      })
    ).status,
    409,
  );
});
test('authentication, wrong role, foreign identifiers and unsupported fields fail without writes', async () => {
  assert.equal((await http(path(), '')).status, 401);
  assert.equal((await http(path(), parentState.token, command())).status, 403);
  for (const body of [
    { ...command(), type: 'exit_confirm' },
    { ...command(), operatorId: operator.id },
    { ...command(), recordedAt: new Date().toISOString() },
  ])
    assert.equal((await http(path(), operator.token, body)).status, 400);
  assert.equal(
    (await http(path(), operator.token, { ...command(), studentId: oid() }))
      .status,
    404,
  );
  assert.equal(
    (await http(path(), operator.token, { ...command(), enrollmentId: oid() }))
      .status,
    404,
  );
  assert.equal(await GateEvent.countDocuments(), 0);
});
for (const change of [
  'assignment',
  'session',
  'role',
  'branch',
  'enrollment',
  'expiry',
] as const)
  test(
    'current ' +
      change +
      ' revocation denies new observations and receipt replay',
    async () => {
      assert.equal((await http(path(), operator.token, command())).status, 200);
      if (change === 'assignment')
        await GateStaffAssignment.collection.updateOne(
          { _id: new (await import('mongoose')).Types.ObjectId(assignmentId) },
          { $set: { status: 'revoked' } },
        );
      if (change === 'session')
        await Session.updateOne(
          { token: operator.token },
          { $set: { isRevoked: true } },
        );
      if (change === 'role')
        await User.updateOne(
          { _id: operator.id },
          { $set: { role: 'teacher' } },
        );
      if (change === 'branch')
        await User.updateOne(
          { _id: operator.id },
          { $set: { branchId: state.foreign._id } },
        );
      if (change === 'enrollment')
        await StudentEnrollment.collection.updateOne(
          { _id: state.enrollment._id },
          { $set: { status: 'transferred' } },
        );
      if (change === 'expiry')
        await GateStaffAssignment.collection.updateOne(
          { _id: new (await import('mongoose')).Types.ObjectId(assignmentId) },
          { $set: { validUntil: new Date(Date.now() - 1) } },
        );
      assert.ok(
        [401, 403, 404].includes(
          (await http(path(), operator.token, command())).status,
        ),
      );
      assert.equal(await GateEvent.countDocuments(), 1);
    },
  );
test('Parent revocation conceals retained history and Principal reads require own Branch safety authority', async () => {
  await http(path(), operator.token, command());
  const principalToken = generateAccessToken(
    String(parentState.verifier._id),
    'principal',
  );
  await registerSession(
    String(parentState.verifier._id),
    principalToken,
    'principal',
  );
  assert.equal(
    (await http('/principal/gate-events', principalToken)).body.data.items
      .length,
    1,
  );
  await User.updateOne(
    { _id: parentState.verifier._id },
    { $set: { branchId: state.foreign._id } },
  );
  assert.equal(
    (await http('/principal/gate-events', principalToken)).body.data.items
      .length,
    0,
  );
  await ParentStudentLink.updateOne(
    { _id: parentState.link._id },
    { $set: { status: 'revoked' } },
  );
  assert.ok(
    [403, 404].includes((await http(parentPath(), parentState.token)).status),
  );
  assert.equal(await GateEvent.countDocuments(), 1);
});
test('failure after event persistence rolls back the complete transaction', async () => {
  const save = GateEvent.prototype.save;
  mock.method(
    GateEvent.prototype,
    'save',
    async function (
      this: InstanceType<typeof GateEvent>,
      ...args: Parameters<typeof save>
    ) {
      await save.apply(this, args);
      throw new Error('Synthetic failure');
    },
  );
  await assert.rejects(
    recordGateEvent(
      identity(),
      operator.token,
      gateId,
      assignmentId,
      command(),
    ),
  );
  assert.equal(await GateEvent.countDocuments(), 0);
  assert.equal(await Notification.countDocuments(), 0);
});

test('operator history remains assignment, operator and exact enrollment scoped', async () => {
  const saved = await http(path(), operator.token, command());
  const historyPath =
    path() +
    '/students/' +
    state.student._id +
    '?enrollmentId=' +
    state.enrollment._id;
  const own = await http(historyPath, operator.token);
  assert.equal(own.status, 200, JSON.stringify(own.body));
  assert.equal(own.body.data.items[0].id, saved.body.data.id);
  assert.equal((await http(historyPath, parentState.token)).status, 403);
  assert.equal(
    (
      await http(
        path() + '/students/' + state.student._id + '?enrollmentId=' + oid(),
        operator.token,
      )
    ).status,
    404,
  );
});

test('Gate notification counts, pagination, details and read markers conceal revoked relationships',async()=>{
 const result=await http(path(),operator.token,command());assert.equal(result.status,200);
 const rows=await Notification.find({sourceType:'gate_event'}).lean();assert.equal(rows.length,1);const notice=rows[0]!;
 assert.equal(String(notice.recipientUserId),String(parentState.parent._id));assert.equal(notice.eventType,'entry_observed');
 assert.equal(notice.title,'A school observation was updated');assert.equal(notice.body,'Open the school app to view information available to your account.');
 const inbox=await http('/notifications/me?limit=1&offset=0',parentState.token);assert.equal(inbox.body.data.total,1);assert.equal(inbox.body.data.unread,1);assert.equal(inbox.body.data.items[0].deepLink.type,'gate_event');
 assert.equal((await http('/notifications/'+notice._id,parentState.otherToken)).status,404);
 await ParentStudentLink.updateOne({_id:parentState.link._id},{$set:{status:'revoked'}});
 const hidden=await http('/notifications/me?limit=1&offset=0',parentState.token);assert.equal(hidden.body.data.total,0);assert.equal(hidden.body.data.unread,0);assert.equal(hidden.body.data.nextOffset,null);
 assert.equal((await http('/notifications/'+notice._id,parentState.token)).status,404);
 assert.equal((await http('/notifications/'+notice._id+'/read',parentState.token,{clientOperationId:'gate-read-operation-0001'})).status,404);
 assert.equal(await Notification.countDocuments(),1);
});
test('entry retraction has its own generic notification while enrollment loss conceals both',async()=>{
 const first=await http(path(),operator.token,command());
 await http(path(),operator.token,{...command('correction'),type:'entry_retracted',correctsEventId:first.body.data.id,reason:'PRIVATE synthetic correction reason'});
 const notices=await Notification.find({sourceType:'gate_event'}).lean();assert.equal(notices.length,2);assert.deepEqual(notices.map(n=>n.eventType).sort(),['entry_observed','entry_retracted']);
 for(const notice of notices)assert.equal(JSON.stringify({title:notice.title,body:notice.body}).includes('PRIVATE'),false);
 await StudentEnrollment.collection.updateOne({_id:state.enrollment._id},{$set:{status:'transferred'}});
 const hidden=await http('/notifications/me',parentState.token);assert.equal(hidden.body.data.total,0);assert.equal(await GateEvent.countDocuments(),2);
});

test('failure after notification persistence rolls back notice and source event together',async()=>{
 const save=Notification.prototype.save;mock.method(Notification.prototype,'save',async function(this:InstanceType<typeof Notification>,...args:Parameters<typeof save>){await save.apply(this,args);throw new Error('Synthetic delivery persistence failure');});
 await assert.rejects(recordGateEvent(identity(),operator.token,gateId,assignmentId,command()));assert.equal(await GateEvent.countDocuments(),0);assert.equal(await Notification.countDocuments(),0);
});
