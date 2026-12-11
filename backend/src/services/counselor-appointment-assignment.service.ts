import mongoose, { Types, type ClientSession } from 'mongoose';
import User from '../models/user';
import Student from '../models/student';
import { StudentEnrollment } from '../models/studentEnrollment';
import SchoolClass from '../models/schoolClass';
import Section from '../models/section';
import { CounselorAppointmentAssignment } from '../models/counselorAppointmentAssignment';
import { PERMISSIONS } from '../constants/permissions';
import { withPrincipalWriteAuthority } from './principal-write-access.service';
import { currentAcademicActor, requireActiveAcademicBranch } from './teacher-scope.service';
import { ROLE_PERMISSIONS } from '../constants/rolePermissions';
import type { JwtPayload } from './jwt.service';
import { objectBody, objectIdField, RequestContractError } from '../utils/request-validation';

const hidden = () => new RequestContractError(404, 'Counselor appointment scope is unavailable');
const invalid = (message: string) => new RequestContractError(409, message);
const principal = async (identity: JwtPayload | undefined) => {
  const actor = await currentAcademicActor(identity);
  if (actor.role !== 'principal') throw new RequestContractError(403, 'Principal scope is required');
  if (!ROLE_PERMISSIONS.principal.includes(PERMISSIONS.PRINCIPAL_COUNSELOR_APPOINTMENT_ASSIGNMENTS_MANAGE)) throw new RequestContractError(403, 'Counselor assignment authority is unavailable');
  const branchId = await requireActiveAcademicBranch(actor.branchId?.toString());
  return { actorId: String(actor._id), branchId };
};
async function activeEnrollment(session: ClientSession | undefined, branchId: string, studentId: string, enrollmentId: string) {
  const enrollment = await StudentEnrollment.findOne().where('_id').equals(enrollmentId).where('studentId').equals(studentId).where('branchId').equals(branchId).where('status').equals('active').where('effectiveFrom').lte(Date.now()).where('effectiveTo').equals(null).session(session ?? null).read('primary');
  if (!enrollment || enrollment.effectiveTo) throw hidden();
  const student = await Student.findOne().where('_id').equals(studentId).where('branchId').equals(branchId).session(session ?? null).read('primary').select('_id userId');
  if (!student) throw hidden();
  const studentAccount = await User.findOne().where('_id').equals(String(student.userId)).where('role').equals('student').where('isActive').equals(true).session(session ?? null).read('primary').select('fullName');
  if (!studentAccount) throw hidden();
  const schoolClass = await SchoolClass.findOne().where('_id').equals(String(enrollment.classId)).where('branchId').equals(branchId).where('isActive').equals(true).session(session ?? null).read('primary').select('_id name');
  const section = await Section.findOne().where('_id').equals(String(enrollment.sectionId)).where('classId').equals(String(enrollment.classId)).where('branchId').equals(branchId).where('isActive').equals(true).session(session ?? null).read('primary').select('_id name');
  if (!schoolClass || !section) throw hidden();
  return { enrollment, student: { id: String(student.id), fullName: studentAccount.fullName }, schoolClass, section };
}
async function fence(session: ClientSession, collection: string, id: unknown) {
  const result = await mongoose.connection.collection(collection).updateOne({ _id: new Types.ObjectId(objectIdField(String(id), 'scope reference')) }, { $inc: { __v: 1 } }, { session });
  if (!result.matchedCount) throw hidden();
}

export async function listCounselorAssignmentOptions(identity: JwtPayload | undefined) {
  const scope = await principal(identity);
  const [counselors, enrollments] = await Promise.all([
    User.find().where('branchId').equals(scope.branchId).where('role').equals('counselor').where('isActive').equals(true).select('_id fullName').sort({ fullName: 1, _id: 1 }).limit(501).read('primary').lean(),
    StudentEnrollment.find().where('branchId').equals(scope.branchId).where('status').equals('active').where('effectiveFrom').lte(Date.now()).where('effectiveTo').equals(null).sort({ studentId: 1 }).limit(501).read('primary').lean(),
  ]);
  if (counselors.length >= 500 || enrollments.length >= 500) throw invalid('Assignment options exceed the safe display limit');
  const students = await Student.find().where('_id').in(enrollments.map(item => item.studentId)).where('branchId').equals(scope.branchId).select('_id userId').read('primary').lean();
  const accounts = await User.find().where('_id').in(students.map(item => item.userId)).where('role').equals('student').where('isActive').equals(true).select('_id fullName').read('primary').lean();
  const classes = await SchoolClass.find().where('_id').in(enrollments.map(item => item.classId)).where('branchId').equals(scope.branchId).where('isActive').equals(true).select('_id name').read('primary').lean();
  const sections = await Section.find().where('_id').in(enrollments.map(item => item.sectionId)).where('branchId').equals(scope.branchId).where('isActive').equals(true).select('_id classId name').read('primary').lean();
  const userById = new Map(accounts.map(item => [String(item._id), item]));
  const studentMap = new Map(students.flatMap(item => { const account = userById.get(String(item.userId)); return account ? [[String(item._id), { _id: item._id, fullName: account.fullName }] as const] : []; }));
  const classMap = new Map(classes.map(item => [String(item._id), item]));
  const sectionMap = new Map(sections.map(item => [String(item._id), item]));
  return {
    counselors: counselors.map(item => ({ counselorId: String(item._id), fullName: item.fullName })),
    students: enrollments.flatMap(item => {
      if (item.effectiveTo) return [];
      const student = studentMap.get(String(item.studentId));
      const schoolClass = classMap.get(String(item.classId));
      const section = sectionMap.get(String(item.sectionId));
      if (!student || !schoolClass || !section || String(section.classId) !== String(schoolClass._id)) return [];
      return [{ studentId: String(student._id), studentName: student.fullName, enrollmentId: String(item._id), className: schoolClass.name, sectionName: section.name }];
    }),
  };
}

export async function listCounselorAssignments(identity: JwtPayload | undefined) {
  const scope = await principal(identity);
  const rows = await CounselorAppointmentAssignment.find().where('branchId').equals(scope.branchId).sort({ createdAt: -1, _id: -1 }).limit(500).read('primary').lean();
  return { items: rows.map(row => ({ assignmentId: String(row._id), counselorId: String(row.counselorId), studentId: String(row.studentId), enrollmentId: String(row.enrollmentId), status: row.status, revision: row.revision, history: row.history.map(item => ({ action: item.action, createdAt: item.createdAt })) })) };
}

export async function assignCounselorToEnrollment(identity: JwtPayload | undefined, token: string, raw: unknown) {
  const input = objectBody(raw, ['counselorId', 'studentId', 'enrollmentId']);
  const counselorId = objectIdField(input.counselorId, 'Counselor ID');
  const studentId = objectIdField(input.studentId, 'Student ID');
  const enrollmentId = objectIdField(input.enrollmentId, 'enrollment ID');
  const scope = await principal(identity);
  return withPrincipalWriteAuthority({ ...scope, token }, PERMISSIONS.PRINCIPAL_COUNSELOR_APPOINTMENT_ASSIGNMENTS_MANAGE, async session => {
    const counselor = await User.findOne().where('_id').equals(counselorId).where('branchId').equals(scope.branchId).where('role').equals('counselor').where('isActive').equals(true).session(session).read('primary').select('_id');
    await activeEnrollment(session, scope.branchId, studentId, enrollmentId);
    if (!counselor) throw hidden();
    await fence(session, User.collection.name, counselor._id);
    await fence(session, Student.collection.name, studentId);
    await fence(session, StudentEnrollment.collection.name, enrollmentId);
    const current = await CounselorAppointmentAssignment.findOne().where('branchId').equals(scope.branchId).where('counselorId').equals(counselorId).where('studentId').equals(studentId).where('enrollmentId').equals(enrollmentId).session(session);
    const now = new Date();
    if (!current) {
      const created = await new CounselorAppointmentAssignment({ branchId: scope.branchId, counselorId, studentId, enrollmentId, status: 'active', revision: 1, history: [{ action: 'assigned', actorUserId: scope.actorId, revision: 1, createdAt: now }] }).save({ session });
      return { assignmentId: String(created.id), status: created.status, revision: created.revision };
    }
    if (current.status === 'active') return { assignmentId: String(current._id), status: current.status, revision: current.revision };
    current.status = 'active'; current.revision += 1;
    current.history.push({ action: 'assigned', actorUserId: new Types.ObjectId(scope.actorId), revision: current.revision, createdAt: now });
    await current.save({ session });
    return { assignmentId: String(current._id), status: current.status, revision: current.revision };
  }, async session => {
    if (identity?.role !== 'principal') throw new RequestContractError(401, 'Authentication changed');
    await activeEnrollment(session, scope.branchId, studentId, enrollmentId);
  });
}

export async function revokeCounselorAssignment(identity: JwtPayload | undefined, token: string, idValue: unknown, raw: unknown) {
  const input = objectBody(raw, ['revision']);
  if (!Number.isSafeInteger(input.revision) || Number(input.revision) < 1) throw new RequestContractError(400, 'Invalid revision');
  const id = objectIdField(idValue, 'assignment ID');
  const scope = await principal(identity);
  return withPrincipalWriteAuthority({ ...scope, token }, PERMISSIONS.PRINCIPAL_COUNSELOR_APPOINTMENT_ASSIGNMENTS_MANAGE, async session => {
    const row = await CounselorAppointmentAssignment.findOne().where('_id').equals(id).where('branchId').equals(scope.branchId).session(session);
    if (!row) throw hidden();
    if (row.revision !== input.revision) throw invalid('Assignment changed. Reload before revoking');
    if (row.status === 'revoked') return { assignmentId: String(row._id), status: row.status, revision: row.revision };
    const appointment = await mongoose.connection.collection('staffappointments').findOne({ branchId: new Types.ObjectId(scope.branchId), teacherId: row.counselorId, staffRole: 'counselor', studentId: row.studentId, enrollmentId: row.enrollmentId, status: 'confirmed', date: { $gte: new Date().toISOString().slice(0, 10) } }, { session });
    if (appointment) throw invalid('A confirmed appointment is scheduled for this assignment');
    row.status = 'revoked'; row.revision += 1;
    row.history.push({ action: 'revoked', actorUserId: new Types.ObjectId(scope.actorId), revision: row.revision, createdAt: new Date() });
    await row.save({ session });
    return { assignmentId: String(row._id), status: row.status, revision: row.revision };
  });
}
