import assert from 'node:assert/strict';
import test, {after, before} from 'node:test';
import {MongoClient, ObjectId} from 'mongodb';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import {applyStudentUserLinkReconciliation, planStudentUserLinkReconciliation, type StudentUserLinkMapping} from '../src/services/student-user-link-reconciliation';

let replica: MongoMemoryReplSet;
let client: MongoClient;

async function seedAcademicScope(db: ReturnType<MongoClient['db']>, branchId: ObjectId, studentIds: ObjectId[]) {
  const classId = new ObjectId();
  const sectionId = new ObjectId();
  await db.collection('branches').insertOne({_id: branchId, isActive: true});
  await db.collection('schoolclasses').insertOne({_id: classId, branchId, isActive: true});
  await db.collection('sections').insertOne({_id: sectionId, branchId, classId, isActive: true});
  if (studentIds.length) await db.collection('studentenrollments').insertMany(studentIds.map(studentId => ({studentId, branchId, classId, sectionId, status: 'active', effectiveFrom: new Date(Date.now() - 1000)})));
  return {classId, sectionId};
}

before(async () => {
  replica = await MongoMemoryReplSet.create({replSet: {count: 1}});
  client = await new MongoClient(replica.getUri()).connect();
});

after(async () => {
  await client?.close();
  await replica?.stop();
});

test('dry-run is read-only and approved mapping is transactional and idempotent', async () => {
  const db = client.db(`student_user_link_dry_run_${new ObjectId().toHexString()}`);
  const students = db.collection('students');
  const users = db.collection('users');
  const enrollmentHistory = db.collection('studentenrollments');
  const branchId = new ObjectId();
  const studentIds = [new ObjectId(), new ObjectId()];
  const userIds = [new ObjectId(), new ObjectId()];
  const {classId, sectionId} = await seedAcademicScope(db, branchId, studentIds);
  await students.insertMany(studentIds.map((id, index) => ({_id: id, branchId, classId, sectionId, admissionNumber: `SYN-${index}`, isActive: true})));
  await users.insertMany(userIds.map(_id => ({_id, branchId, role: 'student', isActive: true})));
  const mappings: StudentUserLinkMapping[] = studentIds.map((studentId, index) => ({
    studentId: studentId.toHexString(),
    branchId: branchId.toHexString(),
    userId: userIds[index].toHexString(),
  }));

  const dryRun = await planStudentUserLinkReconciliation(db, mappings);
  assert.equal(dryRun.length, 2);
  assert.ok(dryRun.every(item => item.action === 'link'));
  assert.equal(await students.countDocuments({userId: {$exists: true}}), 0);
  await assert.rejects(applyStudentUserLinkReconciliation(db, mappings, ''), /approved Lead Engineer change reference/);
  assert.equal(await db.collection('school_app_migration_locks').countDocuments({}), 0);

  const applied = await applyStudentUserLinkReconciliation(db, mappings, 'LEAD-APPROVED-TEST');
  assert.equal(applied.length, 2);
  assert.equal(await students.countDocuments({userId: {$exists: true}}), 2);
  assert.equal(await enrollmentHistory.countDocuments({studentId: {$in: studentIds}}), 2);
  assert.equal(await students.createIndex({userId: 1}, {unique: true}), 'userId_1');

  const replay = await applyStudentUserLinkReconciliation(db, mappings, 'LEAD-APPROVED-TEST');
  assert.ok(replay.every(item => item.action === 'already_applied'));
  assert.equal(await students.countDocuments({}), 2);
});

test('reconciliation rejects cross-Branch target accounts and leaves Student identity unchanged', async () => {
  const db = client.db(`student_user_link_cross_branch_${new ObjectId().toHexString()}`);
  const students = db.collection('students');
  const users = db.collection('users');
  const branchId = new ObjectId();
  const studentId = new ObjectId();
  const userId = new ObjectId();
  const {classId, sectionId} = await seedAcademicScope(db, branchId, [studentId]);
  await students.insertOne({_id: studentId, branchId, classId, sectionId, admissionNumber: 'SYN-CROSS', isActive: true});
  await users.insertOne({_id: userId, branchId: new ObjectId(), role: 'student', isActive: true});
  const mappings = [{studentId: studentId.toHexString(), branchId: branchId.toHexString(), userId: userId.toHexString()}];

  await assert.rejects(planStudentUserLinkReconciliation(db, mappings), /same Branch/);
  assert.equal(await students.countDocuments({_id: studentId, userId: {$exists: false}}), 1);
});

test('reconciliation requires complete manifest coverage before any write', async () => {
  const db = client.db(`student_user_link_manifest_${new ObjectId().toHexString()}`);
  const students = db.collection('students');
  const users = db.collection('users');
  const branchId = new ObjectId();
  const studentIds = [new ObjectId(), new ObjectId()];
  const userId = new ObjectId();
  const {classId, sectionId} = await seedAcademicScope(db, branchId, studentIds);
  await students.insertMany(studentIds.map((id, index) => ({_id: id, branchId, classId, sectionId, admissionNumber: `SYN-MISSING-${index}`, isActive: true})));
  await users.insertOne({_id: userId, branchId, role: 'student', isActive: true});
  const incomplete = [{studentId: studentIds[0].toHexString(), branchId: branchId.toHexString(), userId: userId.toHexString()}];

  await assert.rejects(planStudentUserLinkReconciliation(db, incomplete), /cover every Student/);
  assert.equal(await students.countDocuments({userId: {$exists: true}}), 0);
});

test('reconciliation refuses to invent links for incomplete legacy Student records', async () => {
  const db = client.db(`student_user_link_orphan_${new ObjectId().toHexString()}`);
  const students = db.collection('students');
  const users = db.collection('users');
  const branchId = new ObjectId();
  const studentId = new ObjectId();
  const userId = new ObjectId();
  await students.insertOne({_id: studentId, branchId});
  await users.insertOne({_id: userId, branchId, role: 'student', isActive: true});
  const mapping = [{studentId: studentId.toHexString(), branchId: branchId.toHexString(), userId: userId.toHexString()}];

  await assert.rejects(planStudentUserLinkReconciliation(db, mapping), /incomplete or inactive/);
  assert.equal(await students.countDocuments({_id: studentId, userId: {$exists: false}}), 1);
});

test('concurrent conflicting reconciliations serialize and cannot overwrite a committed mapping', async () => {
  const db = client.db(`student_user_link_concurrent_${new ObjectId().toHexString()}`);
  const students = db.collection('students');
  const users = db.collection('users');
  const branchId = new ObjectId();
  const studentIds = [new ObjectId(), new ObjectId()];
  const userIds = [new ObjectId(), new ObjectId(), new ObjectId()];
  const {classId, sectionId} = await seedAcademicScope(db, branchId, studentIds);
  await students.insertMany(studentIds.map((id, index) => ({_id: id, branchId, classId, sectionId, admissionNumber: `SYN-CONCURRENT-${index}`, isActive: true})));
  await users.insertMany(userIds.map(_id => ({_id, branchId, role: 'student', isActive: true})));
  const firstManifest = studentIds.map((studentId, index) => ({
    studentId: studentId.toHexString(),
    branchId: branchId.toHexString(),
    userId: userIds[index].toHexString(),
  }));
  const conflictingManifest = firstManifest.map((mapping, index) => ({
    ...mapping,
    ...(index === 0 ? {userId: userIds[2].toHexString()} : {}),
  }));

  const outcomes = await Promise.allSettled([
    applyStudentUserLinkReconciliation(db, firstManifest, 'LEAD-APPROVED-CONCURRENCY-TEST'),
    applyStudentUserLinkReconciliation(db, conflictingManifest, 'LEAD-APPROVED-CONCURRENCY-TEST'),
  ]);

  assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter(result => result.status === 'rejected').length, 1);
  assert.equal(await students.countDocuments({userId: {$exists: true}}), 2);
  assert.equal(await students.countDocuments({userId: {$in: userIds}}), 2);
  assert.equal(await students.createIndex({userId: 1}, {unique: true}), 'userId_1');
  assert.equal(await db.collection('school_app_migration_locks').countDocuments({}), 0);
});
