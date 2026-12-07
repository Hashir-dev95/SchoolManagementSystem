import {publishGateNotification} from './gate-notification.service';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { type ClientSession, type Document } from 'mongoose';
import { GateEvent } from '../models/gateEvent';
import { GateStaffAssignment } from '../models/gateFoundation';
import Student from '../models/student';
import User from '../models/user';
import { StudentEnrollment } from '../models/studentEnrollment';
import {
  currentIdentity,
  withGateAssignmentContext,
  gateUnavailable,
} from './gate-authority.service';
import { resolveStudentReadScope } from './student-self-scope.service';
import { withParentApplicationWriteAuthority } from './parent-application-access.service';
import { withPrincipalWriteAuthority } from './principal-write-access.service';
import { communicationFence } from './teacher-communication-access.service';
import { ROLE_PERMISSIONS } from '../constants/rolePermissions';
import { PERMISSIONS } from '../constants/permissions';
import type { JwtPayload } from './jwt.service';
import {
  objectBody,
  objectIdField,
  textField,
  enumField,
  RequestContractError,
} from '../utils/request-validation';
const permits = new AsyncLocalStorage<{
  doc: Document;
  tx: ClientSession;
  used: boolean;
}>();
export function consumeGateEventPermit(
  doc: Document,
  tx: ClientSession | null,
) {
  const permit = permits.getStore();
  if (
    !permit ||
    permit.used ||
    permit.doc !== doc ||
    permit.tx !== tx ||
    !tx?.inTransaction()
  )
    return false;
  permit.used = true;
  return true;
}
async function subject(studentId: string, branchId: string, tx: ClientSession) {
  const student = await Student.findOne({ isActive: true })
    .where('_id')
    .equals(studentId)
    .where('branchId')
    .equals(branchId)
    .session(tx)
    .lean();
  if (!student) throw gateUnavailable();
  const scope = await resolveStudentReadScope(
    String(student.userId),
    branchId,
    tx,
  );
  for (const [collection, id] of [
    [Student.collection.name, String(student._id)],
    [User.collection.name, String(scope.actor._id)],
    [StudentEnrollment.collection.name, String(scope.enrollment._id)],
  ])
    await communicationFence(tx, collection, id);
  return scope;
}
function duty(context: { assignment: { duties: string[] } }) {
  if (
    !context.assignment.duties.includes('entry_record') ||
    !ROLE_PERMISSIONS.gate_staff.includes(PERMISSIONS.GATE_ENTRY_RECORD)
  )
    throw new RequestContractError(403, 'Entry observations unavailable');
}
const dto = (row: InstanceType<typeof GateEvent>) => ({
  id: String(row._id),
  studentId: String(row.studentId),
  enrollmentId: String(row.enrollmentId),
  type: row.type,
  recordedAt: row.recordedAt,
  correctsEventId: row.correctsEventId ? String(row.correctsEventId) : null,
});
export async function recordGateEvent(
  identity: JwtPayload | undefined,
  token: string,
  gateId: unknown,
  assignmentId: unknown,
  raw: unknown,
) {
  const body = objectBody(raw, [
    'studentId',
    'enrollmentId',
    'type',
    'clientOperationId',
    'correctsEventId',
    'reason',
  ]);
  const studentId = objectIdField(body.studentId, 'Student'),
    enrollmentId = objectIdField(body.enrollmentId, 'enrollment'),
    type = enumField(body.type, 'event type', [
      'entry_observed',
      'entry_retracted',
    ] as const),
    operationId = textField(body.clientOperationId, 'operation', 100, 1);
  const correctsEventId =
      type === 'entry_retracted'
        ? objectIdField(body.correctsEventId, 'original event')
        : undefined,
    reason =
      type === 'entry_retracted'
        ? textField(body.reason, 'correction reason', 500, 10)
        : undefined;
  if (
    type === 'entry_observed' &&
    (body.correctsEventId !== undefined || body.reason !== undefined)
  )
    throw new RequestContractError(400, 'Unsupported observation fields');
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify([
        gateId,
        assignmentId,
        studentId,
        enrollmentId,
        type,
        correctsEventId,
        reason,
      ]),
    )
    .digest('hex');
  return withGateAssignmentContext(
    identity,
    token,
    gateId,
    assignmentId,
    async (tx, context) => {
      duty(context);
      const branchId = String(context.actor.branchId),
        scope = await subject(studentId, branchId, tx);
      if (String(scope.enrollment._id) !== enrollmentId)
        throw gateUnavailable();
      const prior = await GateEvent.findOne({
        operatorId: context.actor._id,
        clientOperationId: operationId,
      })
        .select('+fingerprint')
        .session(tx);
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new RequestContractError(
            409,
            'Operation conflicts with an earlier observation',
          );
        return dto(prior);
      }
      if (correctsEventId) {
        const original = await GateEvent.findOne({
          _id: correctsEventId,
          branchId,
          studentId,
          enrollmentId,
          gateId: context.gate._id,
          operatorId: context.actor._id,
          type: 'entry_observed',
        }).session(tx);
        if (!original) throw gateUnavailable();
        if (await GateEvent.exists({ correctsEventId }).session(tx))
          throw new RequestContractError(409, 'Observation already corrected');
      }
      const row = new GateEvent({
        branchId,
        studentId,
        enrollmentId,
        gateId: context.gate._id,
        assignmentId: context.assignment._id,
        operatorId: context.actor._id,
        type,
        recordedAt: new Date(),
        correctsEventId,
        reason,
        clientOperationId: operationId,
        fingerprint,
      });
      row.$session(tx);
      await permits.run({ doc: row, tx, used: false }, () =>
        row.save({ session: tx }),
      );
      await publishGateNotification(row,tx);
      await subject(studentId, branchId, tx);
      duty(context);
      return dto(row);
    },
  );
}
async function history(
  branchId: string,
  studentId: string,
  enrollmentId: string,
  tx: ClientSession,
) {
  const rows = await GateEvent.find({ branchId, studentId, enrollmentId })
    .sort({ recordedAt: -1, _id: -1 })
    .limit(100)
    .session(tx);
  const corrections = await GateEvent.find({
    branchId,
    studentId,
    enrollmentId,
    type: 'entry_retracted',
  })
    .select('correctsEventId')
    .session(tx)
    .lean();
  const last = await GateEvent.findOne({
    branchId,
    studentId,
    enrollmentId,
    type: 'entry_observed',
    _id: { $nin: corrections.map(row => row.correctsEventId) },
  })
    .sort({ recordedAt: -1, _id: -1 })
    .session(tx);
  return {
    items: rows.map(dto),
    lastConfirmedEvent: last ? dto(last) : null,
    historyLimit: 100,
    physicalReleaseAllowed: false,
  };
}
export async function readParentGateEvents(
  identity: JwtPayload | undefined,
  token: string,
  student: string,
) {
  return withParentApplicationWriteAuthority(
    identity,
    token,
    student,
    async (tx, access) =>
      history(
        access.provenance.branchId,
        student,
        access.provenance.enrollmentId,
        tx,
      ),
  );
}
export async function gateWorkspace(
  identity: JwtPayload | undefined,
  token: string,
  gate?: unknown,
  assignment?: unknown,
) {
  const account = await currentIdentity(identity, token);
  if (account.actor.role !== 'gate_staff')
    throw new RequestContractError(403, 'Gate scope required');
  if (!gate && !assignment) {
    const now = new Date(),
      candidates = await GateStaffAssignment.find({
        status: 'active',
        validFrom: { $lte: now },
        validUntil: { $gt: now },
      })
        .where('operatorId')
        .equals(account.actor._id)
        .where('branchId')
        .equals(account.actor.branchId)
        .limit(50)
        .lean(),
      items = [];
    for (const row of candidates) {
      try {
        items.push(
          await withGateAssignmentContext(
            identity,
            token,
            String(row.gateId),
            String(row._id),
            async (_tx, ctx) => {
              duty(ctx);
              return {
                gateId: String(ctx.gate._id),
                assignmentId: String(ctx.assignment._id),
                name: ctx.gate.name,
              };
            },
          ),
        );
      } catch (error) {
        if (!(error instanceof RequestContractError)) throw error;
      }
    }
    return { assignments: items };
  }
  return withGateAssignmentContext(
    identity,
    token,
    gate,
    assignment,
    async (tx, ctx) => {
      duty(ctx);
      const students = await Student.find({
          branchId: ctx.actor.branchId,
          isActive: true,
        })
          .limit(100)
          .session(tx)
          .lean(),
        items = [];
      for (const row of students) {
        try {
          const scope = await subject(
            String(row._id),
            String(ctx.actor.branchId),
            tx,
          );
          items.push({
            studentId: String(row._id),
            enrollmentId: String(scope.enrollment._id),
            name: scope.actor.fullName,
          });
        } catch (error) {
          if (!(error instanceof RequestContractError)) throw error;
        }
      }
      return { students: items };
    },
  );
}
export async function readGateStudentEvents(
  identity: JwtPayload | undefined,
  token: string,
  gateId: unknown,
  assignmentId: unknown,
  rawStudent: unknown,
  rawEnrollment: unknown,
) {
  const studentId = objectIdField(rawStudent, 'Student'),
    enrollmentId = objectIdField(rawEnrollment, 'enrollment');
  return withGateAssignmentContext(
    identity,
    token,
    gateId,
    assignmentId,
    async (tx, ctx) => {
      duty(ctx);
      const scope = await subject(studentId, String(ctx.actor.branchId), tx);
      if (String(scope.enrollment._id) !== enrollmentId)
        throw gateUnavailable();
      const rows = await GateEvent.find({ studentId, enrollmentId })
        .where('branchId')
        .equals(ctx.actor.branchId)
        .where('gateId')
        .equals(ctx.gate._id)
        .where('operatorId')
        .equals(ctx.actor._id)
        .sort({ recordedAt: -1, _id: -1 })
        .limit(100)
        .session(tx);
      return { items: rows.map(dto), physicalReleaseAllowed: false };
    },
  );
}
export async function readPrincipalGateEvents(
  identity: JwtPayload | undefined,
  token: string,
) {
  const account = await currentIdentity(identity, token);
  if (
    account.actor.role !== 'principal' ||
    !account.actor.branchId ||
    !ROLE_PERMISSIONS.principal.includes(PERMISSIONS.PRINCIPAL_SAFETY_VIEW)
  )
    throw new RequestContractError(403, 'Safety access unavailable');
  const branchId = String(account.actor.branchId);
  return withPrincipalWriteAuthority(
    { actorId: String(account.actor._id), branchId, token },
    PERMISSIONS.PRINCIPAL_SAFETY_VIEW,
    async tx => {
      const rows = await GateEvent.find({ branchId })
          .sort({ recordedAt: -1, _id: -1 })
          .limit(100)
          .session(tx),
        items = [];
      for (const row of rows) {
        try {
          const scope = await subject(String(row.studentId), branchId, tx);
          if (String(scope.enrollment._id) === String(row.enrollmentId))
            items.push({ ...dto(row), studentName: scope.actor.fullName });
        } catch (error) {
          if (!(error instanceof RequestContractError)) throw error;
        }
      }
      return { items, physicalReleaseAllowed: false };
    },
  );
}
