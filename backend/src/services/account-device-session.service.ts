import mongoose, {Types} from 'mongoose';
import type {JwtPayload} from './jwt.service';
import User from '../models/user';
import Session from '../models/session';
import {objectIdField, RequestContractError} from '../utils/request-validation';

type SafeSession = {
  sessionId: string;
  label: 'School app session';
  createdAt: string;
  current: boolean;
  revoked: boolean;
  revokedAt: string | null;
};

const currentActor = async (identity: JwtPayload | undefined, tx?: mongoose.ClientSession) => {
  if (!identity) throw new RequestContractError(401, 'Authentication required');
  const userId = objectIdField(identity.userId, 'authenticated user ID');
  const user = await User.findById(userId)
    .session(tx ?? null)
    .read('primary')
    .select('_id role isActive')
    .lean();
  if (!user || !user.isActive || user.role !== identity.role) {
    throw new RequestContractError(401, 'User account is unavailable or authorization has changed');
  }
  return {userId, role: user.role};
};

const requireCurrentSession = async (
  userId: string,
  role: string,
  token: string,
  tx?: mongoose.ClientSession,
) => {
  const current = await Session.findOne({userId, role, token, isRevoked: false})
    .session(tx ?? null)
    .read('primary')
    .lean();
  if (!current) throw new RequestContractError(401, 'Session is unavailable');
  return current;
};

const dto = (row: { _id: Types.ObjectId; token: string; createdAt: Date; isRevoked: boolean; revokedAt?: Date }, currentToken: string): SafeSession => ({
  sessionId: String(row._id),
  label: 'School app session',
  createdAt: row.createdAt.toISOString(),
  current: row.token === currentToken,
  revoked: row.isRevoked,
  revokedAt: row.revokedAt?.toISOString() ?? null,
});

export const listOwnDeviceSessions = async (
  identity: JwtPayload | undefined,
  currentToken: string,
) => {
  const actor = await currentActor(identity);
  await requireCurrentSession(actor.userId, actor.role, currentToken);
  const rows = await Session.find({userId: actor.userId, role: actor.role})
    .sort({createdAt: -1, _id: -1})
    .read('primary');
  return {
    items: rows.map(row => dto(row, currentToken)),
    total: rows.length,
    currentSessionPolicy: 'sign_out_only' as const,
  };
};

export const revokeOwnDeviceSession = async (
  identity: JwtPayload | undefined,
  currentToken: string,
  rawSessionId: unknown,
) => {
  const sessionId = objectIdField(rawSessionId, 'session ID');
  const tx = await mongoose.startSession();
  let result: SafeSession | undefined;
  try {
    await tx.withTransaction(async () => {
      const actor = await currentActor(identity, tx);
      const current = await requireCurrentSession(actor.userId, actor.role, currentToken, tx);
      const target = await Session.findOne({
        _id: sessionId,
        userId: actor.userId,
        role: actor.role,
      }).session(tx).read('primary');
      if (!target) throw new RequestContractError(404, 'Session is unavailable');
      if (String(target._id) === String(current._id) || target.token === currentToken) {
        throw new RequestContractError(409, 'Use sign out to revoke the current session');
      }
      if (target.isRevoked) {
        result = dto(target, currentToken);
        return;
      }
      const updated = await Session.findOneAndUpdate(
        {_id: target._id, userId: actor.userId, role: actor.role, isRevoked: false},
        {$set: {isRevoked: true, revokedAt: new Date(), revokedBy: new Types.ObjectId(actor.userId)}},
        {returnDocument: 'after', runValidators: true, session: tx},
      );
      if (!updated) {
        const latest = await Session.findOne({_id: target._id, userId: actor.userId, role: actor.role})
          .session(tx)
          .read('primary');
        if (!latest) throw new RequestContractError(404, 'Session is unavailable');
        if (!latest.isRevoked) throw new RequestContractError(409, 'Session changed; refresh and retry');
        result = dto(latest, currentToken);
        return;
      }
      result = dto(updated, currentToken);
    });
    if (!result) throw new RequestContractError(409, 'Session changed; refresh and retry');
    return result;
  } finally {
    await tx.endSession();
  }
};
