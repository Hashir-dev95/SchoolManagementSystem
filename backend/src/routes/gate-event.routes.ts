import { Router, type Response } from 'express';
import {
  authenticateToken,
  type AuthenticatedRequest,
} from '../middleware/auth.middleware';
import { requireRole } from '../middleware/rbac.middleware';
import { RequestContractError, objectBody } from '../utils/request-validation';
import {
  recordGateEvent,
  gateWorkspace,
  readParentGateEvents,
  readPrincipalGateEvents,
  readGateStudentEvents,
} from '../services/gate-event.service';
const router = Router();
router.use(
  [
    '/gate/observations',
    '/parent/me/children/:studentId/gate-events',
    '/principal/gate-events',
  ],
  (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  },
  authenticateToken,
);
const token = (req: AuthenticatedRequest) =>
  req.headers.authorization!.slice(7);
const run =
  (action: (req: AuthenticatedRequest) => Promise<unknown>) =>
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      res.json({ success: true, data: await action(req) });
    } catch (error) {
      res
        .status(error instanceof RequestContractError ? error.status : 500)
        .json({
          success: false,
          message:
            error instanceof RequestContractError
              ? error.message
              : 'Gate event service unavailable',
        });
    }
  };
router.get(
  '/gate/observations',
  requireRole('gate_staff'),
  run(req => {
    const query = objectBody(req.query, ['gateId', 'assignmentId']);
    return gateWorkspace(
      req.user,
      token(req),
      query.gateId,
      query.assignmentId,
    );
  }),
);
router.get(
  '/gate/observations/:gateId/:assignmentId/students/:studentId',
  requireRole('gate_staff'),
  run(req => {
    const query = objectBody(req.query, ['enrollmentId']);
    return readGateStudentEvents(
      req.user,
      token(req),
      req.params.gateId,
      req.params.assignmentId,
      req.params.studentId,
      query.enrollmentId,
    );
  }),
);
router.post(
  '/gate/observations/:gateId/:assignmentId',
  requireRole('gate_staff'),
  run(req => {
    objectBody(req.query, []);
    return recordGateEvent(
      req.user,
      token(req),
      req.params.gateId,
      req.params.assignmentId,
      req.body,
    );
  }),
);
router.get(
  '/parent/me/children/:studentId/gate-events',
  requireRole('parent'),
  run(req => {
    objectBody(req.query, []);
    return readParentGateEvents(
      req.user,
      token(req),
      String(req.params.studentId),
    );
  }),
);
router.get(
  '/principal/gate-events',
  requireRole('principal'),
  run(req => {
    objectBody(req.query, []);
    return readPrincipalGateEvents(req.user, token(req));
  }),
);
export default router;
