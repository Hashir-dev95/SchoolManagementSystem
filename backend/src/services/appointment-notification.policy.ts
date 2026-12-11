import { StaffAppointment } from '../models/staffSelfService';
import { getTeacherScope } from './teacher-scope.service';
import { verifiedChild } from './parent-scope.service';
import User from '../models/user';
import { ROLE_PERMISSIONS } from '../constants/rolePermissions';
import { PERMISSIONS } from '../constants/permissions';
import { CounselorAppointmentAssignment } from '../models/counselorAppointmentAssignment';
import { StudentEnrollment } from '../models/studentEnrollment';

type AppointmentNotification = {
  sourceType?: string;
  sourceId?: unknown;
  sourceRevision?: number;
  eventType?: string;
  recipientUserId?: unknown;
  recipientRole?: string;
  branchId?: unknown;
  deepLinkType?: string;
  deepLinkTargetId?: unknown;
  deepLinkScopeId?: unknown;
  deepLinkEnrollmentId?: unknown;
};

/** Reauthorizes appointment notices against the live Parent relationship or Teacher assignment. */
export async function authorizeAppointmentNotification(row: AppointmentNotification): Promise<boolean> {
  if (row.sourceType !== 'staff_appointment') return true;
  if (
    row.deepLinkType !== 'staff_appointment' ||
    String(row.sourceId) !== String(row.deepLinkTargetId) ||
    !Number.isSafeInteger(row.sourceRevision) ||
    Number(row.sourceRevision) < 1 ||
    (!['appointment_booked', 'appointment_cancelled', 'appointment_rescheduled', 'appointment_no_show'].includes(String(row.eventType)) &&
      !/^appointment_reminder_(?:[1-9]\d{0,4})m$/.test(String(row.eventType)))
  ) return false;
  const appointment = await StaffAppointment.findOne()
    .where('_id').equals(String(row.sourceId))
    .where('branchId').equals(String(row.branchId))
    .where('studentId').equals(String(row.deepLinkScopeId))
    .where('enrollmentId').equals(String(row.deepLinkEnrollmentId))
    .where('revision').gte(Number(row.sourceRevision))
    .where('status').in(['confirmed', 'cancelled', 'completed', 'no_show', 'no_show_corrected'])
    .read('primary').lean();
  if (!appointment || !appointment.parentUserId) return false;
  const recipient = String(row.recipientUserId);
  if (row.recipientRole === 'parent') {
    if (String(appointment.parentUserId) !== recipient) return false;
    try {
      const current = await verifiedChild({ userId: recipient, role: 'parent' }, String(appointment.studentId));
      return String(current.parent.branchId) === String(appointment.branchId) &&
        String(current.scope.enrollment._id) === String(appointment.enrollmentId);
    } catch {
      return false;
    }
  }
  if (row.recipientRole === 'teacher') {
    if (appointment.staffRole !== 'teacher') return false;
    if (String(appointment.teacherId) !== recipient) return false;
    try {
      const scope = await getTeacherScope({ userId: recipient, role: 'teacher' });
      return scope.branchId === String(appointment.branchId) && scope.tuples.some(tuple =>
        tuple.classId === String(appointment.classId) &&
        tuple.sectionId === String(appointment.sectionId) &&
        (!appointment.subjectId || tuple.subjectId === String(appointment.subjectId)),
      );
    } catch {
      return false;
    }
  }
  if (row.recipientRole === 'principal') {
    if (appointment.staffRole !== 'principal' || String(appointment.teacherId) !== recipient || !ROLE_PERMISSIONS.principal.includes(PERMISSIONS.PRINCIPAL_APPOINTMENTS_VIEW)) return false;
    const actor = await User.findOne().where('_id').equals(recipient).where('branchId').equals(String(appointment.branchId)).where('role').equals('principal').where('isActive').equals(true).read('primary').select('_id').lean();
    return !!actor;
  }
  if (row.recipientRole === 'counselor') {
    if (appointment.staffRole !== 'counselor' || String(appointment.teacherId) !== recipient) return false;
    if (!ROLE_PERMISSIONS.counselor.includes(PERMISSIONS.COUNSELOR_APPOINTMENTS_VIEW)) return false;
    const [actor, assignment, enrollment] = await Promise.all([
      User.findOne().where('_id').equals(recipient).where('branchId').equals(String(appointment.branchId)).where('role').equals('counselor').where('isActive').equals(true).read('primary').select('_id').lean(),
      CounselorAppointmentAssignment.findOne().where('branchId').equals(String(appointment.branchId)).where('counselorId').equals(recipient).where('studentId').equals(String(appointment.studentId)).where('enrollmentId').equals(String(appointment.enrollmentId)).where('status').equals('active').read('primary').select('_id').lean(),
      StudentEnrollment.findOne().where('_id').equals(String(appointment.enrollmentId)).where('studentId').equals(String(appointment.studentId)).where('branchId').equals(String(appointment.branchId)).where('status').equals('active').where('effectiveFrom').lte(Date.now()).where('effectiveTo').equals(null).read('primary').select('_id').lean(),
    ]);
    return !!actor && !!assignment && !!enrollment;
  }
  return false;
}
