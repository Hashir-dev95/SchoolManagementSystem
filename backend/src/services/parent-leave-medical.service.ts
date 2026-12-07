import type { createProtectedEvidenceService } from './protected-evidence.service';
import Session from '../models/session';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { type Document, type ClientSession } from 'mongoose';
import {
  ParentLeaveApplication,
  type ParentLeaveDocument,
} from '../models/parentLeaveApplication';
import { ParentLeaveMedicalEvidence } from '../models/parentLeaveMedicalEvidence';
import { ProtectedEvidence } from '../models/protectedEvidence';
import {
  authorizeParentApplication,
  withParentApplicationWriteAuthority,
} from './parent-application-access.service';
import { protectedEvidenceRuntime } from './protected-evidence-runtime';
import { getParentLeaveReview } from './parent-leave-review.service';
import { communicationFence } from './teacher-communication-access.service';
import type { JwtPayload } from './jwt.service';
import type { EvidenceAuthorizationRequest } from './protected-evidence.service';
import {
  objectIdField,
  objectBody,
  textField,
  RequestContractError,
} from '../utils/request-validation';
const permits = new AsyncLocalStorage<{
  doc: Document;
  tx: ClientSession;
  used: boolean;
}>();
export function consumeLeaveMedicalPermit(
  doc: Document,
  tx: ClientSession | null,
) {
  const p = permits.getStore();
  if (!p || p.used || p.doc !== doc || p.tx !== tx || !tx?.inTransaction())
    return false;
  p.used = true;
  return true;
}
function unexpired(createdAt: Date, policyRef: string) {
  const days = Number(process.env.PARENT_LEAVE_EVIDENCE_RETENTION_DAYS),
    ref = process.env.PARENT_LEAVE_EVIDENCE_RETENTION_POLICY_REF;
  if (!ref || !Number.isSafeInteger(days) || days < 1 || days > 36500)
    throw new RequestContractError(503, 'Medical retention is unconfigured');
  return (
    ref === policyRef && createdAt.getTime() + days * 86400000 > Date.now()
  );
}
const unavailable = () =>
  new RequestContractError(404, 'Leave supporting document unavailable');
const safe = (r: {
  evidenceId: string;
  revision: number;
  contentType: string;
  byteLength: number;
}) => ({
  evidenceId: r.evidenceId,
  revision: r.revision,
  contentType: r.contentType,
  byteLength: r.byteLength,
});
export async function validateMedicalReferences(
  row: ParentLeaveDocument,
  tx: ClientSession,
  refs: ReadonlyArray<{
    evidenceId: string;
    revision: number;
    digest: string;
    contentType: string;
    byteLength: number;
  }> = row.submission?.medicalEvidence ?? [],
) {
  for (const ref of refs) {
    const current = await ProtectedEvidence.findOne({
      evidenceId: ref.evidenceId,
      domain: 'parent_leave',
      purpose: 'medical_attachment',
      ownerType: 'parent',
      ownerId: row.requesterId,
      resourceId: row._id,
      branchId: row.branchId,
      status: 'available',
      scanStatus: 'clean',
      revision: ref.revision,
      sha256: ref.digest,
      scanDigest: ref.digest,
    })
      .session(tx)
      .lean();
    if (
      !current ||
      current.detectedContentType !== ref.contentType ||
      current.byteLength !== ref.byteLength ||
      !current.scannerId ||
      !current.scannedAt ||
      !unexpired(current.createdAt, current.retentionPolicyRef)
    )
      throw unavailable();
    await communicationFence(
      tx,
      ProtectedEvidence.collection.name,
      String(current._id),
    );
  }
}
export async function freezeLeaveMedical(
  row: ParentLeaveDocument,
  tx: ClientSession,
) {
  const selected = await ParentLeaveMedicalEvidence.findOne({
    applicationId: row._id,
  })
    .session(tx)
    .lean();
  const refs = (selected?.references ?? []).map(ref => ({
    evidenceId: ref.evidenceId,
    revision: ref.revision,
    digest: ref.digest,
    contentType: ref.contentType,
    byteLength: ref.byteLength,
  }));
  await validateMedicalReferences(row, tx, refs);
  if (row.submission) row.set('submission.medicalEvidence', refs);
}
export async function medicalParentContext(
  identity: JwtPayload | undefined,
  token: string,
  studentId: string,
  id: string,
) {
  const access = await authorizeParentApplication(
    identity,
    token,
    studentId,
    id,
  );
  const row = await ParentLeaveApplication.findOne({
    _id: id,
    ...access.provenance,
  })
    .select('+submission +priorSubmissions')
    .orFail();
  return { access, row };
}
export async function readLeaveMedical(
  identity: JwtPayload | undefined,
  token: string,
  studentId: string,
  id: string,
) {
  return withParentApplicationWriteAuthority(
    identity,
    token,
    studentId,
    async (tx, access) => {
      const row = await ParentLeaveApplication.findOne({
        _id: id,
        ...access.provenance,
      })
        .select('+submission +priorSubmissions')
        .session(tx);
      if (!row) throw unavailable();
      const selected = await ParentLeaveMedicalEvidence.findOne({
        applicationId: row._id,
      })
        .session(tx)
        .lean();
      const refs = ['draft', 'changes_requested'].includes(row.state)
        ? selected?.references ?? []
        : row.submission?.medicalEvidence ?? [];
      return {
        revision: selected?.revision ?? 0,
        items: refs.map(safe),
        prior: (row.priorSubmissions ?? []).map(cycle => ({
          revision: cycle.revision,
          items: (cycle.medicalEvidence ?? []).map(safe),
        })),
      };
    },
    id,
  );
}
export async function associateLeaveMedical(
  identity: JwtPayload | undefined,
  token: string,
  studentId: string,
  id: string,
  raw: unknown,
) {
  const input = objectBody(raw, [
    'evidenceId',
    'expectedRevision',
    'applicationRevision',
    'clientOperationId',
    'action',
  ]);
  const evidenceId = textField(input.evidenceId, 'evidence', 32, 32),
    operationId = textField(input.clientOperationId, 'operation', 120, 12);
  const action = input.action ?? 'associate';
  if (
    !/^[a-f0-9]{32}$/.test(evidenceId) ||
    !Number.isSafeInteger(input.expectedRevision) ||
    !Number.isSafeInteger(input.applicationRevision) ||
    Number(input.expectedRevision) < 0 ||
    Number(input.applicationRevision) < 0 ||
    typeof action !== 'string' ||
    !['associate', 'remove'].includes(action)
  )
    throw new RequestContractError(400, 'Invalid association');
  return withParentApplicationWriteAuthority(
    identity,
    token,
    studentId,
    async (tx, access) => {
      const row = await ParentLeaveApplication.findOne({
        _id: id,
        ...access.provenance,
      }).session(tx);
      if (!row) throw unavailable();
      if (!['draft', 'changes_requested'].includes(row.state))
        throw new RequestContractError(
          409,
          'Only editable leave evidence can change',
        );
      let selected = await ParentLeaveMedicalEvidence.findOne({
        applicationId: row._id,
      }).session(tx);
      const fingerprint = createHash('sha256')
        .update(
          JSON.stringify([
            id,
            evidenceId,
            input.expectedRevision,
            input.applicationRevision,
            action,
          ]),
        )
        .digest('hex');
      const prior = selected?.receipts.find(r => r.operationId === operationId);
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new RequestContractError(409, 'Operation conflicts');
        return { revision: prior.revision };
      }
      if (
        row.revision !== input.applicationRevision ||
        (selected?.revision ?? 0) !== input.expectedRevision
      )
        throw new RequestContractError(409, 'Leave evidence changed; refresh');
      const evidence =
        action === 'remove'
          ? null
          : await ProtectedEvidence.findOne({
              evidenceId,
              domain: 'parent_leave',
              purpose: 'medical_attachment',
              ownerType: 'parent',
              ownerId: row.requesterId,
              resourceId: row._id,
              branchId: row.branchId,
              uploaderId: row.requesterId,
              status: 'available',
              scanStatus: 'clean',
            })
              .session(tx)
              .lean();
      if (
        action !== 'remove' &&
        (!evidence?.sha256 ||
          evidence.scanDigest !== evidence.sha256 ||
          !evidence.detectedContentType ||
          !evidence.byteLength ||
          !evidence.scannerId ||
          !evidence.scannedAt ||
          !unexpired(evidence.createdAt, evidence.retentionPolicyRef))
      )
        throw unavailable();
      if (evidence)
        await communicationFence(
          tx,
          ProtectedEvidence.collection.name,
          String(evidence._id),
        );
      const ref = evidence
        ? {
            evidenceId,
            revision: evidence.revision,
            digest: evidence.sha256,
            contentType: evidence.detectedContentType,
            byteLength: evidence.byteLength,
          }
        : null;
      if (!selected)
        selected = new ParentLeaveMedicalEvidence({
          applicationId: row._id,
          revision: 0,
          references: [],
          receipts: [],
        });
      if (
        (action === 'associate' && selected.references.length >= 10) ||
        selected.receipts.length >= 100
      )
        throw new RequestContractError(
          409,
          'Evidence association capacity reached',
        );
      if (action === 'remove')
        selected.set(
          'references',
          selected.references.filter(r => r.evidenceId !== evidenceId),
        );
      else if (
        ref &&
        !selected.references.some(item => item.evidenceId === evidenceId)
      )
        selected.references.push(ref);
      selected.revision++;
      selected.receipts.push({
        operationId,
        fingerprint,
        revision: selected.revision,
      });
      selected.$session(tx);
      await permits.run({ doc: selected, tx, used: false }, () =>
        selected!.save({ session: tx }),
      );
      return { revision: selected.revision };
    },
    id,
  );
}
export async function uploadLeaveMedical(
  identity: JwtPayload | undefined,
  token: string,
  studentId: string,
  id: string,
  body: Buffer,
  type: string,
  operationId: string,
  runtime: ReturnType<
    typeof createProtectedEvidenceService
  > | null = protectedEvidenceRuntime,
) {
  const initial = await medicalParentContext(identity, token, studentId, id);
  if (!['draft', 'changes_requested'].includes(initial.row.state))
    throw new RequestContractError(409, 'Leave is not editable');
  if (!runtime)
    throw new RequestContractError(
      503,
      'Protected medical evidence is unavailable',
    );
  const retentionPolicyRef =
    process.env.PARENT_LEAVE_EVIDENCE_RETENTION_POLICY_REF;
  if (!retentionPolicyRef)
    throw new RequestContractError(503, 'Medical retention is unconfigured');
  unexpired(new Date(), retentionPolicyRef);
  const actor = {
    userId: identity!.userId,
    branchId: initial.access.provenance.branchId,
    sessionId: initial.access.loginId,
  };
  const authorize = async (request: EvidenceAuthorizationRequest) => {
    if (
      request.action !== 'upload' ||
      request.domain !== 'parent_leave' ||
      request.purpose !== 'medical_attachment' ||
      request.ownerType !== 'parent' ||
      request.ownerId !== actor.userId ||
      request.resourceId !== id ||
      request.branchId !== actor.branchId ||
      request.actorId !== actor.userId
    )
      return false;
    try {
      const current = await medicalParentContext(
        identity,
        token,
        studentId,
        id,
      );
      return (
        ['draft', 'changes_requested'].includes(current.row.state) &&
        current.access.loginId === actor.sessionId &&
        current.access.provenance.enrollmentId ===
          initial.access.provenance.enrollmentId
      );
    } catch {
      return false;
    }
  };
  return runtime.ingest({
    actor,
    operationId,
    domain: 'parent_leave',
    purpose: 'medical_attachment',
    ownerType: 'parent',
    ownerId: actor.userId,
    resourceId: id,
    retentionPolicyRef,
    declaredContentType: type,
    source: body,
    authorize,
  });
}
export async function inspectLeaveMedical(
  reader: { actorId: string; branchId: string; token: string },
  approvalId: string,
  evidenceId: string,
  runtime: ReturnType<
    typeof createProtectedEvidenceService
  > | null = protectedEvidenceRuntime,
) {
  await getParentLeaveReview(reader, approvalId);
  const row = await ParentLeaveApplication.findOne({
    approvalRequestId: objectIdField(approvalId, 'approval'),
    branchId: reader.branchId,
  })
    .select('+submission +priorSubmissions')
    .orFail();
  const refs = [
    ...(row.submission?.medicalEvidence ?? []),
    ...(row.priorSubmissions ?? []).flatMap(c => c.medicalEvidence ?? []),
  ];
  const bound = refs.find(r => r.evidenceId === evidenceId);
  if (!bound) throw unavailable();
  if (!runtime)
    throw new RequestContractError(
      503,
      'Protected medical evidence unavailable',
    );
  const login = await Session.findOne({
    token: reader.token,
    isRevoked: false,
  }).lean();
  if (!login) throw unavailable();
  const actor = {
    userId: reader.actorId,
    branchId: reader.branchId,
    sessionId: String(login._id),
  };
  const authorize = async (r: EvidenceAuthorizationRequest) => {
    if (
      r.action !== 'read' ||
      r.domain !== 'parent_leave' ||
      r.purpose !== 'medical_attachment' ||
      r.ownerType !== 'parent' ||
      r.ownerId !== String(row.requesterId) ||
      r.resourceId !== String(row._id) ||
      r.branchId !== reader.branchId ||
      r.actorId !== reader.actorId
    )
      return false;
    try {
      await getParentLeaveReview(reader, approvalId);
      return true;
    } catch {
      return false;
    }
  };
  const result = await runtime.readAvailable({
    actor,
    evidenceId,
    authorize,
  });
  if (result.metadata.revision !== bound.revision) {
    result.content.fill(0);
    throw unavailable();
  }
  try {
    const current = await ProtectedEvidence.findOne({
      evidenceId,
      status: 'available',
      sha256: bound.digest,
      scanDigest: bound.digest,
      scanStatus: 'clean',
      revision: bound.revision,
    }).lean();
    if (
      !current ||
      !unexpired(current.createdAt, current.retentionPolicyRef) ||
      !(await authorize({
        action: 'read',
        actorId: actor.userId,
        branchId: actor.branchId,
        domain: 'parent_leave',
        purpose: 'medical_attachment',
        ownerType: 'parent',
        ownerId: String(row.requesterId),
        resourceId: String(row._id),
      }))
    ) {
      throw unavailable();
    }
    return result;
  } catch (error) {
    result.content.fill(0);
    throw error;
  }
}
