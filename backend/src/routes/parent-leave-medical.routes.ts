import { ParentLeaveApplication } from '../models/parentLeaveApplication';
import { getParentLeaveReview } from '../services/parent-leave-review.service';
import { Router, type Response, type ErrorRequestHandler } from 'express';
import {
  authenticateToken,
  type AuthenticatedRequest,
} from '../middleware/auth.middleware';
import { requireRole } from '../middleware/rbac.middleware';
import { currentAcademicActor } from '../services/teacher-scope.service';
import { ProtectedEvidenceError } from '../services/protected-evidence.service';
import { ApprovalAccessError } from '../services/approval-authority.policy';
import {
  readLeaveMedical,
  associateLeaveMedical,
  uploadLeaveMedical,
  inspectLeaveMedical,
} from '../services/parent-leave-medical.service';
import {
  RequestContractError,
  objectIdField,
  objectBody,
} from '../utils/request-validation';
const router = Router();
export const leaveMedicalParseError: ErrorRequestHandler = (
  error,
  _req,
  res,
  next,
) => {
  if (
    error?.type === 'entity.too.large' ||
    error?.type === 'entity.parse.failed'
  ) {
    res
      .status(400)
      .json({ success: false, message: 'Invalid medical evidence request' });
    return;
  }
  next(error);
};
const root =
  '/parent/me/children/:studentId/leave-applications/:applicationId/medical';
const review = '/principal/parent-leave-reviews/:approvalId/medical';
router.use(
  [root, review],
  (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  },
  authenticateToken,
);
const token = (req: AuthenticatedRequest) =>
  req.headers.authorization!.slice(7);
const param = (req: AuthenticatedRequest, key: string) =>
  objectIdField(req.params[key], key);
const run =
  (
    fn: (req: AuthenticatedRequest, res: Response) => Promise<unknown>,
    binary = false,
  ) =>
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      objectBody(req.query, []);
      const result = await fn(req, res);
      if (!binary) res.json({ success: true, data: result });
    } catch (e) {
      const status =
        e instanceof RequestContractError || e instanceof ApprovalAccessError
          ? e.status
          : e instanceof ProtectedEvidenceError
          ? e.code === 'unauthorized'
            ? 404
            : ['operation_conflict', 'state_conflict'].includes(e.code)
            ? 409
            : e.code === 'not_available'
            ? 404
            : 400
          : 500;
      res.status(status).json({
        success: false,
        message:
          status === 503
            ? 'Medical evidence service unavailable'
            : status === 409
            ? 'Leave evidence changed; refresh'
            : 'Leave medical evidence unavailable',
      });
    }
  };
router.get(
  root,
  requireRole('parent'),
  run(req =>
    readLeaveMedical(
      req.user,
      token(req),
      param(req, 'studentId'),
      param(req, 'applicationId'),
    ),
  ),
);
router.post(
  root + '/associations',
  requireRole('parent'),
  run(req =>
    associateLeaveMedical(
      req.user,
      token(req),
      param(req, 'studentId'),
      param(req, 'applicationId'),
      req.body,
    ),
  ),
);
router.post(
  root,
  requireRole('parent'),
  run(req => {
    if (
      !Buffer.isBuffer(req.body) ||
      req.body.length < 1 ||
      req.body.length > 10000000
    )
      throw new RequestContractError(400, 'Invalid evidence');
    return uploadLeaveMedical(
      req.user,
      token(req),
      param(req, 'studentId'),
      param(req, 'applicationId'),
      req.body,
      req.headers['content-type']?.split(';')[0] ?? '',
      String(req.headers['idempotency-key'] ?? ''),
    );
  }),
);
router.get(
  review,
  requireRole('principal'),
  run(async req => {
    const actor = await currentAcademicActor(req.user);
    if (!actor.branchId) throw new RequestContractError(404, 'Unavailable');
    const approvalId = param(req, 'approvalId');
    await getParentLeaveReview(
      {
        actorId: String(actor._id),
        branchId: String(actor.branchId),
        token: token(req),
      },
      approvalId,
    );
    const row = await ParentLeaveApplication.findOne()
      .where('approvalRequestId')
      .equals(approvalId)
      .where('branchId')
      .equals(actor.branchId)
      .select('+submission +priorSubmissions')
      .orFail();
    await getParentLeaveReview(
      {
        actorId: String(actor._id),
        branchId: String(actor.branchId),
        token: token(req),
      },
      approvalId,
    );
    return {
      revision: row.revision,
      items: (row.submission?.medicalEvidence ?? []).map(r => ({
        evidenceId: r.evidenceId,
        contentType: r.contentType,
        byteLength: r.byteLength,
        revision: r.revision,
      })),
      prior: (row.priorSubmissions ?? []).map(c => ({
        revision: c.revision,
        items: (c.medicalEvidence ?? []).map(r => ({
          evidenceId: r.evidenceId,
          revision: r.revision,
          contentType: r.contentType,
          byteLength: r.byteLength,
        })),
      })),
    };
  }),
);
router.get(
  review + '/:evidenceId',
  requireRole('principal'),
  run(async (req, res) => {
    const actor = await currentAcademicActor(req.user);
    if (!actor.branchId) throw new RequestContractError(404, 'Unavailable');
    const result = await inspectLeaveMedical(
      {
        actorId: String(actor._id),
        branchId: String(actor.branchId),
        token: token(req),
      },
      param(req, 'approvalId'),
      String(req.params.evidenceId),
    );
    res.setHeader('Content-Type', result.contentType);
    res.setHeader(
      'Content-Disposition',
      'inline; filename="supporting-document"',
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const bytes = result.content;
    res.once('finish', () => bytes.fill(0));
    res.once('close', () => bytes.fill(0));
    res.end(bytes);
  }, true),
);
export default router;
