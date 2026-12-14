import {Router, type Response} from 'express';
import {authenticateToken, type AuthenticatedRequest} from '../middleware/auth.middleware';
import {listOwnDeviceSessions, revokeOwnDeviceSession} from '../services/account-device-session.service';
import {RequestContractError, objectBody} from '../utils/request-validation';

const router = Router();
router.use(authenticateToken, (_request, response, next) => {
  response.setHeader('Cache-Control', 'no-store');
  next();
});

const token = (request: AuthenticatedRequest) => request.headers.authorization!.slice(7);
const handle = (action: (request: AuthenticatedRequest) => Promise<unknown>) => async (
  request: AuthenticatedRequest,
  response: Response,
) => {
  try {
    response.json({success: true, data: await action(request)});
  } catch (error) {
    const status = error instanceof RequestContractError ? error.status : 500;
    response.status(status).json({
      success: false,
      message: error instanceof RequestContractError ? error.message : 'Device session request failed. Please retry.',
    });
  }
};

router.get('/device-sessions', handle(request => {
  if (Object.keys(request.query).length) throw new RequestContractError(400, 'Unsupported query fields');
  return listOwnDeviceSessions(request.user, token(request));
}));

router.post('/device-sessions/:sessionId/revoke', handle(request => {
  objectBody(request.body ?? {}, []);
  if (Object.keys(request.query).length) throw new RequestContractError(400, 'Unsupported query fields');
  return revokeOwnDeviceSession(request.user, token(request), request.params.sessionId);
}));

export default router;
