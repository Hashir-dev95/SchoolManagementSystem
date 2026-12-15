import leaveMedicalRoutes, {leaveMedicalParseError} from './routes/parent-leave-medical.routes';
import staffSelfServiceRoutes from './routes/staff-self-service.routes';
import {pickupParseError} from './routes/pickup-authorization.routes';
import {earlyExitParseError} from './routes/early-exit.routes';
import gateEventRoutes from './routes/gate-event.routes';
import {gateAdministrationRouter, gateFoundationRouter, gateFoundationParseError} from './routes/gate-foundation.routes';
import studentSelfRoutes from './routes/student-self.routes';
import parentSelfRoutes from './routes/parent-self.routes';
import parentAppointmentRoutes from './routes/parent-appointment.routes';
import counselorAppointmentRoutes from './routes/counselor-appointment.routes';
import financeRoutes, {createProviderCallbackRouter} from './routes/finance.routes';
import notificationRoutes from './routes/notification.routes';
import chatRoutes from './routes/chat.routes';
import attendanceAmendmentRoutes from './routes/attendance-amendment.routes';
import {academicAdminRouter, teacherAcademicRouter, principalAcademicRouter} from './routes/academic.routes';
import {liveLessonRouter} from './routes/live-lesson.routes';
import express, {ErrorRequestHandler} from 'express';
import cors from 'cors';
import branchRoutes from './routes/branch.routes';
import authRoutes from './routes/auth.routes';
import adminRoutes from './routes/admin.routes';
import verifierGrantRoutes from './routes/verifier-grant.routes';
import custodyPolicyRoutes from './routes/custody-policy.routes';
import earlyExitPolicyRoutes from './routes/early-exit-policy.routes';
import principalRoutes from './routes/principal.routes';
import principalAttendanceRoutes from './routes/principal-attendance.routes';
import bootstrapRoutes from './routes/bootstrap.routes';
import approvalRequestRoutes from './routes/approval-request.routes';
import hfin1PayrollRoutes from './routes/hfin1-payroll.routes';

import healthRoutes from './routes/health.routes';
import * as backupRoutesModule from './routes/backup.routes';
import usageRoutes from './routes/usage.routes';
import privilegedRequestRoutes from './routes/privileged-request.routes';
import automationRoutes from './routes/automation.routes';
import sessionRoutes from './routes/session.routes';
import teacherRoutes from './routes/teacher.routes';
import teacherAssignedSupportTaskRoutes from './routes/teacher-assigned-support-task.routes';
import teacherHomeRoutes from './routes/teacher-home.routes';
import {teacherCommunicationRouter, assignedWorkManagementRouter} from './routes/teacher-communication.routes';
import teacherAttendanceRoutes from './routes/teacher-attendance.routes';
import {teacherTimetableRouter, timetableAdminRouter} from './routes/timetable.routes';
import teacherAssignmentRoutes from './routes/teacher-assignment.routes';
import {studentAcademicWorkRouter, teacherAcademicWorkRouter} from './routes/academic-work.routes';
import {studentEvidenceRouter, teacherReviewRouter} from './routes/academic-evidence.routes';
import {studentCatchUpRouter, teacherCatchUpRouter} from './routes/catch-up.routes';
import {studentLessonResourceRouter,teacherLessonResourceRouter} from './routes/lesson-learning-resource.routes';
import {studentStudyToolsRouter,teacherStudyMaterialsRouter,principalStudyMaterialReviewsRouter} from './routes/study-tools.routes';
import helpdeskRoutes from './routes/helpdesk.routes';
import {principalResultRouter, studentResultRouter, teacherResultRouter} from './routes/academic-result.routes';
import {principalStudentServicesRouter, studentServicesRouter} from './routes/student-services.routes';
import teacherNotificationRoutes from './routes/teacher-notification.routes';
import accountDeviceSessionRoutes from './routes/account-device-session.routes';
import {enrollmentRouter} from './routes/student-enrollment.routes';
import {academicSetupRouter} from './routes/academic-setup.routes';
import {
  custodyRecordApiError, parentCustodyRecordsRouter, parentCollectorRecordsRouter,
  principalCustodyRecordsRouter, principalCollectorRecordsRouter,
} from './routes/custody-record.routes';

const backupRoutes = (backupRoutesModule as any).default ?? backupRoutesModule;

const app = express();

app.use(cors());
app.use('/api/finance-provider', createProviderCallbackRouter());
// Evidence bytes use a bounded route-scoped raw parser before JSON parsing.
const protectedEvidenceParser = express.raw({ type: ['application/pdf', 'image/png', 'image/jpeg'], limit: '10mb' });
app.use('/api/parent/me/children/:studentId/custody-records/:recordId/evidence', protectedEvidenceParser);
app.use('/api/parent/me/pickup-authorizations/:authorizationId/collector-verification-records/:recordId/evidence', protectedEvidenceParser);
app.use('/api/parent/me/children/:studentId/leave-applications/:applicationId/medical', protectedEvidenceParser);
app.use(express.json());
app.use('/api/parent/me/children/:studentId/leave-applications/:applicationId/medical', leaveMedicalParseError);

app.get('/', (_req, res) => {
  res.json({
    success: true,
    message: 'School Management System API is running',
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/account', accountDeviceSessionRoutes);
app.use('/api/gate-admin', gateAdministrationRouter);
app.use('/api', gateEventRoutes);
app.use('/api/gate', gateFoundationRouter);
app.use('/api/gate-admin', gateFoundationParseError);
app.use('/api/gate', gateFoundationParseError);
app.use('/api/student/me', studentSelfRoutes);
app.use('/api/helpdesk', helpdeskRoutes);
app.use('/api/student/services', studentServicesRouter);
app.use('/api/principal/student-services', principalStudentServicesRouter);
// Specific Parent custody routes must precede parentSelfRoutes' terminal deny.
app.use('/api/parent/me/children/:studentId/custody-records', parentCustodyRecordsRouter);
app.use('/api/parent/me/pickup-authorizations/:authorizationId/collector-verification-records', parentCollectorRecordsRouter);
app.use('/api/parent/me/children/:studentId/appointments', parentAppointmentRoutes);
app.use('/api/counselor/appointments', counselorAppointmentRoutes);
app.use('/api', leaveMedicalRoutes);
app.use('/api/parent/me', parentSelfRoutes);
app.use('/api/principal/custody-records', principalCustodyRecordsRouter);
app.use('/api/principal/collector-verification-records', principalCollectorRecordsRouter);
app.use('/api/parent/me/children/:studentId/custody-records', custodyRecordApiError);
app.use('/api/parent/me/pickup-authorizations/:authorizationId/collector-verification-records', custodyRecordApiError);
app.use('/api/principal/custody-records', custodyRecordApiError);
app.use('/api/principal/collector-verification-records', custodyRecordApiError);
app.use('/api/parent/me/children/:studentId/pickup-authorizations', pickupParseError);
app.use('/api/parent/me/children/:studentId/early-exit-requests', earlyExitParseError);
app.use('/api/finance/me', financeRoutes);
app.use('/api/hfin1', hfin1PayrollRoutes);
const hfin1ParseError: ErrorRequestHandler = (error, _req, res, next) => {
  if (error?.type === 'entity.parse.failed' || error?.type === 'entity.too.large') {
    res.status(400).json({success: false, message: 'Invalid payroll request body'});
    return;
  }
  next(error);
};
app.use('/api/hfin1', hfin1ParseError);
app.use('/api/notifications', notificationRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/branches', branchRoutes);
app.use('/api/admin/verifier-grants', verifierGrantRoutes);
app.use('/api/admin/custody-policies', custodyPolicyRoutes);
app.use('/api/admin/early-exit-policies', earlyExitPolicyRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/principal', principalRoutes);
app.use('/api/principal/attendance', principalAttendanceRoutes);
app.use('/api/bootstrap', bootstrapRoutes);
// Sanitize bootstrap JSON parser errors: Express's default development error
// response can include the submitted credential body and a stack trace.
const bootstrapParseError: ErrorRequestHandler = (error, _req, res, next) => {
  if (error?.type === 'entity.parse.failed') {
    res.status(400).json({success: false, message: 'Invalid bootstrap request'});
    return;
  }
  next(error);
};
app.use('/api/bootstrap', bootstrapParseError);
app.use('/api/usage', usageRoutes);
app.use('/api/backup', backupRoutes);
app.use('/api/privileged-requests', privilegedRequestRoutes);
app.use('/api/automation', automationRoutes);
app.use('/api/sessions', sessionRoutes);
app.use('/api/students', enrollmentRouter);
app.use('/api/academic-setup', academicSetupRouter);
app.use('/api/health', healthRoutes);
app.use('/api/approval-requests', approvalRequestRoutes);
app.use('/api', attendanceAmendmentRoutes);
app.use('/api/teacher/self-service', staffSelfServiceRoutes);
app.use('/api/teacher/home', teacherHomeRoutes);
app.use('/api/syllabuses', academicAdminRouter);
app.use('/api/teacher/academic', teacherAcademicRouter);
app.use('/api/teacher/academic-work', teacherAcademicWorkRouter);
app.use('/api/student/academic-work', studentAcademicWorkRouter);
app.use('/api/student/evidence', studentEvidenceRouter);
app.use('/api/teacher/reviews', teacherReviewRouter);
app.use('/api/teacher/catch-ups', teacherCatchUpRouter);
app.use('/api/student/catch-ups', studentCatchUpRouter);
app.use('/api/teacher/lesson-resources',teacherLessonResourceRouter);
app.use('/api/student/lesson-resources',studentLessonResourceRouter);
app.use('/api/student/study-tools',studentStudyToolsRouter);
app.use('/api/teacher/study-materials',teacherStudyMaterialsRouter);
app.use('/api/principal/study-material-reviews',principalStudyMaterialReviewsRouter);
app.use('/api/teacher/results', teacherResultRouter);
app.use('/api/teacher', teacherNotificationRoutes);
app.use('/api/principal/results', principalResultRouter);
app.use('/api/student/results', studentResultRouter);
app.use('/api/principal/academic-review', principalAcademicRouter);
app.use('/api/teacher/timetable', teacherTimetableRouter);
app.use('/api/live-lessons', liveLessonRouter);
app.use('/api/teacher/attendance', teacherAttendanceRoutes);
app.use('/api/timetables', timetableAdminRouter);
app.use('/api/teacher', teacherCommunicationRouter);
app.use('/api/assigned-work', assignedWorkManagementRouter);
app.use('/api/teacher/assigned-support-tasks', teacherAssignedSupportTaskRoutes);
app.use('/api/teacher', teacherRoutes);
app.use('/api/teacher-assignments', teacherAssignmentRoutes);

const teacherParseError: ErrorRequestHandler = (error, _req, res, next) => {
  if (error?.type === 'entity.parse.failed' || error?.type === 'entity.too.large') {
    res.status(400).json({success: false, message: 'Invalid Teacher request body'});
    return;
  }
  next(error);
};
app.use('/api/teacher', teacherParseError);
app.use('/api/syllabuses', teacherParseError);
app.use('/api/assigned-work', teacherParseError);
app.use('/api/timetables', teacherParseError);
app.use('/api/teacher-assignments', teacherParseError);
app.use('/api/academic-setup', teacherParseError);
app.use('/api/students', teacherParseError);

// Credential parser errors must not echo submitted JSON or parser details.
const teacherAccountParseError: ErrorRequestHandler = (error, _req, res, next) => {
  if (error?.type === 'entity.parse.failed' || error?.type === 'entity.too.large') {
    res.status(400).json({success: false, message: 'Invalid Teacher account request body'});
    return;
  }
  next(error);
};
app.use('/api/admin/teachers', teacherAccountParseError);
app.use('/api/admin/counselors', teacherAccountParseError);

// Scope parser failures to Principal APIs; leave bootstrap and other API error
// behavior unchanged. Never echo submitted JSON or the parser's stack/message.
const principalParseError: ErrorRequestHandler = (error, _req, res, next) => {
  if (error?.type === 'entity.parse.failed' || error?.type === 'entity.too.large') {
    res.status(400).json({
      success: false, message: 'Invalid Principal request body',
    });
    return;
  }
  next(error);
};
app.use('/api/principal', principalParseError);
app.use('/api/approval-requests', principalParseError);

export default app;
