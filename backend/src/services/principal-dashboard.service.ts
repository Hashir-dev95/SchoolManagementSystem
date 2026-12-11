import { Types } from 'mongoose';
import {getBranchPrincipalTasks} from './principal-task.service';
import Branch from '../models/branch';
import Student from '../models/student';
import SchoolClass from '../models/schoolClass';
import Section from '../models/section';
import User from '../models/user';
import { PERMISSIONS } from '../constants/permissions';
import { ROLE_PERMISSIONS } from '../constants/rolePermissions';
import { ApprovalAccessError } from './approval-authority.policy';
import { validateApprovalId } from './approval-scope.service';
import {
  APPROVAL_TYPES,
  ApprovalType,
} from '../models/approvalRequest';
import { principalAttendanceSummary } from './principal-attendance.service';
import { getBranchFeeSummary } from './fee.service';
import { getBranchSafetyAlertSummary } from './safety-alert.service';
import { getBranchSchoolNotices } from './school-notice.service';
import { getReviewablePendingApprovalRequests } from './approval-request.service';
import { listParentLeaveReviews } from './parent-leave-review.service';

export interface PrincipalDashboardData {
  branch: {
    id: string;
    name: string;
    code: string;
    city: string;
    isActive: boolean;
  };

  students: {
    total: number;
    active: number;
  };

  classes: {
    total: number;
    active: number;
  };

  sections: {
    total: number;
    active: number;
  };

  attendance: Awaited<ReturnType<typeof principalAttendanceSummary>> | null;

  tasks: Awaited<ReturnType<typeof getBranchPrincipalTasks>>;

  notices: Awaited<ReturnType<typeof getBranchSchoolNotices>>;

  feeSummary: Awaited<ReturnType<typeof getBranchFeeSummary>>;

  safetyAlerts: Awaited<ReturnType<typeof getBranchSafetyAlertSummary>>;

  pendingParentLeaveCount: number;

  pendingApprovals: {
    total: number;
    byType: Record<ApprovalType, number>;
  };
}

const createEmptyApprovalCounts = (): Record<ApprovalType, number> => ({
  [APPROVAL_TYPES.EARLY_EXIT]: 0,
  [APPROVAL_TYPES.PICKUP_AUTHORIZATION]: 0,
  [APPROVAL_TYPES.LESSON_PLAN]: 0,
  [APPROVAL_TYPES.STUDY_MATERIAL]: 0,
  [APPROVAL_TYPES.ATTENDANCE_CORRECTION]: 0,
  [APPROVAL_TYPES.LEAVE]: 0,
  [APPROVAL_TYPES.REFUND]: 0,
  [APPROVAL_TYPES.DISCOUNT]: 0,
  [APPROVAL_TYPES.RESULT]: 0,
  [APPROVAL_TYPES.PAPER]: 0,
  [APPROVAL_TYPES.PURCHASE]: 0,
  [APPROVAL_TYPES.PAYROLL]: 0,
  [APPROVAL_TYPES.CERTIFICATE]: 0,
});

export const getPrincipalDashboard = async (
  branchId: string,
  actorId: string,
  token: string,
): Promise<PrincipalDashboardData> => {
  if (!Types.ObjectId.isValid(branchId)) {
    throw new Error('Invalid branch ID');
  }

  const branchObjectId = new Types.ObjectId(branchId);

  validateApprovalId(actorId, 'actor ID');
  const actor = await User.findById(actorId).where('branchId').equals(branchId)
    .where('role').equals('principal').where('isActive').equals(true).select('role');
  if (!actor) throw new ApprovalAccessError(403, 'Principal dashboard actor is not authorized');
  const canViewApprovals = ROLE_PERMISSIONS[actor.role].includes(PERMISSIONS.PRINCIPAL_APPROVALS_VIEW);

  const schoolNoticesPromise = getBranchSchoolNotices(branchId);

  const principalTasksPromise = getBranchPrincipalTasks(branchId);

  const branch = await Branch.findById(branchObjectId).select(
    '_id name code city isActive',
  );

  if (!branch) {
    throw new Error('Branch not found');
  }

  // Dashboard permission alone does not grant attendance visibility. No legacy
  // daily marks or incomplete Student percentages compete with period sessions.
  const attendanceSummaryPromise = branch.isActive && ROLE_PERMISSIONS.principal.includes(PERMISSIONS.ATTENDANCE_VIEW)
    ? principalAttendanceSummary({userId:actorId,role:'principal'}) : Promise.resolve(null);
  const feeSummaryPromise = getBranchFeeSummary(branchId);
  const safetyAlertSummaryPromise = getBranchSafetyAlertSummary(branchId);

  const [
    totalStudents,
    activeStudents,
    totalClasses,
    activeClasses,
    totalSections,
    activeSections,
    pendingApprovals,
    parentLeaveReviews,
    attendanceSummary,
    feeSummary,
    safetyAlerts,
    schoolNotices,
    principalTasks,
  ] = await Promise.all([
    Student.collection.countDocuments({
      branchId: branchObjectId,
    }),

    Student.collection.countDocuments({
      branchId: branchObjectId,
      isActive: true,
    }),

    SchoolClass.collection.countDocuments({
      branchId: branchObjectId,
    }),

    SchoolClass.collection.countDocuments({
      branchId: branchObjectId,
      isActive: true,
    }),

    Section.collection.countDocuments({
      branchId: branchObjectId,
    }),

    Section.collection.countDocuments({
      branchId: branchObjectId,
      isActive: true,
    }),

    // Dashboard permission does not grant approval visibility. Skip approval
    // reads entirely when view is absent; preserve the all-zero response shape.
    canViewApprovals ? getReviewablePendingApprovalRequests(branchId, actorId) : [],
    canViewApprovals && branch.isActive ? listParentLeaveReviews({ actorId, branchId, token }) : [],

    attendanceSummaryPromise,
    feeSummaryPromise,
    safetyAlertSummaryPromise,
    schoolNoticesPromise,
    principalTasksPromise,
  ]);

  const approvalsByType = createEmptyApprovalCounts();

  for (const request of pendingApprovals) {
    approvalsByType[request.approvalType] += 1;
  }
  approvalsByType[APPROVAL_TYPES.LEAVE] += parentLeaveReviews.length;

  return {
    branch: {
      id: branch._id.toString(),
      name: branch.name,
      code: branch.code,
      city: branch.city,
      isActive: branch.isActive,
    },

    students: {
      total: totalStudents,
      active: activeStudents,
    },

    classes: {
      total: totalClasses,
      active: activeClasses,
    },

    sections: {
      total: totalSections,
      active: activeSections,
    },

    attendance: attendanceSummary,

    feeSummary,

    safetyAlerts,

    tasks: principalTasks,


    notices: schoolNotices,

    pendingParentLeaveCount: parentLeaveReviews.length,

    pendingApprovals: {
      total: pendingApprovals.length + parentLeaveReviews.length,
      byType: approvalsByType,
    },
  };
};
