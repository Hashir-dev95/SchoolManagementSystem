import { Router } from 'express';

import { getSuperAdminDashboardController } from '../controllers/admin.controller';
import { authenticateToken } from '../middleware/auth.middleware';
import { requireRole } from '../middleware/rbac.middleware';
import { createPrincipalController } from '../controllers/principal.controller';
import { requirePermission } from '../middleware/permission.middleware';
import { PERMISSIONS } from '../constants/permissions';
import Branch from '../models/branch';
import User from '../models/user';
import {provisionTeacher, provisionCounselor} from '../services/teacher-provisioning.service';
import {objectBody, RequestContractError} from '../utils/request-validation';
import {listBranchPrincipals} from '../services/principal.service';
import {provisionAccount, provisionedRole, provisioningBranches} from '../services/account-provisioning.service';

const router = Router();

router.get('/account-provisioning/:role/branches', authenticateToken, requireRole('super_admin'), async (req, res): Promise<void> => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    objectBody(req.query, []);
    const actor = (req as import('../middleware/auth.middleware').AuthenticatedRequest).user!;
    const data = await provisioningBranches(actor.userId, req.headers.authorization!.slice(7), provisionedRole(req.params.role));
    res.json({success: true, data});
  } catch (error) {
    res.status(error instanceof RequestContractError ? error.status : 500).json({success: false,
      message: error instanceof RequestContractError ? error.message : 'Unable to load provisioning branches'});
  }
});
router.post('/account-provisioning/:role', authenticateToken, requireRole('super_admin'), async (req, res): Promise<void> => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    objectBody(req.query, []);
    const actor = (req as import('../middleware/auth.middleware').AuthenticatedRequest).user!;
    const data = await provisionAccount(actor.userId, req.headers.authorization!.slice(7), provisionedRole(req.params.role), req.body);
    res.status(201).json({success: true, data});
  } catch (error) {
    res.status(error instanceof RequestContractError ? error.status : 500).json({success: false,
      message: error instanceof RequestContractError ? error.message : 'Unable to create account'});
  }
});

router.get(
  '/dashboard',
  authenticateToken,
  requireRole('super_admin'),
  requirePermission(PERMISSIONS.BRANCHES_VIEW),
  getSuperAdminDashboardController,
);
router.get(
  '/principals',
  authenticateToken,
  requireRole('super_admin'),
  requirePermission(PERMISSIONS.PRINCIPALS_MANAGE),
  async (req, res): Promise<void> => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const query = objectBody(req.query, ['branchId', 'search', 'status', 'beforeId']);
      const data = await listBranchPrincipals(
        (req as import('../middleware/auth.middleware').AuthenticatedRequest).user,
        query,
      );
      res.json({success: true, data});
    } catch (error) {
      res.status(error instanceof RequestContractError ? error.status : 500).json({
        success: false,
        message: error instanceof RequestContractError ? error.message : 'Unable to load Principals',
      });
    }
  },
);
router.post(
  '/principals',
  authenticateToken,
  requireRole('super_admin'),
  requirePermission(PERMISSIONS.PRINCIPALS_MANAGE),
  createPrincipalController,
);
router.get('/teachers/branches', authenticateToken, requireRole('super_admin'),
  requirePermission(PERMISSIONS.TEACHERS_CREATE), async (req, res): Promise<void> => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const actor = await User.findById((req as import('../middleware/auth.middleware').AuthenticatedRequest).user?.userId)
        .select('branchId role isActive').lean();
      if (!actor || actor.branchId || !actor.isActive || actor.role !== 'super_admin')
        throw new RequestContractError(403, 'Global Super Admin authority is required');
      const branches = await Branch.find({isActive: true}).select('_id name code').sort({name: 1}).lean();
      res.json({success: true, data: branches.map(b => ({id: String(b._id), name: b.name, code: b.code}))});
    } catch (error) {
      res.status(error instanceof RequestContractError ? error.status : 500)
        .json({success: false, message: error instanceof RequestContractError ? error.message : 'Unable to load active branches'});
    }
  });
router.post('/teachers', authenticateToken, requireRole('super_admin'),
  requirePermission(PERMISSIONS.TEACHERS_CREATE), async (req, res): Promise<void> => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const actor = (req as import('../middleware/auth.middleware').AuthenticatedRequest).user!;
      const data = await provisionTeacher(actor.userId, req.headers.authorization!.slice(7), req.body);
      res.status(201).json({success: true, message: 'Teacher account created successfully.', data});
    } catch (error) {
      res.status(error instanceof RequestContractError ? error.status : 500)
        .json({success: false, message: error instanceof RequestContractError ? error.message : 'Unable to create Teacher account'});
    }
  });
router.get('/counselors/branches', authenticateToken, requireRole('super_admin'),
  requirePermission(PERMISSIONS.COUNSELORS_CREATE), async (req, res): Promise<void> => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const actor = await User.findById((req as import('../middleware/auth.middleware').AuthenticatedRequest).user?.userId)
        .select('branchId role isActive').lean();
      if (!actor || actor.branchId || !actor.isActive || actor.role !== 'super_admin')
        throw new RequestContractError(403, 'Global Super Admin authority is required');
      const branches = await Branch.find({isActive: true}).select('_id name code').sort({name: 1}).lean();
      res.json({success: true, data: branches.map(b => ({id: String(b._id), name: b.name, code: b.code}))});
    } catch (error) {
      res.status(error instanceof RequestContractError ? error.status : 500)
        .json({success: false, message: error instanceof RequestContractError ? error.message : 'Unable to load active branches'});
    }
  });
router.post('/counselors', authenticateToken, requireRole('super_admin'),
  requirePermission(PERMISSIONS.COUNSELORS_CREATE), async (req, res): Promise<void> => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const actor = (req as import('../middleware/auth.middleware').AuthenticatedRequest).user!;
      const data = await provisionCounselor(actor.userId, req.headers.authorization!.slice(7), req.body);
      res.status(201).json({success: true, message: 'Counselor account created successfully.', data});
    } catch (error) {
      res.status(error instanceof RequestContractError ? error.status : 500)
        .json({success: false, message: error instanceof RequestContractError ? error.message : 'Unable to create Counselor account'});
    }
  });
export default router;
