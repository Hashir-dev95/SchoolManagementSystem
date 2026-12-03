import assert from 'node:assert/strict';
import test, {after, before} from 'node:test';
import {MongoClient, ObjectId} from 'mongodb';
import {MongoMemoryServer} from 'mongodb-memory-server';
import {describeIndexStartupFailure} from '../src/services/index-startup-diagnostics';

let mongo: MongoMemoryServer;
let client: MongoClient;

before(async () => {
  mongo = await MongoMemoryServer.create();
  client = await new MongoClient(mongo.getUri()).connect();
});

after(async () => {
  await client?.close();
  await mongo?.stop();
});

test('duplicate key diagnostics identify the safe startup operation and index without key values', () => {
  const diagnostic = describeIndexStartupFailure('Student.createIndexes', {
    code: 11000,
    keyPattern: {userId: 1},
    message: 'E11000 duplicate key error collection: school_management.students index: userId_1 dup key: { userId: "private-value" }',
  });

  assert.deepEqual(diagnostic, {
    operation: 'Student.createIndexes',
    category: 'duplicate-key',
    code: 11000,
    collection: 'students',
    index: 'userId_1',
    keyFields: ['userId'],
  });
  assert.equal(JSON.stringify(diagnostic).includes('private-value'), false);
});

test('index option conflicts are categorized without exposing driver messages', () => {
  const diagnostic = describeIndexStartupFailure('Attendance.createIndexes', {
    code: 85,
    message: 'IndexOptionsConflict private host and credential data',
  });

  assert.deepEqual(diagnostic, {
    operation: 'Attendance.createIndexes',
    category: 'index-options-conflict',
    code: 85,
  });
});

test('unexpected operation labels and non-Mongo errors are safely generalized', () => {
  const diagnostic = describeIndexStartupFailure('Student.createIndexes\nsecret', new Error('sensitive detail'));

  assert.deepEqual(diagnostic, {
    operation: 'unknown-index-operation',
    category: 'index-initialization-failed',
  });
  assert.equal(JSON.stringify(diagnostic).includes('sensitive'), false);
});

test('synthetic legacy missing user links block the required unique index without changing records', async () => {
  const collection = client.db('startup_index_test').collection('students_missing_user_links');
  await collection.insertMany([{_id: new ObjectId(), admissionNumber: 'SYN-001'}, {_id: new ObjectId(), admissionNumber: 'SYN-002'}]);

  await assert.rejects(
    collection.createIndex({userId: 1}, {unique: true}),
    error => (error as {code?: number}).code === 11000,
  );

  assert.equal(await collection.countDocuments({}), 2);
  assert.deepEqual(await collection.listIndexes().toArray().then(indexes => indexes.map(index => index.name)), ['_id_']);
});

test('synthetic valid distinct account links permit the canonical unique index', async () => {
  const collection = client.db('startup_index_test').collection('students_valid_user_links');
  await collection.insertMany([
    {_id: new ObjectId(), userId: new ObjectId(), admissionNumber: 'SYN-003'},
    {_id: new ObjectId(), userId: new ObjectId(), admissionNumber: 'SYN-004'},
  ]);

  assert.equal(await collection.createIndex({userId: 1}, {unique: true}), 'userId_1');
  assert.equal(await collection.countDocuments({}), 2);
});
