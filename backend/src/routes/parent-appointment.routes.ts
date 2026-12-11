import { Router, type Response } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../middleware/auth.middleware';
import { requireRole } from '../middleware/rbac.middleware';
import { RequestContractError } from '../utils/request-validation';
import { bookParentAppointment, cancelParentAppointment, listParentAppointments, rescheduleParentAppointment } from '../services/parent-appointment.service';

// The mount path carries the canonical Student identifier; Express does not
// pass parent-router parameters into a child router unless mergeParams is set.
const router = Router({ mergeParams: true });
router.use(authenticateToken, requireRole('parent'), (_request, response, next) => {
  response.setHeader('Cache-Control', 'no-store');
  next();
});
const token = (request: AuthenticatedRequest) => request.headers.authorization!.slice(7);
const handle = (action: (request: AuthenticatedRequest) => Promise<unknown>) => async (request: AuthenticatedRequest, response: Response) => {
  try {
    if (Object.keys(request.query).length) throw new RequestContractError(400, 'Unsupported appointment query fields');
    response.json({ success: true, data: await action(request) });
  } catch (error) {
    response.status(error instanceof RequestContractError ? error.status : 500).json({
      success: false,
      message: error instanceof RequestContractError ? error.message : 'Appointments are unavailable. Please retry.',
    });
  }
};
router.get('/', handle(request => listParentAppointments(request.user, request.params.studentId)));
router.post('/:appointmentId/book', handle(request => bookParentAppointment(
  request.user,
  token(request),
  request.params.studentId,
  request.params.appointmentId,
  request.body,
)));
router.post('/:appointmentId/cancel', handle(request => cancelParentAppointment(
  request.user,
  token(request),
  request.params.studentId,
  request.params.appointmentId,
  request.body,
)));
router.post('/:appointmentId/reschedule', handle(request => rescheduleParentAppointment(
  request.user,
  token(request),
  request.params.studentId,
  request.params.appointmentId,
  request.body,
)));
router.use((_request, response) => response.status(403).json({ success: false, message: 'Parent appointment operation is not permitted' }));
export default router;
