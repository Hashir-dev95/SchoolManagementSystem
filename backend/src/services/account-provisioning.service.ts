import mongoose from 'mongoose';
import User from '../models/user';
import Branch from '../models/branch';
import Session from '../models/session';
import {PERMISSIONS} from '../constants/permissions';
import {ROLE_PERMISSIONS} from '../constants/rolePermissions';
import {createUser} from './auth.service';
import {verifyAccessToken} from './jwt.service';
import {accountProvisioningBody} from './teacher-provisioning.service';
import {enumField, objectIdField, RequestContractError} from '../utils/request-validation';

export type ProvisionedAccountRole = 'parent' | 'finance';
const permission = (role: ProvisionedAccountRole) => role === 'parent'
  ? PERMISSIONS.PARENT_ACCOUNTS_PROVISION : PERMISSIONS.FINANCE_ACCOUNTS_PROVISION;
const idPattern = /^[a-fA-F0-9]{24}$/;

// Finance logins carry existing financial permissions. Only deployment-approved
// administrator/Branch pairs may assign that role. Invalid configuration denies all.
const financeGrants = (): Array<{userId: string; branchId: string}> => {
  const raw = process.env.FINANCE_ACCOUNT_PROVISIONERS_JSON;
  if (!raw || raw.length > 64000) return [];
  try {
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows) || rows.length > 500) return [];
    const result: Array<{userId: string; branchId: string}> = [];
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Object.keys(row).sort().join(',') !== 'branchId,userId' ||
        typeof row.userId !== 'string' || !idPattern.test(row.userId) ||
        typeof row.branchId !== 'string' || !idPattern.test(row.branchId)) return [];
      result.push({userId: row.userId.toLowerCase(), branchId: row.branchId.toLowerCase()});
    }
    return new Set(result.map(row => `${row.userId}:${row.branchId}`)).size === result.length ? result : [];
  } catch { return []; }
};

const requireProvisioner = async (actorId: string, token: string, role: ProvisionedAccountRole, tx?: mongoose.ClientSession) => {
  const decoded = verifyAccessToken(token);
  if (decoded.userId !== actorId || decoded.role !== 'super_admin' ||
    !ROLE_PERMISSIONS.super_admin.includes(permission(role))) {
    throw new RequestContractError(403, 'Account provisioning is unavailable');
  }
  const actor = new mongoose.Types.ObjectId(objectIdField(actorId, 'actor ID'));
  if (tx) {
    const login = await Session.collection.updateOne({token, userId: actor, role: 'super_admin', isRevoked: false}, {$inc: {__v: 1}}, {session: tx});
    if (!login.matchedCount) throw new RequestContractError(401, 'Session is unavailable');
    const user = await User.collection.updateOne({_id: actor, role: 'super_admin', isActive: true, branchId: null}, {$inc: {__v: 1}}, {session: tx});
    if (!user.matchedCount) throw new RequestContractError(403, 'Global Super Admin authority is unavailable');
  } else {
    const [login, user] = await Promise.all([
      Session.exists({token, userId: actor, role: 'super_admin', isRevoked: false}).read('primary'),
      User.exists({_id: actor, role: 'super_admin', isActive: true, branchId: null}).read('primary'),
    ]);
    if (!login) throw new RequestContractError(401, 'Session is unavailable');
    if (!user) throw new RequestContractError(403, 'Global Super Admin authority is unavailable');
  }
};

export const provisionedRole = (value: unknown) => enumField(value, 'account role', ['parent', 'finance'] as const);

export async function provisioningBranches(actorId: string, token: string, role: ProvisionedAccountRole) {
  await requireProvisioner(actorId, token, role);
  const grants = role === 'finance' ? financeGrants().filter(row => row.userId === actorId.toLowerCase()) : null;
  if (grants && !grants.length) throw new RequestContractError(403, 'Finance account provisioning requires an approved Branch grant');
  const branches = await Branch.find({isActive: true, ...(grants ? {_id: {$in: grants.map(row => row.branchId)}} : {})})
    .select('_id name code').sort({name: 1}).read('primary').lean();
  return branches.map(branch => ({id: String(branch._id), name: branch.name, code: branch.code}));
}

export async function provisionAccount(actorId: string, token: string, role: ProvisionedAccountRole, input: unknown) {
  const body = accountProvisioningBody(input);
  await requireProvisioner(actorId, token, role);
  const tx = await mongoose.startSession();
  try {
    return await tx.withTransaction(async () => {
      await requireProvisioner(actorId, token, role, tx);
      if (role === 'finance' && !financeGrants().some(row => row.userId === actorId.toLowerCase() && row.branchId === body.branchId))
        throw new RequestContractError(403, 'Finance account provisioning requires an approved Branch grant');
      const branch = await Branch.collection.updateOne({_id: new mongoose.Types.ObjectId(body.branchId), isActive: true}, {$inc: {__v: 1}}, {session: tx});
      if (!branch.matchedCount) throw new RequestContractError(404, 'Active branch is unavailable');
      const user = await createUser({...body, role}, {session: tx});
      // A Parent login deliberately creates no ParentStudentLink or verification.
      return {id: String(user._id), fullName: user.fullName, email: user.email, role,
        branchId: String(user.branchId), isActive: user.isActive, createdAt: user.createdAt};
    }, {readConcern: {level: 'snapshot'}, writeConcern: {w: 'majority'}});
  } catch (error) {
    if ((error as {code?: number}).code === 11000 || (error instanceof Error && error.message === 'User with this email already exists'))
      throw new RequestContractError(409, 'A user with this email already exists');
    throw error;
  } finally { await tx.endSession(); }
}
