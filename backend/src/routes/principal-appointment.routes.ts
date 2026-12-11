import { Router, type Response } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../middleware/auth.middleware';
import { requireBranchScope } from '../middleware/branch.middleware';
import { requirePermission } from '../middleware/permission.middleware';
import { requireRole } from '../middleware/rbac.middleware';
import { PERMISSIONS } from '../constants/permissions';
import { RequestContractError } from '../utils/request-validation';
import { changePrincipalAppointment, getPrincipalAppointment, listPrincipalAppointments, offerPrincipalAppointment } from '../services/principal-appointment.service';

const router = Router();
router.use(authenticateToken, requireRole('principal'), requireBranchScope);
router.use((req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
const token = (request: AuthenticatedRequest) => request.headers.authorization!.slice(7);
const handle = (action: (request: AuthenticatedRequest) => Promise<unknown>) => async (request: AuthenticatedRequest, response: Response) => {
  try { response.json({ success: true, data: await action(request) }); }
  catch (error) { response.status(error instanceof RequestContractError ? error.status : 500).json({ success: false, message: error instanceof RequestContractError ? error.message : 'Principal appointment operation failed. Please retry.' }); }
};
router.get('/', requirePermission(PERMISSIONS.PRINCIPAL_APPOINTMENTS_VIEW), handle(request => listPrincipalAppointments(request.user)));
router.get('/:id', requirePermission(PERMISSIONS.PRINCIPAL_APPOINTMENTS_VIEW), handle(request => getPrincipalAppointment(request.user, request.params.id)));
router.post('/slots', requirePermission(PERMISSIONS.PRINCIPAL_APPOINTMENTS_MANAGE_OWN), handle(request => offerPrincipalAppointment(request.user, token(request), request.body)));
for (const action of ['cancel', 'reschedule', 'complete', 'no-show', 'correct-no-show'] as const) {
  router.post(`/:id/${action}`, requirePermission(PERMISSIONS.PRINCIPAL_APPOINTMENTS_MANAGE_OWN), handle(request => changePrincipalAppointment(request.user, token(request), request.params.id, action, request.body)));
}
export default router;
