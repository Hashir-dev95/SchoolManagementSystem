import mongoose from 'mongoose';

import Branch from '../models/branch';
import User, {USER_ROLES, IUser} from '../models/user';
import {hashPassword} from '../utils/password';
import type {JwtPayload} from './jwt.service';
import {RequestContractError, objectIdField} from '../utils/request-validation';

export interface PrincipalDirectoryQuery {
  branchId?: unknown;
  search?: unknown;
  status?: unknown;
  beforeId?: unknown;
}

export interface PrincipalDirectoryPage {
  principals: Array<{
    id: string;
    fullName: string;
    email: string;
    phone?: string;
    branchId: string;
    isActive: boolean;
    createdAt: string;
  }>;
  nextBeforeId: string | null;
}

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const listBranchPrincipals = async (
  identity: JwtPayload | undefined,
  input: PrincipalDirectoryQuery,
): Promise<PrincipalDirectoryPage> => {
  if (!identity || identity.role !== USER_ROLES.SUPER_ADMIN)
    throw new RequestContractError(403, 'Principal directory access is unavailable');

  const actor = await User.findById(identity.userId)
    .select('_id role branchId isActive')
    .read('primary')
    .lean();
  if (!actor?.isActive || actor.role !== USER_ROLES.SUPER_ADMIN || actor.branchId)
    throw new RequestContractError(403, 'Global Super Admin authority is required');

  const branchId = objectIdField(input.branchId, 'branchId');
  const branch = await Branch.findById(branchId).select('_id').read('primary').lean();
  if (!branch) throw new RequestContractError(404, 'Branch is unavailable');

  let search: string | undefined;
  if (input.search !== undefined) {
    if (typeof input.search !== 'string' || input.search.length > 100)
      throw new RequestContractError(400, 'Invalid Principal search');
    search = input.search.trim();
  }
  if (input.status !== undefined && (typeof input.status !== 'string' || !['all', 'active', 'inactive'].includes(input.status)))
    throw new RequestContractError(400, 'Invalid Principal status filter');

  const beforeId = input.beforeId === undefined
    ? undefined
    : objectIdField(input.beforeId, 'beforeId');
  const filter: Record<string, unknown> = {
    branchId,
    role: USER_ROLES.PRINCIPAL,
    ...(input.status === 'active' ? {isActive: true} : {}),
    ...(input.status === 'inactive' ? {isActive: false} : {}),
    ...(beforeId ? {_id: {$lt: beforeId}} : {}),
    ...(search ? {$or: [
      {fullName: {$regex: escapeRegex(search), $options: 'i'}},
      {email: {$regex: escapeRegex(search), $options: 'i'}},
    ]} : {}),
  };
  const rows = await User.find(filter)
    .select('_id fullName email phone branchId isActive createdAt')
    .sort({_id: -1})
    .limit(51)
    .read('primary')
    .lean();
  const hasMore = rows.length > 50;
  const page = rows.slice(0, 50);
  return {
    principals: page.map(row => ({
      id: String(row._id),
      fullName: row.fullName,
      email: row.email,
      ...(row.phone ? {phone: row.phone} : {}),
      branchId: String(row.branchId),
      isActive: row.isActive,
      createdAt: row.createdAt.toISOString(),
    })),
    nextBeforeId: hasMore ? String(page[page.length - 1]._id) : null,
  };
};

export interface CreatePrincipalInput {
  fullName: string;
  email: string;
  phone?: string;
  password: string;
  branchId: string;
}

export const createPrincipal = async (
  data: CreatePrincipalInput,
): Promise<IUser> => {
  const fullName = data.fullName.trim();
  const email = data.email.trim().toLowerCase();
  const branchId = data.branchId.trim();

  if (!fullName || !email || !data.password || !branchId) {
    throw new Error(
      'Full name, email, password and branch are required',
    );
  }

  if (!mongoose.isValidObjectId(branchId)) {
    throw new Error('Invalid branch ID');
  }

  const existingUser = await User.findOne({email});

  if (existingUser) {
    throw new Error('User with this email already exists');
  }

  const branch = await Branch.findById(branchId).select(
    '_id name code isActive',
  );

  if (!branch) {
    throw new Error('Assigned branch not found');
  }

  if (!branch.isActive) {
    throw new Error('Assigned branch is inactive');
  }

  const hashedPassword = await hashPassword(data.password);

  const principal = new User({
    fullName,
    email,
    phone: data.phone?.trim(),
    password: hashedPassword,
    role: USER_ROLES.PRINCIPAL,
    branchId: branch._id,
    isActive: true,
  });

  await principal.save();

  return principal;
};
