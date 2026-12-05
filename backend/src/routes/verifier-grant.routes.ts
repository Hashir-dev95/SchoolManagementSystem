import { Router, type Request, type Response } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../middleware/auth.middleware';
import { requireRole } from '../middleware/rbac.middleware';
import User from '../models/user';
import {
  VerifierGrantManagementError, getVerifierManagementCapabilities,
  listEligibleVerifierPrincipals, issueVerifierGrant, getVerifierGrant,
  listVerifierGrants, revokeVerifierGrant, type GrantScope,
} from '../services/custody-verifier-grant-management.service';

const router = Router();
const idPattern = /^[a-f\d]{24}$/i;
class InputError extends Error {}
const invalid = (): never => { throw new InputError('Invalid request'); };
function keys(value: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const row = value as Record<string, unknown>;
  if (Object.keys(row).some(key => !allowed.includes(key))) return invalid();
  return row;
}
function id(value: unknown): string {
  if (typeof value !== 'string' || !idPattern.test(value)) return invalid();
  return value.toLowerCase();
}
function scope(value: unknown): GrantScope {
  if (value !== 'student_custody' && value !== 'collector_identity') return invalid();
  return value;
}
function positive(value: unknown, max: number): number {
  const number = typeof value === 'string' && /^[1-9]\d*$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(number) || Number(number) < 1 || Number(number) > max) return invalid();
  return Number(number);
}
function context(req: AuthenticatedRequest) {
  return { identity: req.user, token: req.headers.authorization?.slice(7) ?? '' };
}
function selection(req: Request, allowed: readonly string[]) {
  const query = keys(req.query, allowed);
  return { branchId: id(query.branchId), scope: scope(query.scope),
    ...(query.limit === undefined ? {} : { limit: positive(query.limit, 50) }),
    ...(query.beforeId === undefined ? {} : { beforeId: id(query.beforeId) }) };
}
function status(error: unknown) {
  if (error instanceof InputError) return { code: 400, message: 'Invalid verifier grant request' };
  if (error instanceof VerifierGrantManagementError) {
    if (error.code === 'invalid_identity') return { code: 400, message: 'Invalid verifier grant request' };
    if (error.code === 'session_unavailable') return { code: 401, message: 'Session is unavailable' };
    if (error.code === 'actor_unavailable' || error.code === 'management_authority_unconfigured')
      return { code: 403, message: 'Verifier management is not permitted' };
    if (error.code === 'unavailable') return { code: 404, message: 'Verifier grant is unavailable' };
    if (error.code === 'conflict') return { code: 409, message: 'Verifier grant changed; refresh and retry' };
  }
  return { code: 500, message: 'Verifier management is unavailable' };
}
const endpoint = (run: (req: AuthenticatedRequest) => Promise<unknown>, success = 200) =>
  async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try { res.status(success).json({ success: true, data: await run(req) }); }
    catch (error) { const result = status(error); res.status(result.code).json({ success: false, message: result.message }); }
  };

async function withPrincipalNames<T extends { userId: string }>(grants: T[]): Promise<(T & { principalName: string | null })[]> {
  const users = await User.find({ _id: { $in: grants.map(grant => grant.userId) } }).select('_id fullName').lean();
  const names = new Map(users.map(user => [String(user._id), user.fullName]));
  return grants.map(grant => ({ ...grant, principalName: names.get(grant.userId) ?? null }));
}

router.use(authenticateToken, requireRole('super_admin'));
router.get('/capabilities', endpoint(async req => {
  if (Object.keys(req.query).length) invalid();
  return getVerifierManagementCapabilities(context(req));
}));
router.get('/eligible-principals', endpoint(async req => {
  const selected = selection(req, ['branchId', 'scope', 'limit', 'beforeId']);
  return listEligibleVerifierPrincipals({ ...context(req), ...selected });
}));
router.get('/', endpoint(async req => {
  const selected = selection(req, ['branchId', 'scope', 'limit', 'beforeId']);
  return withPrincipalNames(await listVerifierGrants({ ...context(req), ...selected }));
}));
router.get('/:grantId', endpoint(async req => {
  const selected = selection(req, ['branchId', 'scope']);
  const grant = await getVerifierGrant({ ...context(req), ...selected, grantId: id(req.params.grantId) });
  return (await withPrincipalNames([grant]))[0];
}));
router.post('/', endpoint(async req => {
  if (Object.keys(req.query).length) invalid();
  const body = keys(req.body, ['branchId', 'scope', 'targetUserId', 'requestedDays']);
  return issueVerifierGrant({ ...context(req), branchId: id(body.branchId), scope: scope(body.scope),
    targetUserId: id(body.targetUserId), requestedDays: positive(body.requestedDays, 90) });
}, 201));
router.post('/:grantId/revoke', endpoint(async req => {
  if (Object.keys(req.query).length) invalid();
  const body = keys(req.body, ['branchId', 'scope', 'expectedRevision', 'reason']);
  if (typeof body.reason !== 'string' || body.reason.trim().length < 10 || body.reason.length > 500) invalid();
  return revokeVerifierGrant({ ...context(req), grantId: id(req.params.grantId), branchId: id(body.branchId),
    scope: scope(body.scope), expectedRevision: positive(body.expectedRevision, Number.MAX_SAFE_INTEGER), reason: body.reason as string });
}));

export default router;
