import { Router } from 'express';
import {principalPickupRouter} from './pickup-authorization.routes';
import {principalEarlyExitRouter} from './early-exit.routes';
import principalAppointmentRoutes from './principal-appointment.routes';
import principalCounselorAppointmentAssignmentRoutes from './principal-counselor-appointment-assignment.routes';

import { authenticateToken } from '../middleware/auth.middleware';
import { requireBranchScope } from '../middleware/branch.middleware';
import { requirePermission } from '../middleware/permission.middleware';
import { requireRole } from '../middleware/rbac.middleware';
import { PERMISSIONS } from '../constants/permissions';
import { getPrincipalDashboardController } from '../controllers/principal-dashboard.controller';
import { readParentLeaveReviews } from '../controllers/parent-leave-review.controller';
import { getSafetyAlertsController, getSafetyAlertDetailController, getSafetyOfficersController } from '../controllers/safety-alert.controller';
import { processSafetyAlertActionController } from '../controllers/safety-alert.controller';
import {
  getSchoolNoticesController,
  getSchoolNoticeByIdController,
} from '../controllers/school-notice.controller';
import {
  getPrincipalTasksController,
  getPrincipalTaskByIdController,
  createPrincipalTaskController,
  processPrincipalTaskActionController,
  getTaskAssigneesController,
} from '../controllers/principal-task.controller';
const router = Router();
router.use('/appointments', principalAppointmentRoutes);
router.use('/counselor-appointment-assignments', principalCounselorAppointmentAssignmentRoutes);
router.use('/pickup-authorizations', principalPickupRouter);
router.use('/early-exit-requests', principalEarlyExitRouter);

const parentLeaveReviewAccess = [
  authenticateToken,
  requireRole('principal'),
  requirePermission(PERMISSIONS.PRINCIPAL_APPROVALS_VIEW),
  requireBranchScope,
];
router.get('/parent-leave-reviews', ...parentLeaveReviewAccess, readParentLeaveReviews('queue'));
router.get('/parent-leave-reviews/:approvalId', ...parentLeaveReviewAccess, readParentLeaveReviews('detail'));
router.post('/parent-leave-reviews/:approvalId/decisions', ...parentLeaveReviewAccess,
  requirePermission(PERMISSIONS.PRINCIPAL_APPROVALS_MANAGE), readParentLeaveReviews('decision'));

router.get(
  '/task-assignees',
  authenticateToken,
  requireRole('principal'),
  requirePermission(PERMISSIONS.PRINCIPAL_TASKS_MANAGE),
  requireBranchScope,
  getTaskAssigneesController,
);

router.get(
  '/dashboard',
  authenticateToken,
  requireRole('principal'),
  requirePermission(PERMISSIONS.PRINCIPAL_DASHBOARD_VIEW),
  requireBranchScope,
  getPrincipalDashboardController,
);
router.get(
  '/safety-alerts',
  authenticateToken,
  requireRole('principal'),
  requirePermission(PERMISSIONS.PRINCIPAL_SAFETY_VIEW),
  requireBranchScope,
  getSafetyAlertsController,
);
router.get(
  '/safety-alerts/:alertId/eligible-officers',
  authenticateToken,
  requireRole('principal'),
  requirePermission(PERMISSIONS.PRINCIPAL_SAFETY_MANAGE),
  requireBranchScope,
  getSafetyOfficersController,
);
router.get(
  '/safety-alerts/:alertId',
  authenticateToken,
  requireRole('principal'),
  requirePermission(PERMISSIONS.PRINCIPAL_SAFETY_VIEW),
  requireBranchScope,
  getSafetyAlertDetailController,
);
router.patch(
  '/safety-alerts/:alertId',
  authenticateToken,
  requireRole('principal'),
  requirePermission(PERMISSIONS.PRINCIPAL_SAFETY_MANAGE),
  requireBranchScope,
  processSafetyAlertActionController,
);
router.get(
  '/notices',
  authenticateToken,
  requireRole('principal'),
  requirePermission(PERMISSIONS.PRINCIPAL_DASHBOARD_VIEW),
  requireBranchScope,
  getSchoolNoticesController,
);

router.get(
  '/notices/:noticeId',
  authenticateToken,
  requireRole('principal'),
  requirePermission(PERMISSIONS.PRINCIPAL_DASHBOARD_VIEW),
  requireBranchScope,
  getSchoolNoticeByIdController,
);

router.get(
  '/tasks',
  authenticateToken,
  requireRole('principal'),
  requirePermission(PERMISSIONS.PRINCIPAL_DASHBOARD_VIEW),
  requireBranchScope,
  getPrincipalTasksController,
);

router.get(
  '/tasks/:taskId',
  authenticateToken,
  requireRole('principal'),
  requirePermission(PERMISSIONS.PRINCIPAL_DASHBOARD_VIEW),
  requireBranchScope,
  getPrincipalTaskByIdController,
);

router.post(
  '/tasks',
  authenticateToken,
  requireRole('principal'),
  requirePermission(PERMISSIONS.PRINCIPAL_TASKS_MANAGE),
  requireBranchScope,
  createPrincipalTaskController,
);

router.patch(
  '/tasks/:taskId',
  authenticateToken,
  requireRole('principal'),
  requirePermission(PERMISSIONS.PRINCIPAL_TASKS_MANAGE),
  requireBranchScope,
  processPrincipalTaskActionController,
);

export default router;
