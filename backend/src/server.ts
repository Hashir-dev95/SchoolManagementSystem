import 'dotenv/config';
import { ensureParentLeaveMedicalIndexes } from './models/parentLeaveMedicalEvidence';
import {once} from 'node:events';
import {ensureStaffSelfServiceIndexes} from './models/staffSelfService';
import {ensureCounselorAppointmentAssignmentIndexes} from './models/counselorAppointmentAssignment';
import {ensureLiveLessonIndexes} from './models/liveLessonSession';
import {liveLessonService} from './services/live-lesson.service';
import {configuredAppointmentReminderOffsets, startAppointmentReminderWorker} from './services/appointment-reminders.service';
import {ensureAttendanceAmendmentIndexes} from './models/attendanceAmendment';
import {Syllabus} from './models/syllabus';
import {LessonPlan} from './models/lessonPlan';
import {LessonDelivery} from './models/lessonDelivery';
import {ensureAcademicWorkIndexes} from './services/academic-work.service';
import {ensureAcademicEvidenceIndexes} from './services/academic-evidence.service';
import {ensureCatchUpIndexes} from './services/catch-up.service';
import {ensureLessonResourceIndexes} from './services/lesson-learning-resource.service';
import {ensureAcademicResultIndexes} from './services/academic-result.service';
import {ensureTeacherNotificationIndexes} from './services/teacher-notification.service';
import mongoose from 'mongoose';
import {ensureAcademicSetupIndexes} from './services/academic-setup.service';

import app from './app';
import {ensureFinanceIndexes} from './models/finance';
import connectDatabase from './config/database';
import Subject from './models/subject';
import TeacherAssignment from './models/teacherAssignment';
import {ensureTimetableIndexes} from './models/timetable';
import {ensureAttendanceIndexes} from './models/periodAttendance';
import {ensureTeacherNoticeIndexes} from './models/teacherNotice';
import {AssignedWork} from './models/assignedWork';
import Student from './models/student';
import SchoolNotice from './models/schoolNotice';
import {ensureTeacherAccountIndex} from './services/teacher-provisioning.service';
import {ensureAssignmentAdminIndexes} from './services/teacher-assignment-admin.service';
import {ensureChatIndexes} from './models/chat';
import {ensureParentLeaveApplicationIndexes} from './models/parentLeaveApplication';
import {ensureGateEventIndexes} from './models/gateEvent';
import {ensureGateFoundationIndexes} from './models/gateFoundation';
import {ensurePickupAuthorizationIndexes} from './models/pickupAuthorization';
import {ensureEarlyExitIndexes} from './models/earlyExitRequest';
import {ensureEarlyExitPolicyIndexes} from './models/earlyExitPolicyRevision';
import {ensureCustodyVerifierIndexes} from './models/custodyVerifierGrant';
import {ensureCustodyEvidenceAccessAuditIndexes} from './models/custodyEvidenceAccessAudit';
import {ensureProtectedEvidenceIndexes} from './models/protectedEvidence';
import {ensureStudentCustodyRecordIndexes} from './models/studentCustodyRecord';
import {ensureStudentCustodyVerificationIndexes} from './models/studentCustodyVerification';
import {ensureCollectorVerificationRecordIndexes} from './models/collectorVerificationRecord';
import {ensureCollectorIdentityVerificationIndexes} from './models/collectorIdentityVerification';
import {ensureCustodySafetyNotificationIndexes} from './services/custody-safety-notification.service';
import {describeIndexStartupFailure, type IndexStartupFailureDiagnostic} from './services/index-startup-diagnostics';
import {ensureHelpdeskIndexes} from './models/helpdeskTicket';
import {ensureStudyToolIndexes} from './services/study-tools.service';
import {ensureLibraryServiceIndexes} from './models/libraryService';
import {ensureHfin1PayrollIndexes} from './services/hfin1-payroll.service';

class StartupError extends Error {}
const configuredPort = process.env.PORT || '5000';
const port = Number(configuredPort);
let startupStep = 'validating configuration';
let indexStartupFailure: IndexStartupFailureDiagnostic | undefined;

async function initializeRequiredIndexes(operation: string, initialize: () => Promise<unknown>): Promise<void> {
  startupStep = `initializing required database indexes (${operation})`;
  try {
    await initialize();
  } catch (error) {
    if (!indexStartupFailure) indexStartupFailure = describeIndexStartupFailure(operation, error);
    throw error;
  }
}

const startServer = async (): Promise<void> => {
  if (!/^\d+$/.test(configuredPort) || port < 1 || port > 65535) {
    throw new StartupError('PORT must be an integer between 1 and 65535.');
  }
  if (!process.env.MONGODB_URI) {
    throw new StartupError('Set MONGODB_URI in backend/.env or the process environment.');
  }
  if (!process.env.JWT_SECRET) {
    throw new StartupError('Set JWT_SECRET in backend/.env or the process environment.');
  }
  try { configuredAppointmentReminderOffsets(); }
  catch { throw new StartupError('APPOINTMENT_REMINDER_OFFSETS_MINUTES must contain up to five whole-minute offsets from 1 to 10080.'); }

  startupStep = 'connecting to MongoDB';
  await connectDatabase();

  startupStep = 'checking MongoDB topology';
  const topology = await mongoose.connection.db!.admin().command({hello: 1});
  if (!topology.setName && topology.msg !== 'isdbgrid') {
    throw new StartupError('HIRA transactions require a MongoDB replica set or sharded cluster.');
  }

  await initializeRequiredIndexes('finance.ensureIndexes', ensureFinanceIndexes);
  await initializeRequiredIndexes('hfin1Payroll.ensureIndexes', ensureHfin1PayrollIndexes);
  await initializeRequiredIndexes('academicSetup.ensureIndexes', ensureAcademicSetupIndexes);
  await initializeRequiredIndexes('staffSelfService.ensureIndexes', ensureStaffSelfServiceIndexes);
  await initializeRequiredIndexes('counselorAppointmentAssignments.ensureIndexes', ensureCounselorAppointmentAssignmentIndexes);
  await initializeRequiredIndexes('parentLeave.ensureIndexes', ensureParentLeaveApplicationIndexes);
  await initializeRequiredIndexes('parentLeaveMedical.ensureIndexes', ensureParentLeaveMedicalIndexes);
  await initializeRequiredIndexes('gateFoundation.ensureIndexes', ensureGateFoundationIndexes);
  await initializeRequiredIndexes('gateEvent.ensureIndexes', ensureGateEventIndexes);
  await initializeRequiredIndexes('pickupAuthorization.ensureIndexes', ensurePickupAuthorizationIndexes);
  await initializeRequiredIndexes('earlyExit.ensureIndexes', ensureEarlyExitIndexes);
  await initializeRequiredIndexes('earlyExitPolicy.ensureIndexes', ensureEarlyExitPolicyIndexes);
  await initializeRequiredIndexes('custodyVerifier.ensureIndexes', ensureCustodyVerifierIndexes);
  await initializeRequiredIndexes('custodyEvidenceAccessAudit.ensureIndexes', ensureCustodyEvidenceAccessAuditIndexes);
  await initializeRequiredIndexes('protectedEvidence.ensureIndexes', ensureProtectedEvidenceIndexes);
  await initializeRequiredIndexes('studentCustodyRecord.ensureIndexes', ensureStudentCustodyRecordIndexes);
  await initializeRequiredIndexes('studentCustodyVerification.ensureIndexes', ensureStudentCustodyVerificationIndexes);
  await initializeRequiredIndexes('collectorVerificationRecord.ensureIndexes', ensureCollectorVerificationRecordIndexes);
  await initializeRequiredIndexes('collectorIdentityVerification.ensureIndexes', ensureCollectorIdentityVerificationIndexes);
  await initializeRequiredIndexes('custodySafetyNotifications.ensureIndexes', ensureCustodySafetyNotificationIndexes);
  await initializeRequiredIndexes('helpdeskTickets.ensureIndexes', ensureHelpdeskIndexes);
  await initializeRequiredIndexes('studyTools.ensureIndexes', ensureStudyToolIndexes);
  await initializeRequiredIndexes('libraryServices.ensureIndexes', ensureLibraryServiceIndexes);
  await initializeRequiredIndexes('liveLesson.ensureIndexes', ensureLiveLessonIndexes);
  await initializeRequiredIndexes('teacherAccount.ensureIndex', ensureTeacherAccountIndex);
  await initializeRequiredIndexes('attendanceAmendment.ensureIndexes', ensureAttendanceAmendmentIndexes);
  await initializeRequiredIndexes('assignmentAdmin.ensureIndexes', ensureAssignmentAdminIndexes);
  await Promise.all([
    initializeRequiredIndexes('Syllabus.createIndexes', () => Syllabus.createIndexes()),
    initializeRequiredIndexes('LessonPlan.createIndexes', () => LessonPlan.createIndexes()),
    initializeRequiredIndexes('LessonDelivery.createIndexes', () => LessonDelivery.createIndexes()),
  ]);
  await initializeRequiredIndexes('academicWork.ensureIndexes', ensureAcademicWorkIndexes);
  await initializeRequiredIndexes('academicEvidence.ensureIndexes', ensureAcademicEvidenceIndexes);
  await initializeRequiredIndexes('catchUp.ensureIndexes', ensureCatchUpIndexes);
  await initializeRequiredIndexes('lessonResources.ensureIndexes', ensureLessonResourceIndexes);
  await initializeRequiredIndexes('academicResult.ensureIndexes', ensureAcademicResultIndexes);
  await initializeRequiredIndexes('teacherNotification.ensureIndexes', ensureTeacherNotificationIndexes);
  await initializeRequiredIndexes('chat.ensureIndexes', ensureChatIndexes);
  // These new domain invariants must exist before accepting traffic, including
  // deployments with autoIndex disabled. Only the documented legacy issue index is replaced.
  await Promise.all([
    initializeRequiredIndexes('Subject.createIndexes', () => Subject.createIndexes()),
    initializeRequiredIndexes('TeacherAssignment.createIndexes', () => TeacherAssignment.createIndexes()),
    initializeRequiredIndexes('Timetable.ensureIndexes', ensureTimetableIndexes),
    initializeRequiredIndexes('Attendance.ensureIndexes', ensureAttendanceIndexes),
    initializeRequiredIndexes('TeacherNotice.ensureIndexes', ensureTeacherNoticeIndexes),
    initializeRequiredIndexes('AssignedWork.createIndexes', () => AssignedWork.createIndexes()),
    initializeRequiredIndexes('Student.createIndexes', () => Student.createIndexes()),
    initializeRequiredIndexes('SchoolNotice.createIndexes', () => SchoolNotice.createIndexes()),
  ]);

  console.log('Required database indexes initialized');

  startupStep = 'binding the HTTP listener';
  const server = app.listen(port, process.env.MOBILE_DEV_LOOPBACK_ONLY === '1' ? '127.0.0.1' : '0.0.0.0');
  await once(server, 'listening');
  console.log(`Backend server listening on port ${port}`);

  let classroomMaintenance = false;
  const classroomTimer = setInterval(() => {
    if (classroomMaintenance) return;
    classroomMaintenance = true;
    liveLessonService.maintainClassrooms().catch(() => {
      console.warn(JSON.stringify({operation: 'live.classroom.maintenance', category: 'unavailable'}));
    }).finally(() => { classroomMaintenance = false; });
  }, 10000);
  classroomTimer.unref();
  startAppointmentReminderWorker();
};

startServer().catch(async (error: unknown) => {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  let detail = typeof code === 'number' ? `MongoDB error code ${code}.` : '';
  if (error instanceof StartupError) detail = error.message;
  else if (code === 'EADDRINUSE') detail = `Port ${port} is already in use (EADDRINUSE).`;
  else if (code === 'EACCES' && startupStep === 'binding the HTTP listener') detail = `Permission denied for port ${port} (EACCES).`;
  else if (startupStep === 'connecting to MongoDB' && !detail) {
    detail = 'Check MONGODB_URI, database access, and network connectivity.';
  }
  // Driver error messages can include connection strings and index key values.
  if (indexStartupFailure) {
    console.error(`[startup] Required index initialization failed: ${JSON.stringify(indexStartupFailure)}.`);
  } else {
    console.error(`[startup] Failed while ${startupStep}.${detail ? ` ${detail}` : ''}`);
  }
  process.exitCode = 1;
  await mongoose.disconnect().catch(() => console.error('[startup] MongoDB cleanup failed.'));
});
