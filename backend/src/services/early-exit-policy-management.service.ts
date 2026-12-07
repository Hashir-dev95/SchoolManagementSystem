import mongoose, { Types, type ClientSession, type Document } from 'mongoose';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { verifyAccessToken, type JwtPayload } from './jwt.service';
import { communicationFence } from './teacher-communication-access.service';
import User from '../models/user';
import Session from '../models/session';
import Branch from '../models/branch';
import { EarlyExitPolicyRevision } from '../models/earlyExitPolicyRevision';
import { RequestContractError } from '../utils/request-validation';

type Action = 'prepare' | 'read' | 'approve' | 'activate';
type Authority = { userId: string; branchId: string; actions: Action[] };
type Actor = { identity: JwtPayload | undefined; token: string; branchId: string };
type Configuration = Readonly<{
  separationOfDuties: 'required';
  authority: 'administrative_only';
}>;
type Binding = {
  branchId: string;
  policyId: string;
  revision: number;
  configurationDigest: string;
  approvalReference: string;
  state: 'active' | 'withdrawn';
};
type PolicyStatus = 'draft' | 'pending_approval' | 'approved' | 'active' | 'withdrawn';
type PolicyDTO = {
  id: string;
  branchId: string;
  policyId: string;
  revision: number;
  scope: 'early_exit_administrative_decisions';
  status: PolicyStatus;
  configuration: Configuration | null;
  configurationDigest: string;
  createdBy: string;
  approvedBy: string | null;
  approvedAt: Date | null;
  activatedBy: string | null;
  activatedAt: Date | null;
  schoolAuthorizationBindingAvailable: boolean;
};

export class EarlyExitPolicyError extends Error {
  constructor(readonly code: 'invalid' | 'actor' | 'session' | 'authority' | 'unavailable' | 'conflict' | 'self_approval' | 'school_authorization') { super(code); }
}
const fail = (code: EarlyExitPolicyError['code']): never => { throw new EarlyExitPolicyError(code); };
function isPolicyStatus(value: unknown): value is PolicyStatus {
  return value === 'draft' || value === 'pending_approval' || value === 'approved' || value === 'active' || value === 'withdrawn';
}
const objectId = (value: unknown) => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value) ? new Types.ObjectId(value) : null;
const digest = (value: Configuration) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function parseEarlyExitPolicyConfiguration(raw: unknown): Configuration | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (Object.keys(value).sort().join(',') !== 'authority,separationOfDuties') return null;
  if (value.separationOfDuties !== 'required' || value.authority !== 'administrative_only') return null;
  return Object.freeze({ separationOfDuties: 'required', authority: 'administrative_only' });
}

function authorities(): Authority[] {
  const raw = process.env.EARLY_EXIT_POLICY_MANAGEMENT_JSON;
  if (!raw || raw.length > 32000) return [];
  try {
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows) || rows.length > 500) return [];
    const result: Authority[] = [];
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return [];
      const value = row as Record<string, unknown>;
      if (Object.keys(value).sort().join(',') !== 'actions,branchId,userId' ||
        !objectId(value.userId) || !objectId(value.branchId) || !Array.isArray(value.actions) || !value.actions.length ||
        value.actions.some(action => !['prepare', 'read', 'approve', 'activate'].includes(String(action))) ||
        new Set(value.actions).size !== value.actions.length) return [];
      result.push({ userId: String(value.userId).toLowerCase(), branchId: String(value.branchId).toLowerCase(), actions: value.actions as Action[] });
    }
    if (new Set(result.map(row => `${row.userId}:${row.branchId}`)).size !== result.length) return [];
    return result;
  } catch { return []; }
}

function trustedBindings(): Binding[] | null {
  const raw = process.env.EARLY_EXIT_SCHOOL_AUTHORIZATION_BINDINGS_JSON;
  if (!raw || raw.length > 32000) return [];
  try {
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows) || rows.length > 500) return null;
    const result: Binding[] = [];
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
      const value = row as Record<string, unknown>;
      if (Object.keys(value).sort().join(',') !== 'approvalReference,branchId,configurationDigest,policyId,revision,state' ||
        !objectId(value.branchId) || !objectId(value.policyId) || !Number.isSafeInteger(value.revision) || Number(value.revision) < 1 ||
        typeof value.configurationDigest !== 'string' || !/^[a-f\d]{64}$/.test(value.configurationDigest) ||
        typeof value.approvalReference !== 'string' || value.approvalReference.trim().length < 5 || value.approvalReference.length > 200 ||
        !['active', 'withdrawn'].includes(String(value.state))) return null;
      result.push({ branchId: String(value.branchId).toLowerCase(), policyId: String(value.policyId).toLowerCase(), revision: Number(value.revision), configurationDigest: value.configurationDigest, approvalReference: value.approvalReference.trim(), state: value.state as Binding['state'] });
    }
    if (new Set(result.map(row => `${row.branchId}:${row.policyId}:${row.revision}`)).size !== result.length) return null;
    return result;
  } catch { return null; }
}

function matchedBinding(row: { branchId: unknown; policyId: unknown; revision: number; configurationDigest: string }): Binding | null {
  const rows = trustedBindings();
  if (!rows) return null;
  return rows.find(binding => binding.branchId === String(row.branchId).toLowerCase() &&
    binding.policyId === String(row.policyId).toLowerCase() && binding.revision === row.revision &&
    binding.configurationDigest === row.configurationDigest && binding.state === 'active') ?? null;
}

async function authorize(actor: Actor, action: Action, tx?: ClientSession) {
  const branchId = objectId(actor.branchId);
  let claims: JwtPayload;
  try { claims = verifyAccessToken(actor.token); } catch { return fail('session'); }
  if (!branchId || !actor.identity || claims.userId !== actor.identity.userId || claims.role !== actor.identity.role) return fail('session');
  const user = await User.findById(claims.userId).session(tx ?? null).read('primary').lean();
  const login = await Session.findOne({ token: actor.token }).session(tx ?? null).read('primary').lean();
  const branch = await Branch.findById(branchId).session(tx ?? null).read('primary').lean();
  if (!user?.isActive || user.role !== 'super_admin' || user.branchId) return fail('actor');
  if (!login || login.isRevoked || String(login.userId) !== claims.userId || login.role !== user.role) return fail('session');
  if (!branch?.isActive) return fail('unavailable');
  if (!authorities().some(row => row.userId === claims.userId.toLowerCase() && row.branchId === branchId.toHexString() && row.actions.includes(action))) return fail('authority');
  return { user, login, branchId };
}

type Permit = { doc: Document; session: ClientSession; consumed: boolean };
const permits = new AsyncLocalStorage<Permit>();
export function consumeEarlyExitPolicyWritePermit(doc: Document, session: ClientSession | null) {
  const permit = permits.getStore();
  if (!permit || permit.consumed || permit.doc !== doc || permit.session !== session || (doc.constructor as { modelName?: string }).modelName !== 'EarlyExitPolicyRevision') return false;
  permit.consumed = true;
  return true;
}
async function save(doc: InstanceType<typeof EarlyExitPolicyRevision>, tx: ClientSession) {
  if (!tx.inTransaction() || doc.$session() !== tx) fail('conflict');
  return permits.run({ doc, session: tx, consumed: false }, () => doc.save({ session: tx }));
}
async function fence(tx: ClientSession, context: Awaited<ReturnType<typeof authorize>>) {
  for (const [collection, id] of [[User.collection.name, String(context.user._id)], [Branch.collection.name, String(context.branchId)]])
    await communicationFence(tx, collection, id);
  const result = await Session.collection.updateOne({ _id: context.login._id, isRevoked: false }, { $inc: { __v: 1 } }, { session: tx });
  if (!result.matchedCount) fail('session');
}
async function transact<T>(work: (tx: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => work(session), { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } catch (error) {
    if (error instanceof mongoose.Error.VersionError || (error && typeof error === 'object' && 'code' in error && [11000, 112].includes(Number((error as { code: unknown }).code)))) fail('conflict');
    throw error;
  } finally { await session.endSession(); }
}
function dto(row: Record<string, unknown>): PolicyDTO {
  const status: PolicyStatus = isPolicyStatus(row.status) ? row.status : fail('unavailable');
  const bindingTarget = {
    branchId: row.branchId,
    policyId: row.policyId,
    revision: Number(row.revision),
    configurationDigest: String(row.configurationDigest ?? ''),
  };
  return {
    id: String(row._id), branchId: String(row.branchId), policyId: String(row.policyId), revision: Number(row.revision),
    scope: 'early_exit_administrative_decisions', status, configuration: parseEarlyExitPolicyConfiguration(row.configuration),
    configurationDigest: String(row.configurationDigest ?? ''), createdBy: String(row.createdBy),
    approvedBy: row.approvedBy ? String(row.approvedBy) : null, approvedAt: row.approvedAt instanceof Date ? row.approvedAt : null,
    activatedBy: row.activatedBy ? String(row.activatedBy) : null, activatedAt: row.activatedAt instanceof Date ? row.activatedAt : null,
    schoolAuthorizationBindingAvailable: !!matchedBinding(bindingTarget),
  };
}

export async function prepareEarlyExitPolicy(actor: Actor, input: { configuration: unknown; reason: string }) {
  const configuration = parseEarlyExitPolicyConfiguration(input.configuration);
  if (!configuration || typeof input.reason !== 'string' || input.reason.trim().length < 10 || input.reason.length > 500) throw new EarlyExitPolicyError('invalid');
  await authorize(actor, 'prepare');
  return transact(async tx => {
    const context = await authorize(actor, 'prepare', tx);
    await fence(tx, context);
    const prior = await EarlyExitPolicyRevision.findOne({ branchId: context.branchId }).sort({ revision: -1 }).session(tx).lean();
    const at = new Date();
    const doc = new EarlyExitPolicyRevision({ branchId: context.branchId, policyId: new Types.ObjectId(), revision: (prior?.revision ?? 0) + 1, schemaVersion: 1, scope: 'early_exit_administrative_decisions', status: 'draft', configuration, configurationDigest: digest(configuration), createdBy: context.user._id, history: [{ revision: 1, actorId: context.user._id, action: 'draft_created', reason: input.reason.trim(), at }] });
    doc.$session(tx);
    await save(doc, tx);
    return dto(doc.toObject() as unknown as Record<string, unknown>);
  });
}

export type EarlyExitPolicyAction = 'submit' | 'withdraw' | 'approve' | 'activate';
export async function decideEarlyExitPolicy(actor: Actor, input: { policyId: string; expectedRevision: number; action: EarlyExitPolicyAction; reason: string }) {
  const policyId = objectId(input.policyId);
  if (!policyId || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1 || typeof input.reason !== 'string' || input.reason.trim().length < 10 || input.reason.length > 500) fail('invalid');
  const permission: Action = input.action === 'submit' || input.action === 'withdraw' ? 'prepare' : input.action;
  await authorize(actor, permission);
  return transact(async tx => {
    const context = await authorize(actor, permission, tx);
    const doc = await EarlyExitPolicyRevision.findOne({ _id: policyId, branchId: context.branchId }).select('+history +schoolApprovalReference').session(tx);
    if (!doc) throw new EarlyExitPolicyError('unavailable');
    await fence(tx, context);
    await authorize(actor, permission, tx);
    if (doc.revision !== input.expectedRevision || doc.history.length >= 100) fail('conflict');
    const at = new Date();
    if (input.action === 'submit') {
      if (doc.status !== 'draft') fail('conflict');
      doc.status = 'pending_approval';
      doc.history.push({ revision: doc.history.length + 1, actorId: context.user._id, action: 'submitted_for_approval', reason: input.reason.trim(), at });
    } else if (input.action === 'withdraw') {
      if (!['draft', 'pending_approval', 'approved', 'active'].includes(doc.status)) fail('conflict');
      doc.status = 'withdrawn';
      doc.history.push({ revision: doc.history.length + 1, actorId: context.user._id, action: 'withdrawn', reason: input.reason.trim(), at });
    } else if (input.action === 'approve') {
      if (doc.status !== 'pending_approval') throw new EarlyExitPolicyError('conflict');
      if (String(doc.createdBy) === String(context.user._id)) throw new EarlyExitPolicyError('self_approval');
      const binding = matchedBinding(doc);
      if (!binding) throw new EarlyExitPolicyError('school_authorization');
      doc.status = 'approved'; doc.approvedBy = context.user._id; doc.approvedAt = at; doc.schoolApprovalReference = binding.approvalReference;
      doc.history.push({ revision: doc.history.length + 1, actorId: context.user._id, action: 'approved', reason: input.reason.trim(), at });
    } else {
      if (doc.status !== 'approved') fail('conflict');
      if (String(doc.approvedBy) === String(context.user._id)) fail('self_approval');
      if (!matchedBinding(doc)) throw new EarlyExitPolicyError('school_authorization');
      const current = await EarlyExitPolicyRevision.findOne({ branchId: context.branchId, status: 'active' }).session(tx).lean();
      if (current) fail('conflict');
      doc.status = 'active'; doc.activatedBy = context.user._id; doc.activatedAt = at;
      doc.history.push({ revision: doc.history.length + 1, actorId: context.user._id, action: 'activated', reason: input.reason.trim(), at });
    }
    await save(doc, tx);
    return dto(doc.toObject() as unknown as Record<string, unknown>);
  });
}

export async function listEarlyExitPolicies(actor: Actor) {
  const context = await authorize(actor, 'read');
  return (await EarlyExitPolicyRevision.find({ branchId: context.branchId }).sort({ revision: -1 }).limit(100).lean()).map(row => dto(row as unknown as Record<string, unknown>));
}
export async function getEarlyExitPolicy(actor: Actor, policyId: string) {
  const context = await authorize(actor, 'read'); const id = objectId(policyId); if (!id) fail('unavailable');
  const row = await EarlyExitPolicyRevision.findOne({ _id: id, branchId: context.branchId }).select('+history').lean();
  if (!row) throw new EarlyExitPolicyError('unavailable');
  return { ...dto(row as unknown as Record<string, unknown>), history: row.history };
}
export async function getEarlyExitPolicyCapabilities(actor: Pick<Actor, 'identity' | 'token'>) {
  const userId = actor.identity?.userId.toLowerCase();
  const rows = authorities().filter(row => row.userId === userId);
  const branchIds = rows.map(row => objectId(row.branchId)).filter((value): value is Types.ObjectId => !!value);
  const branches = await Branch.find({ _id: { $in: branchIds }, isActive: true }).select('_id name code').read('primary').lean();
  const permitted = [];
  for (const row of rows) {
    const branch = branches.find(item => String(item._id).toLowerCase() === row.branchId);
    if (!branch || !row.actions.length) continue;
    try { await authorize({ ...actor, branchId: row.branchId }, row.actions[0]!); } catch { continue; }
    permitted.push({ id: row.branchId, name: branch.name, code: branch.code, actions: row.actions });
  }
  if (!permitted.length) fail('authority');
  return { branches: permitted };
}

/** Transactional decision-time gate. Its Branch fence serializes policy withdrawal
 * against Early Exit approval; it never grants physical-release authority. */
export async function requireActiveEarlyExitPolicy(branchId: string, tx: ClientSession) {
  const id = objectId(branchId); if (!id) throw new RequestContractError(403, 'Early Exit approval is unavailable pending independently verified school policy');
  const candidate = await EarlyExitPolicyRevision.findOne({ branchId: id, status: 'active' }).session(tx).lean();
  if (!candidate) throw new RequestContractError(403, 'Early Exit approval is unavailable pending independently verified school policy');
  await communicationFence(tx, Branch.collection.name, String(id));
  const row = await EarlyExitPolicyRevision.findOne({ _id: candidate._id, branchId: id, status: 'active' }).select('+schoolApprovalReference').session(tx).lean();
  if (!row) throw new RequestContractError(409, 'Early Exit policy changed; refresh and retry');
  const binding = matchedBinding(row);
  if (row.scope !== 'early_exit_administrative_decisions' || !parseEarlyExitPolicyConfiguration(row.configuration) || row.configurationDigest !== digest(row.configuration as Configuration) || !row.approvedBy || !row.activatedBy || String(row.approvedBy) === String(row.activatedBy) || !binding || row.schoolApprovalReference !== binding.approvalReference)
    throw new RequestContractError(403, 'Early Exit approval is unavailable pending independently verified school policy');
  return { policyId: String(row.policyId), policyRevisionId: String(row._id), revision: row.revision, configurationDigest: row.configurationDigest };
}

export async function earlyExitPolicyState(branchId: string, tx?: ClientSession): Promise<'active' | 'unconfigured' | 'unavailable'> {
  const id = objectId(branchId);
  if (!id) return 'unavailable';
  const row = await EarlyExitPolicyRevision.findOne({ branchId: id, status: 'active' }).select('+schoolApprovalReference').session(tx ?? null).lean();
  if (!row) return 'unconfigured';
  const configuration = parseEarlyExitPolicyConfiguration(row.configuration);
  const binding = matchedBinding(row);
  if (row.scope !== 'early_exit_administrative_decisions' || !configuration || row.configurationDigest !== digest(configuration) || !row.approvedBy || !row.activatedBy || String(row.approvedBy) === String(row.activatedBy) || !binding || row.schoolApprovalReference !== binding.approvalReference) return 'unavailable';
  return 'active';
}
