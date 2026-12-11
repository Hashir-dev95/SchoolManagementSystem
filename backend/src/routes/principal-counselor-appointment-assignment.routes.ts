import { Router, type Response } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../middleware/auth.middleware';
import { requireRole } from '../middleware/rbac.middleware';
import { requirePermission } from '../middleware/permission.middleware';
import { requireBranchScope } from '../middleware/branch.middleware';
import { PERMISSIONS } from '../constants/permissions';
import { RequestContractError } from '../utils/request-validation';
import { assignCounselorToEnrollment, listCounselorAssignmentOptions, listCounselorAssignments, revokeCounselorAssignment } from '../services/counselor-appointment-assignment.service';

const router = Router();
router.use(authenticateToken, requireRole('principal'), requirePermission(PERMISSIONS.PRINCIPAL_COUNSELOR_APPOINTMENT_ASSIGNMENTS_MANAGE), requireBranchScope, (_request, response, next) => { response.setHeader('Cache-Control', 'no-store'); if (Object.keys(_request.query).length) { response.status(400).json({ success: false, message: 'Unsupported assignment query fields' }); return; } next(); });
const handle = (action: (request: AuthenticatedRequest) => Promise<unknown>) => async (request: AuthenticatedRequest, response: Response) => {
  try { response.json({ success: true, data: await action(request) }); }
  catch (error) { response.status(error instanceof RequestContractError ? error.status : 500).json({ success: false, message: error instanceof RequestContractError ? error.message : 'Counselor assignment operation failed. Please retry.' }); }
};
const token = (request: AuthenticatedRequest) => request.headers.authorization!.slice(7);
router.get('/options', handle(request => listCounselorAssignmentOptions(request.user)));
router.get('/', handle(request => listCounselorAssignments(request.user)));
router.post('/', handle(request => assignCounselorToEnrollment(request.user, token(request), request.body)));
router.post('/:id/revoke', handle(request => revokeCounselorAssignment(request.user, token(request), request.params.id, request.body)));
router.use((_request, response) => response.status(403).json({ success: false, message: 'Counselor assignment operation is not permitted' }));
export default router;
