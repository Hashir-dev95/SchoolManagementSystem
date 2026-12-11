import { Router, type Response } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../middleware/auth.middleware';
import { requirePermission } from '../middleware/permission.middleware';
import { requireRole } from '../middleware/rbac.middleware';
import { PERMISSIONS } from '../constants/permissions';
import { RequestContractError } from '../utils/request-validation';
import { changeCounselorAppointment, listCounselorAppointments, offerCounselorSlot } from '../services/counselor-appointment.service';

const router = Router();
router.use(authenticateToken, requireRole('counselor'), (_request, response, next) => { response.setHeader('Cache-Control', 'no-store'); if (Object.keys(_request.query).length) { response.status(400).json({ success: false, message: 'Unsupported appointment query fields' }); return; } next(); });
const token = (request: AuthenticatedRequest) => request.headers.authorization!.slice(7);
const handle = (action: (request: AuthenticatedRequest) => Promise<unknown>) => async (request: AuthenticatedRequest, response: Response) => {
  try { response.json({ success: true, data: await action(request) }); }
  catch (error) { response.status(error instanceof RequestContractError ? error.status : 500).json({ success: false, message: error instanceof RequestContractError ? error.message : 'Counselor appointment operation failed. Please retry.' }); }
};
router.get('/', requirePermission(PERMISSIONS.COUNSELOR_APPOINTMENTS_VIEW), handle(request => listCounselorAppointments(request.user, token(request))));
router.get('/:id', requirePermission(PERMISSIONS.COUNSELOR_APPOINTMENTS_VIEW), handle(request => listCounselorAppointments(request.user, token(request), request.params.id)));
router.post('/slots', requirePermission(PERMISSIONS.COUNSELOR_APPOINTMENTS_MANAGE_OWN), handle(request => offerCounselorSlot(request.user, token(request), request.body)));
for (const action of ['cancel', 'reschedule', 'complete', 'no-show', 'correct-no-show', 'private-follow-up'] as const) {
  router.post(`/:id/${action}`, requirePermission(PERMISSIONS.COUNSELOR_APPOINTMENTS_MANAGE_OWN), handle(request => changeCounselorAppointment(request.user, token(request), request.params.id, action, request.body)));
}
router.use((_request, response) => response.status(403).json({ success: false, message: 'Counselor appointment operation is not permitted' }));
export default router;
