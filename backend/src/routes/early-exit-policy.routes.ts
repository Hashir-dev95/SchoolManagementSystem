import { Router, type Response } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../middleware/auth.middleware';
import { requireRole } from '../middleware/rbac.middleware';
import {
  EarlyExitPolicyError,
  getEarlyExitPolicyCapabilities,
  listEarlyExitPolicies,
  getEarlyExitPolicy,
  prepareEarlyExitPolicy,
  decideEarlyExitPolicy,
} from '../services/early-exit-policy-management.service';

const router = Router();
class InputError extends Error {}
const invalid = (): never => { throw new InputError('Invalid Early Exit policy request'); };
function keys(value: unknown, allowed: readonly string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const row = value as Record<string, unknown>;
  if (Object.keys(row).some(key => !allowed.includes(key))) return invalid();
  return row;
}
function id(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value)) return invalid();
  return value.toLowerCase();
}
function param(value: string | string[] | undefined) { return id(typeof value === 'string' ? value : undefined); }
function revision(value: unknown) { if (!Number.isSafeInteger(value) || Number(value) < 1) return invalid(); return Number(value); }
function context(req: AuthenticatedRequest) { return { identity: req.user, token: req.headers.authorization?.slice(7) ?? '' }; }
function status(error: unknown) {
  if (error instanceof InputError) return { code: 400, message: 'Invalid Early Exit policy request' };
  if (error instanceof EarlyExitPolicyError) {
    if (error.code === 'invalid') return { code: 400, message: 'Invalid Early Exit policy request' };
    if (error.code === 'session') return { code: 401, message: 'Session is unavailable' };
    if (error.code === 'actor' || error.code === 'authority') return { code: 403, message: 'Early Exit policy management is not permitted' };
    if (error.code === 'self_approval' || error.code === 'school_authorization') return { code: 403, message: 'Independent school authorization is unavailable' };
    if (error.code === 'unavailable') return { code: 404, message: 'Early Exit policy is unavailable' };
    if (error.code === 'conflict') return { code: 409, message: 'Early Exit policy changed; refresh and retry' };
  }
  return { code: 500, message: 'Early Exit policy service is unavailable' };
}
const endpoint = (run: (req: AuthenticatedRequest) => Promise<unknown>, success = 200) => async (req: AuthenticatedRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try { res.status(success).json({ success: true, data: await run(req) }); }
  catch (error) { const result = status(error); res.status(result.code).json({ success: false, message: result.message }); }
};

router.use(authenticateToken, requireRole('super_admin'));
router.get('/capabilities', endpoint(async req => {
  if (Object.keys(req.query).length) invalid();
  return getEarlyExitPolicyCapabilities(context(req));
}));
router.get('/', endpoint(async req => {
  const query = keys(req.query, ['branchId']);
  return listEarlyExitPolicies({ ...context(req), branchId: id(query.branchId) });
}));
router.get('/:policyId', endpoint(async req => {
  const query = keys(req.query, ['branchId']);
  return getEarlyExitPolicy({ ...context(req), branchId: id(query.branchId) }, param(req.params.policyId));
}));
router.post('/', endpoint(async req => {
  if (Object.keys(req.query).length) invalid();
  const body = keys(req.body, ['branchId', 'configuration', 'reason']);
  if (typeof body.reason !== 'string') invalid();
  const reason = body.reason as string;
  return prepareEarlyExitPolicy({ ...context(req), branchId: id(body.branchId) }, { configuration: body.configuration, reason });
}, 201));
router.post('/:policyId/actions/:action', endpoint(async req => {
  if (Object.keys(req.query).length) invalid();
  const action = typeof req.params.action === 'string' ? req.params.action : '';
  if (!['submit', 'withdraw', 'approve', 'activate'].includes(action)) invalid();
  const body = keys(req.body, ['branchId', 'expectedRevision', 'reason']);
  if (typeof body.reason !== 'string') invalid();
  const reason = body.reason as string;
  return decideEarlyExitPolicy({ ...context(req), branchId: id(body.branchId) }, {
    policyId: param(req.params.policyId), expectedRevision: revision(body.expectedRevision),
    action: action as 'submit' | 'withdraw' | 'approve' | 'activate', reason,
  });
}));
export default router;
