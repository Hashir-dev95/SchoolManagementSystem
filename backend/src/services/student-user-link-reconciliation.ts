import type {ClientSession, Db} from 'mongodb';
import {ObjectId} from 'mongodb';
import {randomUUID} from 'node:crypto';

export interface StudentUserLinkMapping {
  studentId: string;
  branchId: string;
  userId: string;
}

export interface StudentUserLinkPlanItem {
  studentId: string;
  branchId: string;
  userId: string;
  action: 'link' | 'already_applied';
}

export class StudentUserLinkReconciliationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StudentUserLinkReconciliationError';
  }
}

function reject(message: string): never {
  throw new StudentUserLinkReconciliationError(message);
}

function parseObjectId(value: string): ObjectId {
  if (!/^[a-f\d]{24}$/i.test(value)) reject('Reconciliation manifest contains an invalid identifier.');
  return new ObjectId(value);
}

function validateMappings(mappings: StudentUserLinkMapping[]): void {
  if (!Array.isArray(mappings) || mappings.length === 0) reject('Reconciliation manifest must contain at least one mapping.');
  const students = new Set<string>();
  const users = new Set<string>();
  for (const mapping of mappings) {
    if (!mapping || typeof mapping !== 'object') reject('Reconciliation manifest contains an invalid mapping.');
    const studentId = parseObjectId(mapping.studentId).toHexString();
    const branchId = parseObjectId(mapping.branchId).toHexString();
    const userId = parseObjectId(mapping.userId).toHexString();
    if (students.has(studentId) || users.has(userId)) reject('Reconciliation manifest contains duplicate Student or User mappings.');
    students.add(studentId);
    users.add(userId);
    if (!branchId) reject('Reconciliation manifest contains an invalid Branch mapping.');
  }
}

function sameId(left: unknown, right: ObjectId): boolean {
  return left instanceof ObjectId && left.equals(right);
}

export async function planStudentUserLinkReconciliation(
  db: Db,
  mappings: StudentUserLinkMapping[],
  session?: ClientSession,
): Promise<StudentUserLinkPlanItem[]> {
  validateMappings(mappings);
  const students = db.collection('students');
  const users = db.collection('users');
  const branches = db.collection('branches');
  const classes = db.collection('schoolclasses');
  const sections = db.collection('sections');
  const enrollments = db.collection('studentenrollments');
  const options = session ? {session} : undefined;
  const missing = await students.find(
    {$or: [{userId: {$exists: false}}, {userId: null}]},
    {...options, projection: {_id: 1}},
  ).toArray();
  const mappedStudents = new Set(mappings.map(item => parseObjectId(item.studentId).toHexString()));
  if (missing.some(row => !mappedStudents.has(String(row._id)))) {
    reject('Manifest must cover every Student with a missing account link.');
  }

  const plan: StudentUserLinkPlanItem[] = [];
  for (const mapping of mappings) {
    const studentId = parseObjectId(mapping.studentId);
    const branchId = parseObjectId(mapping.branchId);
    const userId = parseObjectId(mapping.userId);
    const [student, user] = await Promise.all([
      students.findOne({_id: studentId}, {...options, projection: {_id: 1, branchId: 1, classId: 1, sectionId: 1, admissionNumber: 1, isActive: 1, userId: 1}}),
      users.findOne({_id: userId}, {...options, projection: {_id: 1, branchId: 1, role: 1, isActive: 1}}),
    ]);
    if (!student || !sameId(student.branchId, branchId)) reject('Student is unavailable or outside the manifest Branch.');
    if (!student.classId || !student.sectionId || typeof student.admissionNumber !== 'string' || !student.admissionNumber || student.isActive !== true) {
      reject('Student record is incomplete or inactive and requires separate human review.');
    }
    if (!user || user.role !== 'student' || user.isActive !== true || !sameId(user.branchId, branchId)) {
      reject('Target account must be an active Student User in the same Branch.');
    }
    const [branch, schoolClass, section, enrollment] = await Promise.all([
      branches.findOne({_id: branchId}, {...options, projection: {_id: 1, isActive: 1}}),
      classes.findOne({_id: student.classId}, {...options, projection: {_id: 1, branchId: 1}}),
      sections.findOne({_id: student.sectionId}, {...options, projection: {_id: 1, branchId: 1, classId: 1}}),
      enrollments.findOne({
        studentId,
        branchId,
        status: 'active',
        effectiveFrom: {$type: 'date', $lte: new Date()},
        $or: [{effectiveTo: {$exists: false}}, {effectiveTo: null}],
      }, {...options, projection: {_id: 1, classId: 1, sectionId: 1}}),
    ]);
    if (!branch?.isActive || !schoolClass || !sameId(schoolClass.branchId, branchId) ||
        !section || !sameId(section.branchId, branchId) || !sameId(section.classId, student.classId) ||
        !enrollment || !sameId(enrollment.classId, student.classId) || !sameId(enrollment.sectionId, student.sectionId)) {
      reject('Student Branch, Class, Section or enrollment provenance is unavailable or inconsistent.');
    }
    const alreadyApplied = sameId(student.userId, userId);
    if (!alreadyApplied && student.userId !== undefined && student.userId !== null) {
      reject('Student account link changed since reconciliation was prepared.');
    }
    const otherStudent = await students.findOne({
      _id: {$ne: studentId},
      $or: [{userId}, {userId: userId.toHexString()}],
    }, {...options, projection: {_id: 1}});
    if (otherStudent) reject('Target account is already linked to another Student record.');
    plan.push({
      studentId: studentId.toHexString(),
      branchId: branchId.toHexString(),
      userId: userId.toHexString(),
      action: alreadyApplied ? 'already_applied' : 'link',
    });
  }
  return plan;
}

export async function applyStudentUserLinkReconciliation(
  db: Db,
  mappings: StudentUserLinkMapping[],
  approvalReference: string,
): Promise<StudentUserLinkPlanItem[]> {
  if (typeof approvalReference !== 'string' || approvalReference.trim().length < 3) {
    reject('An approved Lead Engineer change reference is required for apply mode.');
  }
  const lockId = 'student-user-link-reconciliation';
  const lockOwner = randomUUID();
  const lockLeaseUntil = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const locks = db.collection<{_id: string; owner: string; leaseUntil: Date}>('school_app_migration_locks');
  const session = db.client.startSession();
  let plan: StudentUserLinkPlanItem[] = [];
  let lockAcquired = false;
  try {
    try {
      await locks.findOneAndUpdate(
        {_id: lockId, leaseUntil: {$lt: new Date()}},
        {$set: {owner: lockOwner, leaseUntil: lockLeaseUntil}},
        {upsert: true, returnDocument: 'after'},
      );
      lockAcquired = true;
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
        reject('Another Student account-link reconciliation is active or awaiting lock recovery.');
      }
      throw error;
    }
    await session.withTransaction(async () => {
      plan = await planStudentUserLinkReconciliation(db, mappings, session);
      const students = db.collection('students');
      for (const item of plan) {
        if (item.action === 'already_applied') continue;
        const result = await students.updateOne(
          {
            _id: parseObjectId(item.studentId),
            branchId: parseObjectId(item.branchId),
            $or: [{userId: {$exists: false}}, {userId: null}],
          },
          {$set: {userId: parseObjectId(item.userId)}},
          {session},
        );
        if (result.modifiedCount !== 1) reject('Student account link changed during reconciliation.');
      }
      const duplicateGroups = await students.aggregate([
        {$group: {_id: '$userId', count: {$sum: 1}}},
        {$match: {count: {$gt: 1}}},
        {$count: 'duplicateGroups'},
      ], {session}).toArray();
      if (duplicateGroups[0]?.duplicateGroups) reject('Student account links still conflict with the required unique index.');
      const unresolved = await students.countDocuments(
        {$or: [{userId: {$exists: false}}, {userId: null}]},
        {session},
      );
      if (unresolved > 0) reject('Student account-link reconciliation is incomplete.');
    }, {readConcern: {level: 'snapshot'}, writeConcern: {w: 'majority'}});
    return plan;
  } finally {
    await session.endSession();
    if (lockAcquired) {
      try {
        await locks.deleteOne({_id: lockId, owner: lockOwner});
      } catch {
        reject('Reconciliation lock cleanup failed; inspect the migration lock before another apply.');
      }
    }
  }
}
