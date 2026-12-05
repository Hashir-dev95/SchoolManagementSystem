import mongoose, { Types, type ClientSession } from 'mongoose';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Document } from 'mongoose';
import User from '../models/user';
import Session from '../models/session';
import Branch from '../models/branch';
import { CustodyVerifierGrant } from '../models/custodyVerifierGrant';
import { verifyAccessToken, type JwtPayload } from './jwt.service';
import { communicationFence } from './teacher-communication-access.service';
import { RequestContractError } from '../utils/request-validation';

export type GrantScope = 'student_custody' | 'collector_identity';
type Action = 'issue' | 'read' | 'revoke';
type Authority = { superAdminUserId: string; branchId: string; studentCustody: Action[]; collectorIdentity: Action[] };
export type VerifierGrantManagementDenial = 'invalid_identity' | 'actor_unavailable' | 'session_unavailable' | 'management_authority_unconfigured' | 'unavailable' | 'conflict';
export class VerifierGrantManagementError extends Error {
  constructor(readonly code: VerifierGrantManagementDenial) { super(code); this.name = 'VerifierGrantManagementError'; }
}
const fail = (code: VerifierGrantManagementDenial): never => { throw new VerifierGrantManagementError(code); };
const objectId = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{24}$/i.test(value) ? new Types.ObjectId(value) : null;

type WriteContext = { document: Document; session: ClientSession; consumed: boolean };
const writeContext = new AsyncLocalStorage<WriteContext>();

/** @internal The model can consume a permit; only this service can issue one. */
export function consumeVerifierGrantWriteContext(document: Document, session: ClientSession | null) {
  const current = writeContext.getStore();
  if (!current || current.consumed || current.document !== document || current.session !== session ||
    (document.constructor as { modelName?: string }).modelName !== 'CustodyVerifierGrant') return false;
  current.consumed = true;
  return true;
}

async function persistGrant(document: InstanceType<typeof CustodyVerifierGrant>, session: ClientSession) {
  if (!session.inTransaction() || document.$session() !== session) return fail('conflict');
  return writeContext.run({ document, session, consumed: false }, () => document.save({ session }));
}

function authority(): Authority[] {
  const raw = process.env.CUSTODY_VERIFIER_GRANT_MANAGEMENT_JSON;
  if (!raw || raw.length > 32000) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length > 500) return [];
    const rows: Authority[] = [];
    for (const value of parsed) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
      const row = value as Record<string, unknown>;
      if (Object.keys(row).sort().join(',') !== 'branchId,collectorIdentity,studentCustody,superAdminUserId' ||
        !objectId(row.superAdminUserId) || !objectId(row.branchId)) return [];
      for (const field of ['studentCustody', 'collectorIdentity'] as const) {
        const list = row[field];
        if (!Array.isArray(list) || list.some(item => !['issue', 'read', 'revoke'].includes(item)) || new Set(list).size !== list.length) return [];
      }
      rows.push({ superAdminUserId: String(row.superAdminUserId).toLowerCase(), branchId: String(row.branchId).toLowerCase(),
        studentCustody: row.studentCustody as Action[], collectorIdentity: row.collectorIdentity as Action[] });
    }
    return new Set(rows.map(row => `${row.superAdminUserId}:${row.branchId}`)).size === rows.length ? rows : [];
  } catch { return []; }
}

function maxDays() {
  const raw = process.env.CUSTODY_VERIFIER_GRANT_MAX_DAYS;
  if (raw === undefined) return 90;
  if (!/^[1-9][0-9]?$/.test(raw) || Number(raw) > 90) return fail('management_authority_unconfigured');
  return Number(raw);
}

async function authorized(input: { identity: JwtPayload | undefined; token: string; branchId: string; scope: GrantScope }, action: Action, transaction?: ClientSession) {
  const branchId = objectId(input.branchId);
  if (!branchId || !['student_custody', 'collector_identity'].includes(input.scope)) return fail('invalid_identity');
  let claims: JwtPayload;
  try { claims = verifyAccessToken(input.token); } catch { return fail('session_unavailable'); }
  if (!input.identity || claims.userId !== input.identity.userId || claims.role !== input.identity.role || !objectId(claims.userId)) return fail('session_unavailable');
  // A MongoDB ClientSession cannot execute parallel operations in one transaction.
  const actor = await User.findById(claims.userId).session(transaction ?? null).read('primary').lean();
  const login = await Session.findOne({ token: input.token }).session(transaction ?? null).read('primary').lean();
  const branch = await Branch.findById(branchId).session(transaction ?? null).read('primary').lean();
  if (!actor?.isActive || actor.role !== 'super_admin' || actor.branchId) return fail('actor_unavailable');
  if (!login || login.isRevoked || String(login.userId) !== claims.userId || login.role !== actor.role) return fail('session_unavailable');
  if (!branch?.isActive) return fail('unavailable');
  const row = authority().find(item => item.superAdminUserId === claims.userId.toLowerCase() && item.branchId === input.branchId.toLowerCase());
  if (!row?.[input.scope === 'student_custody' ? 'studentCustody' : 'collectorIdentity'].includes(action)) return fail('management_authority_unconfigured');
  return { actor, login, branchId };
}

async function fence(txn: ClientSession, actorId: string, loginId: string, branchId: string, targetId?: string) {
  for (const [collection, id] of [[User.collection.name, actorId], [Branch.collection.name, branchId], ...(targetId ? [[User.collection.name, targetId]] : [])]) {
    await communicationFence(txn, collection, id);
  }
  const loginObjectId = objectId(loginId);
  if (!loginObjectId) return fail('session_unavailable');
  const login = await Session.collection.updateOne({ _id: loginObjectId, isRevoked: false }, { $inc: { __v: 1 } }, { session: txn });
  if (!login.matchedCount) fail('session_unavailable');
}

const dto = (grant: { _id: unknown; userId: unknown; branchId: unknown; scope: GrantScope; revision: number; status: string; validFrom: Date; validUntil: Date; createdBy: unknown; revokedBy?: unknown; revokedAt?: Date | null }) => ({
  id: String(grant._id), userId: String(grant.userId), branchId: String(grant.branchId), scope: grant.scope,
  revision: grant.revision, status: grant.status, validFrom: grant.validFrom, validUntil: grant.validUntil,
  createdBy: String(grant.createdBy), revokedBy: grant.revokedBy ? String(grant.revokedBy) : null, revokedAt: grant.revokedAt ?? null,
});
type Base = { identity: JwtPayload | undefined; token: string; branchId: string; scope: GrantScope };

/** Only the current configured manager's active Branch/action choices reach the UI. */
export async function getVerifierManagementCapabilities(input: { identity: JwtPayload | undefined; token: string }) {
  const actorId = input.identity?.userId.toLowerCase();
  const rows = authority().filter(row => row.superAdminUserId === actorId &&
    (row.studentCustody.length > 0 || row.collectorIdentity.length > 0));
  if (!rows.length) return fail('management_authority_unconfigured');
  const branches = await Branch.find({ _id: { $in: rows.map(row => objectId(row.branchId)) }, isActive: true })
    .select('_id name code').read('primary').lean();
  const names = new Map(branches.map(branch => [String(branch._id), { name: branch.name, code: branch.code }]));
  const first = rows.find(row => names.has(row.branchId));
  if (!first) return fail('unavailable');
  const scope = first.studentCustody.length ? 'student_custody' : 'collector_identity';
  await authorized({ ...input, branchId: first.branchId, scope },
    (scope === 'student_custody' ? first.studentCustody : first.collectorIdentity)[0]);
  return { maxValidityDays: maxDays(), branches: rows.filter(row => names.has(row.branchId)).map(row => ({
    id: row.branchId, name: names.get(row.branchId)!.name, code: names.get(row.branchId)!.code,
    categories: [
      ...(row.studentCustody.length ? [{ scope: 'student_custody' as const, actions: row.studentCustody }] : []),
      ...(row.collectorIdentity.length ? [{ scope: 'collector_identity' as const, actions: row.collectorIdentity }] : []),
    ],
  })) };
}

export async function listEligibleVerifierPrincipals(input: Base & { limit?: number; beforeId?: string }) {
  const context = await authorized(input, 'issue');
  const limit = input.limit ?? 25;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) return fail('invalid_identity');
  const before = input.beforeId === undefined ? undefined : objectId(input.beforeId);
  if (input.beforeId !== undefined && !before) return fail('invalid_identity');
  const query = User.find().where('branchId').equals(context.branchId).where('role').equals('principal')
    .where('isActive').equals(true);
  if (before) query.where({ _id: { $lt: before } });
  const principals = await query.select('_id fullName').sort({ _id: -1 }).limit(limit).read('primary').lean();
  return principals.map(principal => ({ id: String(principal._id), name: principal.fullName }));
}

function mutationConflict(error: unknown): never {
  if (error instanceof RequestContractError && error.status === 404) return fail('unavailable');
  if (error instanceof mongoose.Error.VersionError ||
    (error instanceof Error && 'code' in error && [11000, 112].includes(Number(error.code)))) return fail('conflict');
  throw error;
}

export async function issueVerifierGrant(input: Base & { targetUserId: string; requestedDays: number }) {
  const targetId = objectId(input.targetUserId);
  if (!targetId || !Number.isSafeInteger(input.requestedDays) || input.requestedDays < 1 || input.requestedDays > maxDays()) return fail('invalid_identity');
  await authorized(input, 'issue');
  const txn = await mongoose.startSession();
  try { return await txn.withTransaction(async () => {
    const current = await authorized(input, 'issue', txn);
    await fence(txn, String(current.actor._id), String(current.login._id), input.branchId, String(targetId));
    await authorized(input, 'issue', txn);
    const target = await User.findById(targetId).where('role').equals('principal').where('branchId').equals(current.branchId).where('isActive').equals(true).session(txn).read('primary').lean();
    if (!target || String(target._id) === String(current.actor._id)) return fail('unavailable');
    if (await CustodyVerifierGrant.exists({ userId: targetId, branchId: current.branchId, scope: input.scope, status: 'active' }).session(txn)) return fail('conflict');
    const previous = await CustodyVerifierGrant.findOne({ userId: targetId, branchId: current.branchId, scope: input.scope }).sort({ revision: -1 }).session(txn).lean();
    const revision = previous ? previous.revision + 1 : 1;
    if (!Number.isSafeInteger(revision)) return fail('conflict');
    const now = new Date();
    const grant = new CustodyVerifierGrant({ userId: targetId, branchId: current.branchId, scope: input.scope, revision,
      status: 'active', validFrom: now, validUntil: new Date(now.getTime() + input.requestedDays * 86400000), createdBy: current.actor._id,
      history: [{ revision: 1, actorId: current.actor._id, action: 'created', reason: 'Explicit scoped grant issuance', at: now }] });
    grant.$session(txn);
    await persistGrant(grant, txn);
    return dto(grant);
  }); } catch (error) { return mutationConflict(error); } finally { await txn.endSession(); }
}

export async function getVerifierGrant(input: Base & { grantId: string }) {
  await authorized(input, 'read');
  const id = objectId(input.grantId);
  if (!id) return fail('unavailable');
  const grant = await CustodyVerifierGrant.findOne({ _id: id, branchId: input.branchId, scope: input.scope }).select('+history').lean();
  if (!grant) return fail('unavailable');
  return { ...dto(grant), history: grant.history.map(event => ({ revision: event.revision, actorId: String(event.actorId),
    action: event.action, reason: event.reason, at: event.at })) };
}

export async function listVerifierGrants(input: Base & { limit?: number; beforeId?: string }) {
  await authorized(input, 'read');
  const limit = input.limit ?? 25;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) return fail('invalid_identity');
  const before = input.beforeId === undefined ? undefined : objectId(input.beforeId);
  if (input.beforeId !== undefined && !before) return fail('invalid_identity');
  return (await CustodyVerifierGrant.find({ branchId: input.branchId, scope: input.scope,
    ...(before ? { _id: { $lt: before } } : {}) }).sort({ _id: -1 }).limit(limit).lean()).map(dto);
}

export async function revokeVerifierGrant(input: Base & { grantId: string; expectedRevision: number; reason: string }) {
  const grantId = objectId(input.grantId);
  if (!grantId || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1 || typeof input.reason !== 'string' || input.reason.trim().length < 10 || input.reason.length > 500) return fail('invalid_identity');
  await authorized(input, 'revoke');
  const txn = await mongoose.startSession();
  try { return await txn.withTransaction(async () => {
    const current = await authorized(input, 'revoke', txn);
    const grant = await CustodyVerifierGrant.findOne({ _id: grantId, branchId: current.branchId, scope: input.scope }).select('+history').session(txn);
    if (!grant) return fail('unavailable');
    // Revocation is scoped by the persisted grant's Branch, even if its
    // former Principal has since left the Branch or become inactive.
    await fence(txn, String(current.actor._id), String(current.login._id), input.branchId);
    await authorized(input, 'revoke', txn);
    if (grant.status !== 'active' || grant.revision !== input.expectedRevision || grant.history.length >= 100) return fail('conflict');
    const now = new Date();
    grant.status = 'revoked'; grant.revision += 1; grant.revokedBy = current.actor._id; grant.revokedAt = now;
    grant.history.push({ revision: grant.history.length + 1, actorId: current.actor._id, action: 'revoked', reason: input.reason.trim(), at: now });
    await persistGrant(grant, txn);
    return dto(grant);
  }); } catch (error) { return mutationConflict(error); } finally { await txn.endSession(); }
}
