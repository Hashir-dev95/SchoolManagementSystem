import crypto from 'node:crypto';
import { Schema, model, Types, type ClientSession, type HydratedDocument, type Model } from 'mongoose';
import { AsyncLocalStorage } from 'node:async_hooks';
const hfin1WriteContext = new AsyncLocalStorage<boolean>();
import Branch from '../models/branch';
import User from '../models/user';
import Session from '../models/session';
import { FinanceAudit } from '../models/finance';
import { StaffPayslip } from '../models/staffSelfService';
import { withTimetablePublication } from './teacher-timetable.service';
import { verifyAccessToken, type JwtPayload } from './jwt.service';
import {
  RequestContractError,
  enumField,
  objectBody,
  objectIdField,
  textField,
} from '../utils/request-validation';

interface IStaffEmployment {
  userId: Types.ObjectId; branchId: Types.ObjectId; eligibleRoleAtApproval: string;
  effectiveFrom: string; effectiveTo?: string; status: string; revision: number;
  preparedBy: Types.ObjectId; submittedBy?: Types.ObjectId; approvedBy?: Types.ObjectId;
  approvedAt?: Date; transferFromEmploymentId?: Types.ObjectId; history: Array<Record<string, unknown>>;
}
interface ICompensationRevision {
  employmentId: Types.ObjectId; userId: Types.ObjectId; branchId: Types.ObjectId; revision: number;
  effectiveFrom: string; currency: 'PKR'; components: Array<{ code: string; kind: 'earning' | 'deduction'; amountMinor: number }>;
  grossMinor: number; deductionMinor: number; netMinor: number; status: string;
  preparedBy: Types.ObjectId; submittedBy?: Types.ObjectId; approvedBy?: Types.ObjectId;
  approvedAt?: Date; supersedesRevisionId?: Types.ObjectId; revisionNumber: number;
  history: Array<Record<string, unknown>>;
}
interface IPayrollEntitlement {
  userId: Types.ObjectId; periodKey: string; state: 'claimed' | 'approved' | 'released';
  runId: Types.ObjectId; approvedItemId?: Types.ObjectId; revision: number;
}
interface IPayrollRun {
  branchId: Types.ObjectId; periodKey: string; periodStart: string; periodEnd: string;
  runAttempt: number; currency: 'PKR'; revision: number; state: string; itemCount: number;
  totalGrossMinor: number; totalDeductionMinor: number; totalNetMinor: number;
  inputDigest: string; ruleVersion: string; preparedBy: Types.ObjectId;
  submittedBy?: Types.ObjectId; approvedBy?: Types.ObjectId; approvedAt?: Date;
  items: Array<{ userId: Types.ObjectId; employmentId: Types.ObjectId; compensationRevisionId: Types.ObjectId; entitlementId: Types.ObjectId; employmentRevision: number; compensationRevision: number; currency: 'PKR'; components: Array<{ code: string; kind: 'earning' | 'deduction'; amountMinor: number }>; grossMinor: number; deductionMinor: number; netMinor: number }>;
  history: Array<Record<string, unknown>>;
}
interface IPayrollItem {
  runId: Types.ObjectId; entitlementId: Types.ObjectId; employmentId: Types.ObjectId;
  compensationRevisionId: Types.ObjectId; userId: Types.ObjectId; branchId: Types.ObjectId;
  periodKey: string; currency: 'PKR'; components: Array<{ code: string; kind: 'earning' | 'deduction'; amountMinor: number }>;
  grossMinor: number; deductionMinor: number; netMinor: number;
  liabilityStatus: 'approved'; payoutEligible: boolean; approvedAt: Date;
}
interface IPayrollPayslip {
  userId: Types.ObjectId; branchId: Types.ObjectId; payrollItemId: Types.ObjectId;
  periodKey: string; currency: 'PKR'; grossMinor: number; deductionMinor: number;
  netMinor: number; status: 'released'; releasedAt: Date; paymentStatus: 'not_recorded';
}

const immutableRef = (name: string) => ({
  type: Schema.Types.ObjectId,
  ref: name,
  required: true,
  immutable: true,
});

const historyEvent = new Schema(
  {
    revision: { type: Number, required: true, immutable: true, min: 1 },
    action: {
      type: String,
      required: true,
      enum: [
        'prepared',
        'validated',
        'submitted',
        'approved',
        'rejected',
        'changes_requested',
        'resubmitted',
        'transferred',
        'terminated',
        'superseded',
        'cancelled',
      ],
      immutable: true,
    },
    actorId: immutableRef('User'),
    actorRole: { type: String, required: true, immutable: true },
    operationId: { type: String, required: true, immutable: true },
    fingerprint: { type: String, required: true, immutable: true },
    inputDigest: { type: String, match: /^[a-f\d]{64}$/, immutable: true },
    reason: { type: String, maxlength: 500, immutable: true },
    createdAt: { type: Date, required: true, immutable: true },
  },
  { _id: false, strict: 'throw' },
);

const employmentSchema = new Schema<IStaffEmployment>(
  {
    userId: immutableRef('User'),
    branchId: immutableRef('Branch'),
    eligibleRoleAtApproval: {
      type: String,
      enum: ['teacher', 'finance', 'principal', 'gate_staff'],
      required: true,
      immutable: true,
    },
    effectiveFrom: { type: String, required: true, immutable: true },
    effectiveTo: { type: String },
    status: {
      type: String,
      enum: [
        'draft',
        'pending',
        'changes_requested',
        'approved',
        'rejected',
        'transferred',
        'terminated',
        'cancelled',
      ],
      required: true,
      default: 'draft',
    },
    revision: { type: Number, required: true, min: 1, default: 1 },
    preparedBy: immutableRef('User'),
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    approvedAt: Date,
    transferFromEmploymentId: {
      type: Schema.Types.ObjectId,
      ref: 'StaffEmployment',
      immutable: true,
    },
    history: { type: [historyEvent], default: [] },
  },
  { timestamps: true, strict: 'throw' },
);
employmentSchema.index(
  { userId: 1, effectiveFrom: 1 },
  { unique: true, name: 'hfin1_employment_user_start_unique' },
);
employmentSchema.index({ branchId: 1, status: 1, effectiveFrom: 1, _id: 1 });
employmentSchema.index({ userId: 1, status: 1, effectiveFrom: 1, effectiveTo: 1 });

const component = new Schema(
  {
    code: { type: String, required: true, trim: true, maxlength: 40, immutable: true },
    kind: { type: String, required: true, enum: ['earning', 'deduction'], immutable: true },
    amountMinor: {
      type: Number,
      required: true,
      min: 0,
      max: 1000000000,
      validate: { validator: Number.isSafeInteger, message: 'Integer minor units required' },
      immutable: true,
    },
  },
  { _id: false, strict: 'throw' },
);

const compensationSchema = new Schema<ICompensationRevision>(
  {
    employmentId: immutableRef('StaffEmployment'),
    userId: immutableRef('User'),
    branchId: immutableRef('Branch'),
    revision: { type: Number, required: true, min: 1 },
    effectiveFrom: { type: String, required: true, immutable: true },
    currency: { type: String, enum: ['PKR'], required: true, immutable: true },
    components: { type: [component], required: true, immutable: true },
    grossMinor: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
    deductionMinor: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
    netMinor: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
    status: {
      type: String,
      enum: ['draft', 'pending', 'changes_requested', 'approved', 'rejected', 'superseded', 'cancelled'],
      required: true,
      default: 'draft',
    },
    preparedBy: immutableRef('User'),
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    approvedAt: Date,
    supersedesRevisionId: { type: Schema.Types.ObjectId, ref: 'CompensationRevision', immutable: true },
    revisionNumber: { type: Number, required: true, min: 1, immutable: true },
    history: { type: [historyEvent], default: [] },
  },
  { timestamps: true, strict: 'throw' },
);
compensationSchema.index(
  { employmentId: 1, revisionNumber: 1 },
  { unique: true, name: 'hfin1_compensation_revision_unique' },
);
compensationSchema.index({ employmentId: 1, status: 1, effectiveFrom: 1 });
compensationSchema.index({ branchId: 1, userId: 1, status: 1, effectiveFrom: 1 });

const runLine = new Schema(
  {
    userId: immutableRef('User'),
    employmentId: immutableRef('StaffEmployment'),
    compensationRevisionId: immutableRef('CompensationRevision'),
    entitlementId: immutableRef('PayrollEntitlement'),
    employmentRevision: { type: Number, required: true, immutable: true },
    compensationRevision: { type: Number, required: true, immutable: true },
    currency: { type: String, enum: ['PKR'], required: true, immutable: true },
    components: { type: [component], required: true, immutable: true },
    grossMinor: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
    deductionMinor: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
    netMinor: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
  },
  { _id: false, strict: 'throw' },
);

const run = new Schema<IPayrollRun>(
  {
    branchId: immutableRef('Branch'),
    periodKey: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/, immutable: true },
    periodStart: { type: String, required: true, immutable: true },
    periodEnd: { type: String, required: true, immutable: true },
    runAttempt: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
    currency: { type: String, enum: ['PKR'], required: true, immutable: true },
    revision: { type: Number, required: true, min: 1, default: 1 },
    state: {
      type: String,
      enum: ['draft', 'validated', 'pending', 'changes_requested', 'approved', 'rejected', 'cancelled'],
      required: true,
      default: 'draft',
    },
    itemCount: { type: Number, required: true, min: 0, max: 100, validate: Number.isSafeInteger },
    totalGrossMinor: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    totalDeductionMinor: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    totalNetMinor: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    inputDigest: { type: String, required: true, match: /^[a-f\d]{64}$/ },
    ruleVersion: { type: String, required: true, immutable: true },
    preparedBy: immutableRef('User'),
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    approvedAt: Date,
    items: {
      type: [runLine],
      required: true,
      default: [],
      validate: { validator: (v: unknown[]) => v.length <= 100, message: 'Payroll run exceeds bounded item count' },
    },
    history: { type: [historyEvent], default: [] },
  },
  { timestamps: true, strict: 'throw' },
);
run.index({ branchId: 1, periodKey: 1, runAttempt: 1 }, { unique: true, name: 'hfin1_run_branch_period_attempt_unique' });
run.index({ branchId: 1, state: 1, periodKey: 1, _id: 1 });

const entitlementSchema = new Schema<IPayrollEntitlement>(
  {
    userId: immutableRef('User'),
    periodKey: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/, immutable: true },
    state: { type: String, enum: ['claimed', 'approved', 'released'], required: true, default: 'claimed' },
    runId: { type: Schema.Types.ObjectId, ref: 'PayrollRun', required: true },
    approvedItemId: { type: Schema.Types.ObjectId, ref: 'PayrollItem' },
    revision: { type: Number, required: true, min: 1, default: 1 },
  },
  { timestamps: true, strict: 'throw' },
);
entitlementSchema.index({ userId: 1, periodKey: 1 }, { unique: true, name: 'hfin1_regular_entitlement_user_period_unique' });
entitlementSchema.index({ runId: 1, state: 1, userId: 1 });

const itemSchema = new Schema<IPayrollItem>(
  {
    runId: immutableRef('PayrollRun'),
    entitlementId: immutableRef('PayrollEntitlement'),
    employmentId: immutableRef('StaffEmployment'),
    compensationRevisionId: immutableRef('CompensationRevision'),
    userId: immutableRef('User'),
    branchId: immutableRef('Branch'),
    periodKey: { type: String, required: true, immutable: true },
    currency: { type: String, enum: ['PKR'], required: true, immutable: true },
    components: { type: [component], required: true, immutable: true },
    grossMinor: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
    deductionMinor: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
    netMinor: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
    liabilityStatus: { type: String, enum: ['approved'], required: true, immutable: true, default: 'approved' },
    payoutEligible: { type: Boolean, required: true, immutable: true },
    approvedAt: { type: Date, required: true, immutable: true },
  },
  { timestamps: true, strict: 'throw' },
);
itemSchema.index({ entitlementId: 1 }, { unique: true, name: 'hfin1_payroll_item_entitlement_unique' });
itemSchema.index({ runId: 1, userId: 1 }, { unique: true, name: 'hfin1_payroll_item_run_user_unique' });
itemSchema.index({ userId: 1, periodKey: -1, _id: -1 });
itemSchema.index({ branchId: 1, periodKey: -1, _id: -1 });

const payslip = new Schema<IPayrollPayslip>(
  {
    userId: immutableRef('User'),
    branchId: immutableRef('Branch'),
    payrollItemId: immutableRef('PayrollItem'),
    periodKey: { type: String, required: true, immutable: true },
    currency: { type: String, enum: ['PKR'], required: true, immutable: true },
    grossMinor: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
    deductionMinor: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
    netMinor: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
    status: { type: String, enum: ['released'], required: true, immutable: true, default: 'released' },
    releasedAt: { type: Date, required: true, immutable: true },
    paymentStatus: { type: String, enum: ['not_recorded'], required: true, immutable: true, default: 'not_recorded' },
  },
  { timestamps: true, strict: 'throw' },
);
payslip.index({ userId: 1, periodKey: -1, _id: -1 });
payslip.index({ payrollItemId: 1 }, { unique: true, name: 'hfin1_payslip_payroll_item_unique' });
payslip.index({ branchId: 1, userId: 1, periodKey: 1 }, { unique: true, name: 'hfin1_payslip_branch_user_period_unique' });

const requireHfin1WriteContext = () => {
  if (hfin1WriteContext.getStore() !== true) throw new Error('H-FIN persistence writes require an authorized service transaction');
};
function guardHfin1Schema(schema: Schema) {
  schema.pre('save', requireHfin1WriteContext);
  schema.pre('insertMany', function() { requireHfin1WriteContext(); });
  schema.pre(/^(updateOne|updateMany|findOneAndUpdate|replaceOne|findOneAndDelete|deleteOne|deleteMany|bulkWrite)$/, requireHfin1WriteContext);
}
for (const schema of [employmentSchema, compensationSchema, run, entitlementSchema, itemSchema, payslip]) guardHfin1Schema(schema);
const StaffEmployment: Model<IStaffEmployment> = model<IStaffEmployment>('StaffEmployment', employmentSchema);
const CompensationRevision: Model<ICompensationRevision> = model<ICompensationRevision>('CompensationRevision', compensationSchema);
const PayrollRun: Model<IPayrollRun> = model<IPayrollRun>('PayrollRun', run);
const PayrollEntitlement: Model<IPayrollEntitlement> = model<IPayrollEntitlement>('PayrollEntitlement', entitlementSchema);
const PayrollItem: Model<IPayrollItem> = model<IPayrollItem>('PayrollItem', itemSchema);
const PayrollPayslip: Model<IPayrollPayslip> = model<IPayrollPayslip>('PayrollPayslip', payslip);

export function ensureHfin1PayrollIndexes() {
  return Promise.all(
    [StaffEmployment, CompensationRevision, PayrollRun, PayrollEntitlement, PayrollItem, PayrollPayslip].map(m => m.createIndexes()),
  );
}


export const HFIN1_CAPABILITIES = {
  EMPLOYMENT_VIEW: 'staff.employment.view',
  EMPLOYMENT_PREPARE: 'staff.employment.prepare',
  EMPLOYMENT_SUBMIT: 'staff.employment.submit',
  EMPLOYMENT_APPROVE: 'staff.employment.approve',
  COMPENSATION_VIEW: 'payroll.compensation.view',
  COMPENSATION_PREPARE: 'payroll.compensation.prepare',
  COMPENSATION_SUBMIT: 'payroll.compensation.submit',
  COMPENSATION_APPROVE: 'payroll.compensation.approve',
  RUN_VIEW: 'payroll.run.view',
  RUN_PREPARE: 'payroll.run.prepare',
  RUN_SUBMIT: 'payroll.run.submit',
  RUN_APPROVE: 'payroll.run.approve',
  PAYSLIP_VIEW_OWN: 'staff.payslip.viewOwn',
} as const;
export type Hfin1Capability = (typeof HFIN1_CAPABILITIES)[keyof typeof HFIN1_CAPABILITIES];
type Role = 'super_admin' | 'principal' | 'finance' | 'teacher' | 'gate_staff';
type ConfigGrant = { userId: string; branchId: string; capabilities: Hfin1Capability[]; maxAmountMinor: number };
type MoneyComponent = { code: string; kind: 'earning' | 'deduction'; amountMinor: number };
type PayrollLine = {
  userId: Types.ObjectId;
  employmentId: Types.ObjectId;
  compensationRevisionId: Types.ObjectId;
  entitlementId: Types.ObjectId;
  employmentRevision: number;
  compensationRevision: number;
  currency: 'PKR';
  components: MoneyComponent[];
  grossMinor: number;
  deductionMinor: number;
  netMinor: number;
};

const allCapabilities = Object.values(HFIN1_CAPABILITIES) as Hfin1Capability[];
const employeeRoles = new Set(['teacher', 'finance', 'principal', 'gate_staff']);
const roleCapabilities: Record<Role, Hfin1Capability[]> = {
  super_admin: [HFIN1_CAPABILITIES.EMPLOYMENT_VIEW, HFIN1_CAPABILITIES.EMPLOYMENT_PREPARE, HFIN1_CAPABILITIES.EMPLOYMENT_SUBMIT, HFIN1_CAPABILITIES.EMPLOYMENT_APPROVE, HFIN1_CAPABILITIES.COMPENSATION_VIEW, HFIN1_CAPABILITIES.RUN_VIEW],
  principal: [HFIN1_CAPABILITIES.EMPLOYMENT_VIEW, HFIN1_CAPABILITIES.EMPLOYMENT_APPROVE, HFIN1_CAPABILITIES.COMPENSATION_VIEW, HFIN1_CAPABILITIES.COMPENSATION_APPROVE, HFIN1_CAPABILITIES.RUN_VIEW, HFIN1_CAPABILITIES.RUN_APPROVE, HFIN1_CAPABILITIES.PAYSLIP_VIEW_OWN],
  finance: [HFIN1_CAPABILITIES.EMPLOYMENT_VIEW, HFIN1_CAPABILITIES.COMPENSATION_VIEW, HFIN1_CAPABILITIES.COMPENSATION_PREPARE, HFIN1_CAPABILITIES.COMPENSATION_SUBMIT, HFIN1_CAPABILITIES.RUN_VIEW, HFIN1_CAPABILITIES.RUN_PREPARE, HFIN1_CAPABILITIES.RUN_SUBMIT, HFIN1_CAPABILITIES.PAYSLIP_VIEW_OWN],
  teacher: [HFIN1_CAPABILITIES.PAYSLIP_VIEW_OWN],
  gate_staff: [HFIN1_CAPABILITIES.PAYSLIP_VIEW_OWN],
};
const forbidden = (status = 403) => new RequestContractError(status, 'Financial record or action is unavailable');
const conflict = (message = 'Financial record changed; refresh and retry') => new RequestContractError(409, message);
const bad = (message: string) => new RequestContractError(400, message);
const objectId = (value: unknown, label: string) => new Types.ObjectId(objectIdField(value, label));
const operation = (value: unknown) => {
  const result = textField(value, 'operationId', 100, 12);
  if (!/^[A-Za-z0-9._:-]+$/.test(result)) throw bad('Invalid operation identifier');
  return result;
};
const reasonText = (value: unknown) => textField(value, 'reason', 500, 3);
const canonicalDate = (value: unknown, field: string) => {
  const s = textField(value, field, 10, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw bad(`Invalid ${field}`);
  const [y, m, d] = s.split('-').map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) throw bad(`Invalid ${field}`);
  return s;
};
const fingerprint = (action: string, value: unknown) => crypto.createHash('sha256').update(JSON.stringify({ action, value })).digest('hex');
const opKey = (id: string) => `hfin1:${id}`;
const now = () => new Date();

function parseAuthorities(): ConfigGrant[] {
  const raw = process.env.H_FIN_1_AUTHORITY_JSON;
  if (!raw || raw.length > 128000) return [];
  try {
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows) || rows.length > 1000) return [];
    const grants: ConfigGrant[] = [];
    for (const entry of rows) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
      const x = entry as Record<string, unknown>;
      if (Object.keys(x).sort().join(',') !== 'branchId,capabilities,maxAmountMinor,userId') return [];
      if (typeof x.userId !== 'string' || !Types.ObjectId.isValid(x.userId) || typeof x.branchId !== 'string' || !Types.ObjectId.isValid(x.branchId)) return [];
      if (!Number.isSafeInteger(x.maxAmountMinor) || Number(x.maxAmountMinor) < 0) return [];
      if (!Array.isArray(x.capabilities) || !x.capabilities.length || x.capabilities.some(c => typeof c !== 'string' || !allCapabilities.includes(c as Hfin1Capability)) || new Set(x.capabilities).size !== x.capabilities.length) return [];
      grants.push({ userId: x.userId.toLowerCase(), branchId: x.branchId.toLowerCase(), capabilities: x.capabilities as Hfin1Capability[], maxAmountMinor: Number(x.maxAmountMinor) });
    }
    const pairs = grants.map(g => `${g.userId}:${g.branchId}`);
    return new Set(pairs).size === pairs.length ? grants : [];
  } catch {
    return [];
  }
}

function parseComponentsPolicy(): Array<{ code: string; kind: 'earning' | 'deduction'; maxAmountMinor: number }> {
  const raw = process.env.H_FIN_1_COMPONENTS_JSON;
  if (!raw || raw.length > 16000) return [];
  try {
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 40) return [];
    const out: Array<{ code: string; kind: 'earning' | 'deduction'; maxAmountMinor: number }> = [];
    for (const entry of rows) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
      const x = entry as Record<string, unknown>;
      if (Object.keys(x).sort().join(',') !== 'code,kind,maxAmountMinor' || typeof x.code !== 'string' || !/^[a-z][a-z0-9_]{1,39}$/.test(x.code) || !['earning', 'deduction'].includes(String(x.kind)) || !Number.isSafeInteger(x.maxAmountMinor) || Number(x.maxAmountMinor) < 1 || Number(x.maxAmountMinor) > 1000000000) return [];
      out.push({ code: x.code, kind: x.kind as 'earning' | 'deduction', maxAmountMinor: Number(x.maxAmountMinor) });
    }
    return new Set(out.map(x => x.code)).size === out.length ? out : [];
  } catch {
    return [];
  }
}

function eligibleFor(role: string, capability: Hfin1Capability) {
  return (roleCapabilities[role as Role] ?? []).includes(capability);
}

async function authorizedActor(
  identity: JwtPayload | undefined,
  token: string,
  capability?: Hfin1Capability,
  requestedBranchId?: unknown,
  session?: ClientSession,
) {
  let claims: JwtPayload;
  try { claims = verifyAccessToken(token); } catch { throw forbidden(401); }
  if (!identity || claims.userId !== identity.userId || claims.role !== identity.role) throw forbidden(401);
  const actor = await User.findById(claims.userId).session(session ?? null).read('primary').lean();
  const login = await Session.findOne({ token, userId: claims.userId, isRevoked: false }).session(session ?? null).read('primary').lean();
  if (!actor?.isActive || actor.role !== claims.role || !login || login.role !== actor.role) throw forbidden(401);
  const role = actor.role as Role;
  let branchId: Types.ObjectId;
  if (role === 'super_admin') {
    if (!requestedBranchId) throw forbidden();
    branchId = objectId(requestedBranchId, 'Branch ID');
  } else {
    if (!actor.branchId) throw forbidden();
    branchId = new Types.ObjectId(String(actor.branchId));
    if (requestedBranchId !== undefined && String(requestedBranchId) !== branchId.toHexString()) throw forbidden();
  }
  const branch = await Branch.findOne({ _id: branchId, isActive: true }).session(session ?? null).read('primary').lean();
  if (!branch) throw forbidden();
  if (capability) {
    const grant = parseAuthorities().find(g => g.userId === claims.userId.toLowerCase() && g.branchId === branchId.toHexString() && g.capabilities.includes(capability));
    if (!grant || !eligibleFor(role, capability)) throw forbidden();
    return { user: actor, login, branchId, branch, maxAmountMinor: grant.maxAmountMinor, token, identity: claims };
  }
  return { user: actor, login, branchId, branch, maxAmountMinor: 0, token, identity: claims };
}

async function lockAuthority(session: ClientSession, actorId: Types.ObjectId, token: string) {
  await User.collection.updateOne({ _id: actorId }, { $inc: { __v: 1 } }, { session });
  const result = await Session.collection.updateOne({ token, userId: actorId, isRevoked: false }, { $inc: { __v: 1 } }, { session });
  if (!result.matchedCount) throw forbidden(401);
}

async function lockUsers(session: ClientSession, ids: Types.ObjectId[]) {
  for (const id of [...new Map(ids.map(x => [x.toHexString(), x])).values()].sort((a, b) => a.toHexString().localeCompare(b.toHexString()))) {
    const r = await User.collection.updateOne({ _id: id }, { $inc: { __v: 1 } }, { session });
    if (!r.matchedCount) throw forbidden();
  }
}

async function withWrite<T>(
  initial: Awaited<ReturnType<typeof authorizedActor>>,
  identity: JwtPayload | undefined,
  token: string,
  capability: Hfin1Capability,
  action: (session: ClientSession, current: Awaited<ReturnType<typeof authorizedActor>>) => Promise<T>,
  userIds: Types.ObjectId[] = [],
): Promise<T> {
  return hfin1WriteContext.run(true, () => withTimetablePublication(initial.branchId.toHexString(), undefined, async session => {
    await lockAuthority(session, initial.user._id, token);
    await lockUsers(session, userIds);
    const current = await authorizedActor(identity, token, capability, initial.branchId.toHexString(), session);
    if (current.user._id.toString() !== initial.user._id.toString() || current.branchId.toString() !== initial.branchId.toString()) throw forbidden();
    return action(session, current);
  }));
}

async function priorOperation(session: ClientSession, branchId: Types.ObjectId, actorId: Types.ObjectId, op: string, fp: string, action: string) {
  const row = await FinanceAudit.findOne({ branchId, actorId, operationId: opKey(op) }).session(session).lean();
  if (!row) return undefined;
  if (row.fingerprint !== fp || row.action !== action) throw conflict('Operation identifier was already used for a different request');
  return row;
}

async function audit(session: ClientSession, branchId: Types.ObjectId, actorId: Types.ObjectId, op: string, fp: string, action: string, targetId: Types.ObjectId, amountMinor?: number) {
  await FinanceAudit.create([{ branchId, actorId, operationId: opKey(op), fingerprint: fp, action, targetId, ...(amountMinor === undefined ? {} : { amountMinor }) }], { session });
}

function safeEvent(h: Array<Record<string, unknown>>) {
  return h.map(e => ({ revision: e.revision, action: e.action, actorId: String(e.actorId), actorRole: e.actorRole, reason: e.reason ?? null, at: e.createdAt, inputDigest: e.inputDigest ?? null }));
}
function employmentDTO(row: any) {
  return { id: String(row._id), userId: String(row.userId), branchId: String(row.branchId), eligibleRoleAtApproval: row.eligibleRoleAtApproval, effectiveFrom: row.effectiveFrom, effectiveTo: row.effectiveTo ?? null, status: row.status, revision: row.revision, transferFromEmploymentId: row.transferFromEmploymentId ? String(row.transferFromEmploymentId) : null, history: safeEvent(row.history ?? []) };
}
function compensationDTO(row: any) {
  return { id: String(row._id), employmentId: String(row.employmentId), userId: String(row.userId), branchId: String(row.branchId), revision: row.revision, revisionNumber: row.revisionNumber, effectiveFrom: row.effectiveFrom, currency: row.currency, components: row.components.map((x: MoneyComponent) => ({ code: x.code, kind: x.kind, amountMinor: x.amountMinor })), grossMinor: row.grossMinor, deductionMinor: row.deductionMinor, netMinor: row.netMinor, status: row.status, history: safeEvent(row.history ?? []) };
}
function runLineDTO(row: any) {
  return { userId: String(row.userId), employmentId: String(row.employmentId), compensationRevisionId: String(row.compensationRevisionId), entitlementId: String(row.entitlementId), employmentRevision: row.employmentRevision, compensationRevision: row.compensationRevision, currency: row.currency, components: row.components.map((x: MoneyComponent) => ({ code: x.code, kind: x.kind, amountMinor: x.amountMinor })), grossMinor: row.grossMinor, deductionMinor: row.deductionMinor, netMinor: row.netMinor };
}
function payrollDTO(row: any, includeItems = false) {
  return { id: String(row._id), branchId: String(row.branchId), periodKey: row.periodKey, periodStart: row.periodStart, periodEnd: row.periodEnd, runAttempt: row.runAttempt, revision: row.revision, state: row.state, currency: row.currency, itemCount: row.itemCount, totalGrossMinor: row.totalGrossMinor, totalDeductionMinor: row.totalDeductionMinor, totalNetMinor: row.totalNetMinor, inputDigest: row.inputDigest, ruleVersion: row.ruleVersion, history: safeEvent(row.history ?? []), ...(includeItems ? { items: row.items.map(runLineDTO) } : {}) };
}

function monthBounds(periodKey: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodKey)) throw bad('Payroll period must use YYYY-MM');
  const [year, month] = periodKey.split('-').map(Number);
  const periodStart = `${periodKey}-01`;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { periodStart, periodEnd: `${periodKey}-${String(last).padStart(2, '0')}` };
}

function checkedTotals(lines: Array<{ grossMinor: number; deductionMinor: number; netMinor: number }>) {
  let gross = 0n, deduction = 0n, net = 0n;
  for (const line of lines) {
    if (![line.grossMinor, line.deductionMinor, line.netMinor].every(Number.isSafeInteger) || Math.min(line.grossMinor, line.deductionMinor, line.netMinor) < 0 || line.grossMinor - line.deductionMinor !== line.netMinor) throw new RequestContractError(503, 'Payroll values require review');
    gross += BigInt(line.grossMinor); deduction += BigInt(line.deductionMinor); net += BigInt(line.netMinor);
  }
  if ([gross, deduction, net].some(x => x > BigInt(Number.MAX_SAFE_INTEGER))) throw bad('Payroll total exceeds the supported range');
  return { totalGrossMinor: Number(gross), totalDeductionMinor: Number(deduction), totalNetMinor: Number(net) };
}

function payrollDigest(periodKey: string, lines: Array<Record<string, unknown>>) {
  const stable = lines.slice().sort((a, b) => String(a.userId).localeCompare(String(b.userId)));
  return fingerprint('payroll.run.snapshot', { periodKey, ruleVersion: 'hfin1.fixed-components.v1', lines: stable });
}

async function resolvePayrollLines(session: ClientSession, branchId: Types.ObjectId, periodKey: string): Promise<{ periodStart: string; periodEnd: string; lines: PayrollLine[]; totals: { totalGrossMinor: number; totalDeductionMinor: number; totalNetMinor: number } }> {
  const { periodStart, periodEnd } = monthBounds(periodKey);
  const terms = await StaffEmployment.find({ branchId, status: { $in: ['approved', 'transferred', 'terminated'] }, effectiveFrom: { $lte: periodEnd }, $or: [{ effectiveTo: { $exists: false } }, { effectiveTo: { $gte: periodStart } }] }).session(session).sort({ userId: 1, effectiveFrom: 1 }).limit(102).lean();
  if (terms.length > 100) throw conflict('Payroll period exceeds the bounded preparation size');
  const byUser = new Map<string, typeof terms>();
  for (const term of terms) byUser.set(String(term.userId), [...(byUser.get(String(term.userId)) ?? []), term]);
  const lines: PayrollLine[] = [];
  for (const records of byUser.values()) {
    if (records.length !== 1) throw new RequestContractError(503, 'Overlapping employment terms require review');
    const employment = records[0];
    if (employment.effectiveFrom > periodStart || (employment.effectiveTo && employment.effectiveTo < periodEnd)) throw conflict('Payroll period contains partial-month employment; an approved adjustment rule is required');
    const candidates = await CompensationRevision.find({ employmentId: employment._id, status: 'approved' }).session(session).sort({ effectiveFrom: -1, revisionNumber: -1 }).limit(42).lean();
    const applicable = candidates.find(x => x.effectiveFrom <= periodStart);
    if (!applicable) throw conflict('Payroll period has no approved compensation revision effective from its first day');
    if (candidates.some(x => x.effectiveFrom > periodStart && x.effectiveFrom <= periodEnd)) throw conflict('Payroll period contains a mid-month compensation change; an approved adjustment rule is required');
    const calc = calculateComponents(applicable.components);
    if (calc.currency !== applicable.currency || calc.grossMinor !== applicable.grossMinor || calc.deductionMinor !== applicable.deductionMinor || calc.netMinor !== applicable.netMinor) throw new RequestContractError(503, 'Persisted compensation values require review');
    const entitlement = await PayrollEntitlement.findOne({ userId: employment.userId, periodKey }).session(session).lean();
    if (entitlement?.state === 'approved') throw conflict('Regular salary entitlement has already been approved');
    lines.push({
      userId: employment.userId, employmentId: employment._id, compensationRevisionId: applicable._id,
      entitlementId: entitlement?._id ?? new Types.ObjectId(), employmentRevision: employment.revision,
      compensationRevision: applicable.revisionNumber, currency: 'PKR', components: calc.components,
      grossMinor: calc.grossMinor, deductionMinor: calc.deductionMinor, netMinor: calc.netMinor,
    });
  }
  return { periodStart, periodEnd, lines, totals: checkedTotals(lines) };
}

export async function listPayrollRuns(identity: JwtPayload | undefined, token: string, query: unknown) {
  const input = objectBody(query, ['branchId', 'cursor', 'limit', 'status']);
  const initial = await authorizedActor(identity, token, HFIN1_CAPABILITIES.RUN_VIEW, input.branchId);
  const limit = input.limit === undefined ? 25 : Number(input.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw bad('Invalid page size');
  const filter: Record<string, unknown> = { branchId: initial.branchId, ...(input.status === undefined ? {} : { state: enumField(input.status, 'status', ['draft', 'validated', 'pending', 'changes_requested', 'approved', 'rejected', 'cancelled'] as const) }) };
  if (input.cursor !== undefined) filter._id = { $lt: objectId(input.cursor, 'Cursor') };
  const rows = await PayrollRun.find(filter).sort({ _id: -1 }).limit(limit + 1).read('primary').lean();
  await authorizedActor(identity, token, HFIN1_CAPABILITIES.RUN_VIEW, initial.branchId);
  return { items: rows.slice(0, limit).map(row => payrollDTO(row)), nextCursor: rows.length > limit ? String(rows[limit - 1]._id) : null };
}

export async function getPayrollRun(identity: JwtPayload | undefined, token: string, idValue: unknown, requestedBranchId?: unknown) {
  const id = objectId(idValue, 'Payroll run ID');
  const initial = await authorizedActor(identity, token, HFIN1_CAPABILITIES.RUN_VIEW, requestedBranchId);
  const row = await PayrollRun.findOne({ _id: id, branchId: initial.branchId }).read('primary').lean();
  if (!row) throw forbidden(404);
  await authorizedActor(identity, token, HFIN1_CAPABILITIES.RUN_VIEW, initial.branchId);
  return payrollDTO(row, true);
}

export async function preparePayrollRun(identity: JwtPayload | undefined, token: string, raw: unknown) {
  const body = objectBody(raw, ['periodKey', 'operationId', 'branchId']);
  const periodKey = textField(body.periodKey, 'periodKey', 7, 7);
  const bounds = monthBounds(periodKey), op = operation(body.operationId);
  const initial = await authorizedActor(identity, token, HFIN1_CAPABILITIES.RUN_PREPARE, body.branchId);
  const fp = fingerprint('payroll.run.prepare', { periodKey, branchId: initial.branchId.toHexString() });
  try {
    return await withWrite(initial, identity, token, HFIN1_CAPABILITIES.RUN_PREPARE, async (session, current) => {
      const replay = await priorOperation(session, current.branchId, current.user._id, op, fp, 'hfin1.payroll.prepare');
      if (replay) { const old = await PayrollRun.findOne({ _id: replay.targetId, branchId: current.branchId }).session(session).lean(); if (!old) throw forbidden(404); return payrollDTO(old, true); }
      let snapshot = await resolvePayrollLines(session, current.branchId, periodKey);
      await lockUsers(session, snapshot.lines.map(line => line.userId));
      snapshot = await resolvePayrollLines(session, current.branchId, periodKey);
      if (snapshot.totals.totalNetMinor > current.maxAmountMinor) throw forbidden();
      const latest = await PayrollRun.findOne({ branchId: current.branchId, periodKey }).session(session).sort({ runAttempt: -1 });
      let row = latest?.state === 'changes_requested' ? latest : undefined;
      const attempt = latest ? latest.runAttempt + (row ? 0 : 1) : 1;
      if (latest && !row && !['rejected', 'cancelled'].includes(latest.state)) throw conflict('A payroll run already exists for this Branch and period');
      const lineRefs = snapshot.lines.map(line => line.entitlementId);
      if (row) {
        const oldLines = row.items as unknown as Array<{userId: Types.ObjectId; entitlementId: Types.ObjectId}>;
        const nextUsers = new Set(snapshot.lines.map(x => String(x.userId)));
        for (const oldLine of oldLines) if (!nextUsers.has(String(oldLine.userId))) await PayrollEntitlement.updateOne({ _id: oldLine.entitlementId, state: 'claimed', runId: row._id }, { $set: { state: 'released' }, $inc: { revision: 1 } }, { session });
        for (const line of snapshot.lines) {
          const entitlement = await PayrollEntitlement.findOne({ userId: line.userId, periodKey }).session(session);
          if (entitlement && !entitlement.runId.equals(row._id)) {
            if (entitlement.state !== 'released') throw conflict('Regular salary entitlement is already claimed by another run');
            entitlement.runId = row._id; entitlement.state = 'claimed'; entitlement.revision++; await entitlement.save({ session });
          }
        }
        row.items = snapshot.lines as never; row.itemCount = snapshot.lines.length; Object.assign(row, snapshot.totals); row.inputDigest = payrollDigest(periodKey, snapshot.lines); row.periodStart = bounds.periodStart; row.periodEnd = bounds.periodEnd; row.state = 'draft'; row.revision++;
        appendEvent(row, current.user._id, current.user.role, 'resubmitted', op, fp, undefined, row.inputDigest); await row.save({ session });
      } else {
        const runId = new Types.ObjectId();
        const [created] = await PayrollRun.create([{
          _id: runId, branchId: current.branchId, periodKey, periodStart: snapshot.periodStart, periodEnd: snapshot.periodEnd,
          runAttempt: attempt, currency: 'PKR', revision: 1, state: 'draft', itemCount: snapshot.lines.length,
          ...snapshot.totals, inputDigest: payrollDigest(periodKey, snapshot.lines), ruleVersion: 'hfin1.fixed-components.v1',
          preparedBy: current.user._id, items: snapshot.lines,
          history: [{ revision: 1, action: 'prepared', actorId: current.user._id, actorRole: current.user.role, operationId: op, fingerprint: fp, inputDigest: payrollDigest(periodKey, snapshot.lines), createdAt: now() }],
        }], { session });
        row = created;
        for (const line of snapshot.lines) {
          const existing = await PayrollEntitlement.findOne({ userId: line.userId, periodKey }).session(session);
          if (existing) {
            if (existing.state !== 'released') throw conflict('Regular salary entitlement is already claimed or approved');
            existing.runId = runId; existing.state = 'claimed'; existing.revision++; await existing.save({ session });
          } else await PayrollEntitlement.create([{ _id: lineRefs[snapshot.lines.indexOf(line)], userId: line.userId, periodKey, runId, state: 'claimed', revision: 1 }], { session });
        }
      }
      await audit(session, current.branchId, current.user._id, op, fp, 'hfin1.payroll.prepare', row!._id);
      return payrollDTO(row!, true);
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw conflict('Payroll run or regular entitlement already exists');
    throw error;
  }
}

async function validateRunSnapshot(session: ClientSession, row: HydratedDocument<IPayrollRun>) {
  const items = row.items;
  if (!Array.isArray(items) || items.length > 100 || items.length !== row.itemCount) throw conflict('Payroll snapshot is incomplete');
  const totals = checkedTotals(items);
  if (totals.totalGrossMinor !== row.totalGrossMinor || totals.totalDeductionMinor !== row.totalDeductionMinor || totals.totalNetMinor !== row.totalNetMinor || payrollDigest(row.periodKey, items) !== row.inputDigest) throw conflict('Payroll snapshot changed; refresh and validate');
  for (const line of items) {
    const [employment, compensation, entitlement] = await Promise.all([
      StaffEmployment.findOne({ _id: line.employmentId, userId: line.userId, branchId: row.branchId, status: { $in: ['approved', 'transferred', 'terminated'] } }).session(session).lean(),
      CompensationRevision.findOne({ _id: line.compensationRevisionId, employmentId: line.employmentId, status: 'approved' }).session(session).lean(),
      PayrollEntitlement.findOne({ _id: line.entitlementId, userId: line.userId, periodKey: row.periodKey, runId: row._id, state: 'claimed' }).session(session).lean(),
    ]);
    if (!employment || !compensation || !entitlement || String(compensation._id) !== String(line.compensationRevisionId)) throw conflict('Payroll source or entitlement changed');
    if (employment.effectiveFrom > row.periodStart || (employment.effectiveTo && employment.effectiveTo < row.periodEnd) || compensation.effectiveFrom > row.periodStart) throw conflict('Payroll source no longer covers the full month');
    const midMonth = await CompensationRevision.exists({ employmentId: employment._id, status: 'approved', effectiveFrom: { $gt: row.periodStart, $lte: row.periodEnd } }).session(session);
    if (midMonth) throw conflict('Payroll period contains an unsupported mid-month compensation change');
    const calc = calculateComponents(compensation.components);
    if (calc.netMinor !== line.netMinor || calc.grossMinor !== line.grossMinor || calc.deductionMinor !== line.deductionMinor) throw conflict('Payroll calculation no longer matches its source');
  }
  return true;
}

export async function validatePayrollRun(identity: JwtPayload | undefined, token: string, idValue: unknown, raw: unknown) {
  const body = objectBody(raw, ['expectedRevision', 'operationId', 'branchId']);
  const id = objectId(idValue, 'Payroll run ID'), expectedRevision = Number(body.expectedRevision), op = operation(body.operationId);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw bad('Invalid expected revision');
  const initial = await authorizedActor(identity, token, HFIN1_CAPABILITIES.RUN_PREPARE, body.branchId);
  const fp = fingerprint('payroll.run.validate', { id: id.toHexString(), expectedRevision });
  return withWrite(initial, identity, token, HFIN1_CAPABILITIES.RUN_PREPARE, async (session, current) => {
    const replay = await priorOperation(session, current.branchId, current.user._id, op, fp, 'hfin1.payroll.validate');
    if (replay) { const old = await PayrollRun.findOne({ _id: replay.targetId, branchId: current.branchId }).session(session).lean(); if (!old) throw forbidden(404); return payrollDTO(old, true); }
    const row = await PayrollRun.findOne({ _id: id, branchId: current.branchId }).session(session);
    if (!row) throw forbidden(404);
    if (row.revision !== expectedRevision || row.state !== 'draft' || String(row.preparedBy) !== String(current.user._id)) throw conflict();
    await lockUsers(session, row.items.map(line => line.userId));
    await validateRunSnapshot(session, row);
    row.state = 'validated'; row.revision++; appendEvent(row, current.user._id, current.user.role, 'validated', op, fp, undefined, row.inputDigest); await row.save({ session });
    await audit(session, current.branchId, current.user._id, op, fp, 'hfin1.payroll.validate', row._id);
    return payrollDTO(row, true);
  });
}

export async function submitPayrollRun(identity: JwtPayload | undefined, token: string, idValue: unknown, raw: unknown) {
  const body = objectBody(raw, ['expectedRevision', 'expectedDigest', 'operationId', 'branchId']);
  const id = objectId(idValue, 'Payroll run ID'), expectedRevision = Number(body.expectedRevision), expectedDigest = textField(body.expectedDigest, 'expectedDigest', 64, 64), op = operation(body.operationId);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1 || !/^[a-f\d]{64}$/.test(expectedDigest)) throw bad('Invalid expected payroll revision or digest');
  const initial = await authorizedActor(identity, token, HFIN1_CAPABILITIES.RUN_SUBMIT, body.branchId);
  const fp = fingerprint('payroll.run.submit', { id: id.toHexString(), expectedRevision, expectedDigest });
  return withWrite(initial, identity, token, HFIN1_CAPABILITIES.RUN_SUBMIT, async (session, current) => {
    const replay = await priorOperation(session, current.branchId, current.user._id, op, fp, 'hfin1.payroll.submit');
    if (replay) { const old = await PayrollRun.findOne({ _id: replay.targetId, branchId: current.branchId }).session(session).lean(); if (!old) throw forbidden(404); return payrollDTO(old, true); }
    const row = await PayrollRun.findOne({ _id: id, branchId: current.branchId }).session(session);
    if (!row) throw forbidden(404);
    if (row.revision !== expectedRevision || row.state !== 'validated' || row.inputDigest !== expectedDigest || String(row.preparedBy) !== String(current.user._id) || row.totalNetMinor > current.maxAmountMinor) throw conflict();
    await lockUsers(session, row.items.map(line => line.userId));
    await validateRunSnapshot(session, row);
    row.state = 'pending'; row.submittedBy = current.user._id; row.revision++; appendEvent(row, current.user._id, current.user.role, 'submitted', op, fp, undefined, row.inputDigest); await row.save({ session });
    await audit(session, current.branchId, current.user._id, op, fp, 'hfin1.payroll.submit', row._id, row.totalNetMinor);
    return payrollDTO(row, true);
  });
}

export async function decidePayrollRun(identity: JwtPayload | undefined, token: string, idValue: unknown, raw: unknown) {
  const body = objectBody(raw, ['decision', 'expectedRevision', 'expectedDigest', 'reason', 'operationId', 'branchId']);
  const id = objectId(idValue, 'Payroll run ID'), decision = enumField(body.decision, 'decision', ['approve', 'reject', 'changes_requested'] as const), expectedRevision = Number(body.expectedRevision), expectedDigest = textField(body.expectedDigest, 'expectedDigest', 64, 64), reason = reasonText(body.reason), op = operation(body.operationId);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1 || !/^[a-f\d]{64}$/.test(expectedDigest)) throw bad('Invalid expected payroll revision or digest');
  const initial = await authorizedActor(identity, token, HFIN1_CAPABILITIES.RUN_APPROVE, body.branchId);
  const fp = fingerprint('payroll.run.decision', { id: id.toHexString(), decision, expectedRevision, expectedDigest, reason });
  try {
    return await withWrite(initial, identity, token, HFIN1_CAPABILITIES.RUN_APPROVE, async (session, current) => {
      const replay = await priorOperation(session, current.branchId, current.user._id, op, fp, 'hfin1.payroll.decision');
      if (replay) { const old = await PayrollRun.findOne({ _id: replay.targetId, branchId: current.branchId }).session(session).lean(); if (!old) throw forbidden(404); return payrollDTO(old, true); }
      const row = await PayrollRun.findOne({ _id: id, branchId: current.branchId, state: 'pending' }).session(session);
      if (!row) throw forbidden(404);
      await lockUsers(session, row.items.map(x => x.userId));
      if (row.revision !== expectedRevision || row.inputDigest !== expectedDigest) throw conflict('Payroll revision or submitted digest is stale; refresh before deciding');
      if (String(row.preparedBy) === String(current.user._id) || String(row.submittedBy) === String(current.user._id) || row.totalNetMinor > current.maxAmountMinor || row.items.some((x: { userId: Types.ObjectId }) => String(x.userId) === String(current.user._id))) throw forbidden();
      await validateRunSnapshot(session, row);
      if (decision === 'approve') {
        const users = row.items.map((x: { userId: Types.ObjectId }) => x.userId);
        // Legacy payslips can belong to a prior Branch after transfer. The
        // entitlement is User + period, so collision detection uses that
        // identity scope across historical Branches.
        const legacy = await StaffPayslip.exists({ teacherId: { $in: users }, period: row.periodKey }).session(session);
        if (legacy) throw conflict('A legacy payslip period collision requires authorized review');
        const at = now();
        const itemDocs = row.items.map(x => ({
          runId: row._id, entitlementId: x.entitlementId, employmentId: x.employmentId,
          compensationRevisionId: x.compensationRevisionId, userId: x.userId, branchId: row.branchId,
          periodKey: row.periodKey, currency: x.currency, components: x.components,
          grossMinor: x.grossMinor, deductionMinor: x.deductionMinor, netMinor: x.netMinor,
          liabilityStatus: 'approved', payoutEligible: x.netMinor > 0, approvedAt: at,
        }));
        const created = await PayrollItem.insertMany(itemDocs, { session, ordered: true });
        const payslips = created.map(item => ({ userId: item.userId, branchId: item.branchId, payrollItemId: item._id, periodKey: item.periodKey, currency: item.currency, grossMinor: item.grossMinor, deductionMinor: item.deductionMinor, netMinor: item.netMinor, status: 'released', releasedAt: at, paymentStatus: 'not_recorded' }));
        await PayrollPayslip.insertMany(payslips, { session, ordered: true });
        for (const item of created) {
          const entitlement = await PayrollEntitlement.findOne({ _id: item.entitlementId, userId: item.userId, periodKey: item.periodKey, runId: row._id, state: 'claimed' }).session(session);
          if (!entitlement) throw conflict('Regular salary entitlement changed during approval');
          entitlement.state = 'approved'; entitlement.approvedItemId = item._id; entitlement.revision++; await entitlement.save({ session });
        }
        row.state = 'approved'; row.approvedBy = current.user._id; row.approvedAt = at;
      } else if (decision === 'reject') {
        row.state = 'rejected';
        await PayrollEntitlement.updateMany({ runId: row._id, state: 'claimed' }, { $set: { state: 'released' }, $inc: { revision: 1 } }, { session });
      } else row.state = 'changes_requested';
      row.revision++; appendEvent(row, current.user._id, current.user.role, decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'changes_requested', op, fp, reason, row.inputDigest); await row.save({ session });
      await audit(session, current.branchId, current.user._id, op, fp, 'hfin1.payroll.decision', row._id, row.totalNetMinor);
      return payrollDTO(row, true);
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw conflict('Payroll entitlement or payslip identity already exists');
    throw error;
  }
}

export async function cancelPayrollRun(identity: JwtPayload | undefined, token: string, idValue: unknown, raw: unknown) {
  const body = objectBody(raw, ['expectedRevision', 'reason', 'operationId', 'branchId']);
  const id = objectId(idValue, 'Payroll run ID'), expectedRevision = Number(body.expectedRevision), reason = reasonText(body.reason), op = operation(body.operationId);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw bad('Invalid expected revision');
  const initial = await authorizedActor(identity, token, HFIN1_CAPABILITIES.RUN_PREPARE, body.branchId);
  const fp = fingerprint('payroll.run.cancel', { id: id.toHexString(), expectedRevision, reason });
  return withWrite(initial, identity, token, HFIN1_CAPABILITIES.RUN_PREPARE, async (session, current) => {
    const replay = await priorOperation(session, current.branchId, current.user._id, op, fp, 'hfin1.payroll.cancel');
    if (replay) { const old = await PayrollRun.findOne({ _id: replay.targetId, branchId: current.branchId }).session(session).lean(); if (!old) throw forbidden(404); return payrollDTO(old, true); }
    const row = await PayrollRun.findOne({ _id: id, branchId: current.branchId }).session(session);
    if (!row) throw forbidden(404);
    if (row.revision !== expectedRevision || !['draft', 'validated', 'changes_requested'].includes(row.state) || String(row.preparedBy) !== String(current.user._id)) throw conflict();
    row.state = 'cancelled'; row.revision++; appendEvent(row, current.user._id, current.user.role, 'cancelled', op, fp, reason, row.inputDigest);
    await row.save({ session }); await PayrollEntitlement.updateMany({ runId: row._id, state: 'claimed' }, { $set: { state: 'released' }, $inc: { revision: 1 } }, { session });
    await audit(session, current.branchId, current.user._id, op, fp, 'hfin1.payroll.cancel', row._id);
    return payrollDTO(row, true);
  });
}

export async function listOwnPayrollPayslips(identity: JwtPayload | undefined, token: string, query: unknown) {
  const input = objectBody(query, ['cursor', 'limit']);
  const actor = await authorizedActor(identity, token, HFIN1_CAPABILITIES.PAYSLIP_VIEW_OWN);
  // Employment/payslip ownership is the access boundary; historical Branch is not used
  // to authorize another employee's data after transfer or termination.
  const limit = input.limit === undefined ? 25 : Number(input.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw bad('Invalid page size');
  const filter: Record<string, unknown> = { userId: actor.user._id };
  if (input.cursor !== undefined) filter._id = { $lt: objectId(input.cursor, 'Cursor') };
  const rows = await PayrollPayslip.find(filter).sort({ _id: -1 }).limit(limit + 1).read('primary').lean();
  await authorizedActor(identity, token, HFIN1_CAPABILITIES.PAYSLIP_VIEW_OWN);
  return { items: rows.slice(0, limit).map((r: any) => ({ id: String(r._id), payrollItemId: String(r.payrollItemId), branchId: String(r.branchId), periodKey: r.periodKey, currency: r.currency, grossMinor: r.grossMinor, deductionMinor: r.deductionMinor, netMinor: r.netMinor, status: r.status, paymentStatus: r.paymentStatus, releasedAt: r.releasedAt })), nextCursor: rows.length > limit ? String(rows[limit - 1]._id) : null };
}

export async function getOwnPayrollPayslip(identity: JwtPayload | undefined, token: string, idValue: unknown) {
  const actor = await authorizedActor(identity, token, HFIN1_CAPABILITIES.PAYSLIP_VIEW_OWN);
  const id = objectId(idValue, 'Payslip ID');
  const row = await PayrollPayslip.findOne({ _id: id, userId: actor.user._id }).read('primary').lean();
  if (!row) throw forbidden(404);
  await authorizedActor(identity, token, HFIN1_CAPABILITIES.PAYSLIP_VIEW_OWN);
  return { id: String(row._id), payrollItemId: String(row.payrollItemId), branchId: String(row.branchId), periodKey: row.periodKey, currency: row.currency, grossMinor: row.grossMinor, deductionMinor: row.deductionMinor, netMinor: row.netMinor, status: row.status, paymentStatus: row.paymentStatus, releasedAt: row.releasedAt };
}

export function listConfiguredCompensationComponents(identity: JwtPayload | undefined, token: string) {
  const actorPromise = authorizedActor(identity, token, HFIN1_CAPABILITIES.COMPENSATION_PREPARE);
  return actorPromise.then(() => parseComponentsPolicy().map(({ code, kind, maxAmountMinor }) => ({ code, kind, maxAmountMinor })));
}

function appendEvent(row: any, actorId: Types.ObjectId, role: string, action: string, op: string, fp: string, reason?: string, inputDigest?: string) {
  row.history.push({ revision: row.revision, action, actorId, actorRole: role, operationId: op, fingerprint: fp, ...(reason ? { reason } : {}), ...(inputDigest ? { inputDigest } : {}), createdAt: now() });
}

export async function hfin1Capabilities(identity: JwtPayload | undefined, token: string, requestedBranchId?: unknown) {
  const base = await authorizedActor(identity, token, undefined, requestedBranchId);
  const configured = parseAuthorities().find(g => g.userId === base.user._id.toString().toLowerCase() && g.branchId === base.branchId.toHexString());
  const capabilities = (configured?.capabilities ?? []).filter(c => eligibleFor(base.user.role, c));
  if (configured?.capabilities.includes(HFIN1_CAPABILITIES.PAYSLIP_VIEW_OWN) && eligibleFor(base.user.role, HFIN1_CAPABILITIES.PAYSLIP_VIEW_OWN) && await PayrollPayslip.exists({ userId: base.user._id }).read('primary')) capabilities.push(HFIN1_CAPABILITIES.PAYSLIP_VIEW_OWN);
  return { branchId: base.branchId.toHexString(), capabilities, maxAmountMinor: configured?.maxAmountMinor ?? null };
}

export async function listEmploymentCandidates(identity: JwtPayload | undefined, token: string, query: unknown = {}) {
  const input = objectBody(query, ['branchId', 'cursor', 'limit']);
  const actor = await authorizedActor(identity, token, HFIN1_CAPABILITIES.EMPLOYMENT_PREPARE, input.branchId);
  const limit = input.limit === undefined ? 50 : Number(input.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw bad('Invalid page size');
  const filter: Record<string, unknown> = { branchId: actor.branchId, isActive: true, role: { $in: ['teacher', 'finance', 'principal', 'gate_staff'] } };
  if (input.cursor !== undefined) filter._id = { $gt: objectId(input.cursor, 'Cursor') };
  const users = await User.collection.find(filter, { readPreference: 'primary' }).project({ _id: 1, fullName: 1, role: 1 }).sort({ _id: 1 }).limit(limit + 1).toArray();
  const rows: Array<{ id: string; displayName: string; role: string }> = [];
  for (const user of users.slice(0, limit)) {
    const existing = await StaffEmployment.exists({ userId: user._id, status: { $in: ['draft', 'pending', 'approved', 'changes_requested'] } }).read('primary');
    if (!existing) rows.push({ id: String(user._id), displayName: user.fullName, role: user.role });
  }
  await authorizedActor(identity, token, HFIN1_CAPABILITIES.EMPLOYMENT_PREPARE, actor.branchId);
  return { items: rows, nextCursor: users.length > limit ? String(users[limit - 1]._id) : null };
}

export async function listEmployment(identity: JwtPayload | undefined, token: string, query: unknown) {
  const input = objectBody(query, ['branchId', 'status', 'cursor', 'limit']);
  const initial = await authorizedActor(identity, token, HFIN1_CAPABILITIES.EMPLOYMENT_VIEW, input.branchId);
  const limit = input.limit === undefined ? 50 : Number(input.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw bad('Invalid page size');
  const filter: Record<string, unknown> = { branchId: initial.branchId, ...(input.status === undefined ? {} : { status: enumField(input.status, 'status', ['draft', 'pending', 'changes_requested', 'approved', 'rejected', 'transferred', 'terminated', 'cancelled'] as const) }) };
  if (input.cursor !== undefined) filter._id = { $lt: objectId(input.cursor, 'Cursor') };
  const rows = await StaffEmployment.find(filter).sort({ _id: -1 }).limit(limit + 1).read('primary').lean();
  await authorizedActor(identity, token, HFIN1_CAPABILITIES.EMPLOYMENT_VIEW, initial.branchId);
  return { items: rows.slice(0, limit).map(employmentDTO), nextCursor: rows.length > limit ? String(rows[limit - 1]._id) : null };
}

export async function getEmployment(identity: JwtPayload | undefined, token: string, idValue: unknown, branchValue?: unknown) {
  const id = objectId(idValue, 'Employment ID');
  const initial = await authorizedActor(identity, token, HFIN1_CAPABILITIES.EMPLOYMENT_VIEW, branchValue);
  const row = await StaffEmployment.findOne({ _id: id, branchId: initial.branchId }).read('primary').lean();
  if (!row) throw forbidden(404);
  await authorizedActor(identity, token, HFIN1_CAPABILITIES.EMPLOYMENT_VIEW, initial.branchId);
  return employmentDTO(row);
}

export async function prepareEmployment(identity: JwtPayload | undefined, token: string, raw: unknown) {
  const body = objectBody(raw, ['userId', 'effectiveFrom', 'effectiveTo', 'transferFromEmploymentId', 'reason', 'operationId', 'branchId']);
  const userId = objectId(body.userId, 'User ID');
  const effectiveFrom = canonicalDate(body.effectiveFrom, 'effective start date');
  const effectiveTo = body.effectiveTo === undefined ? undefined : canonicalDate(body.effectiveTo, 'effective end date');
  if (effectiveTo && effectiveTo < effectiveFrom) throw bad('Employment end precedes its start');
  const transferFromId = body.transferFromEmploymentId === undefined ? undefined : objectId(body.transferFromEmploymentId, 'Source employment ID');
  const reason = reasonText(body.reason), op = operation(body.operationId);
  const initial = await authorizedActor(identity, token, HFIN1_CAPABILITIES.EMPLOYMENT_PREPARE, body.branchId);
  const fp = fingerprint('employment.prepare', { userId: userId.toHexString(), branchId: initial.branchId.toHexString(), effectiveFrom, effectiveTo: effectiveTo ?? null, transferFromId: transferFromId?.toHexString() ?? null, reason });
  try {
    return await withWrite(initial, identity, token, HFIN1_CAPABILITIES.EMPLOYMENT_PREPARE, async (session, current) => {
      const replay = await priorOperation(session, current.branchId, current.user._id, op, fp, 'hfin1.employment.prepare');
      if (replay) {
        const old = await StaffEmployment.findOne({ _id: replay.targetId, branchId: current.branchId }).session(session).lean();
        if (!old) throw forbidden(404);
        return employmentDTO(old);
      }
      if (userId.equals(current.user._id)) throw forbidden();
      const target = await User.findById(userId).session(session).read('primary').lean();
      if (!target?.isActive || !employeeRoles.has(target.role)) throw forbidden(404);
      if (!transferFromId && String(target.branchId ?? '') !== current.branchId.toHexString()) throw forbidden(404);
      const related = await StaffEmployment.find({ userId, status: { $in: ['draft', 'pending', 'approved', 'changes_requested'] } }).session(session).sort({ effectiveFrom: 1 }).lean();
      const transferFrom = transferFromId ? related.find(r => r._id.equals(transferFromId) && r.status === 'approved') : undefined;
      if (transferFromId && (!transferFrom || String(transferFrom.branchId) === current.branchId.toHexString())) throw forbidden(404);
      for (const term of related) {
        if (transferFrom && term._id.equals(transferFrom._id)) continue;
        const end = term.effectiveTo ?? '9999-12-31';
        const newEnd = effectiveTo ?? '9999-12-31';
        if (term.effectiveFrom <= newEnd && end >= effectiveFrom) throw conflict('Employment dates overlap an existing term');
      }
      if (transferFrom && effectiveFrom <= transferFrom.effectiveFrom) throw conflict('Transfer must follow the current employment start');
      const id = new Types.ObjectId(), at = now();
      const [row] = await StaffEmployment.create([{
        _id: id, userId, branchId: current.branchId, eligibleRoleAtApproval: target.role,
        effectiveFrom, ...(effectiveTo ? { effectiveTo } : {}), status: 'draft', revision: 1,
        preparedBy: current.user._id, ...(transferFrom ? { transferFromEmploymentId: transferFrom._id } : {}),
        history: [{ revision: 1, action: 'prepared', actorId: current.user._id, actorRole: current.user.role, operationId: op, fingerprint: fp, reason, createdAt: at }],
      }], { session });
      await audit(session, current.branchId, current.user._id, op, fp, 'hfin1.employment.prepare', id);
      return employmentDTO(row);
    }, [userId]);
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw conflict('Employment identity or dates already exist');
    throw error;
  }
}

export async function submitEmployment(identity: JwtPayload | undefined, token: string, idValue: unknown, raw: unknown) {
  const body = objectBody(raw, ['expectedRevision', 'reason', 'operationId', 'branchId']);
  const id = objectId(idValue, 'Employment ID'), expectedRevision = Number(body.expectedRevision), reason = reasonText(body.reason), op = operation(body.operationId);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw bad('Invalid expected revision');
  const initial = await authorizedActor(identity, token, HFIN1_CAPABILITIES.EMPLOYMENT_SUBMIT, body.branchId);
  const fp = fingerprint('employment.submit', { id: id.toHexString(), expectedRevision, reason });
  return withWrite(initial, identity, token, HFIN1_CAPABILITIES.EMPLOYMENT_SUBMIT, async (session, current) => {
    const replay = await priorOperation(session, current.branchId, current.user._id, op, fp, 'hfin1.employment.submit');
    if (replay) { const row = await StaffEmployment.findOne({ _id: replay.targetId, branchId: current.branchId }).session(session).lean(); if (!row) throw forbidden(404); return employmentDTO(row); }
    const row = await StaffEmployment.findOne({ _id: id, branchId: current.branchId }).session(session);
    if (!row) throw forbidden(404);
    if (row.revision !== expectedRevision || !['draft', 'changes_requested'].includes(row.status) || String(row.preparedBy) !== String(current.user._id)) throw conflict();
    await lockUsers(session, [row.userId]);
    const target = await User.findOne({ _id: row.userId, isActive: true }).session(session).read('primary').lean();
    if (!target || target.role !== row.eligibleRoleAtApproval) throw forbidden();
    row.status = 'pending'; row.submittedBy = current.user._id; row.revision++;
    appendEvent(row, current.user._id, current.user.role, row.history.some(e => e.action === 'changes_requested') ? 'resubmitted' : 'submitted', op, fp, reason);
    await row.save({ session }); await audit(session, current.branchId, current.user._id, op, fp, 'hfin1.employment.submit', row._id);
    return employmentDTO(row);
  });
}

export async function decideEmployment(identity: JwtPayload | undefined, token: string, idValue: unknown, raw: unknown) {
  const body = objectBody(raw, ['decision', 'expectedRevision', 'reason', 'operationId', 'branchId']);
  const id = objectId(idValue, 'Employment ID'), decision = enumField(body.decision, 'decision', ['approve', 'reject', 'changes_requested'] as const), expectedRevision = Number(body.expectedRevision), reason = reasonText(body.reason), op = operation(body.operationId);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw bad('Invalid expected revision');
  const initial = await authorizedActor(identity, token, HFIN1_CAPABILITIES.EMPLOYMENT_APPROVE, body.branchId);
  const fp = fingerprint('employment.decision', { id: id.toHexString(), decision, expectedRevision, reason });
  try {
    return await withWrite(initial, identity, token, HFIN1_CAPABILITIES.EMPLOYMENT_APPROVE, async (session, current) => {
      const replay = await priorOperation(session, current.branchId, current.user._id, op, fp, 'hfin1.employment.decision');
      if (replay) { const old = await StaffEmployment.findOne({ _id: replay.targetId, branchId: current.branchId }).session(session).lean(); if (!old) throw forbidden(404); return employmentDTO(old); }
      const row = await StaffEmployment.findOne({ _id: id, branchId: current.branchId }).session(session);
      if (!row) throw forbidden(404);
      if (row.status !== 'pending') throw conflict('Employment proposal is no longer pending');
      if (row.revision !== expectedRevision) throw conflict('Employment revision is stale; refresh before deciding');
      if (String(row.preparedBy) === String(current.user._id) || String(row.userId) === String(current.user._id)) throw forbidden();
      await lockUsers(session, [row.userId]);
      const target = await User.findById(row.userId).session(session).read('primary').lean();
      if (!target?.isActive || target.role !== row.eligibleRoleAtApproval) throw forbidden();
      const sourceTerm = row.transferFromEmploymentId
        ? await StaffEmployment.findById(row.transferFromEmploymentId).session(session).select('branchId').lean()
        : null;
      if (String(target.branchId ?? '') !== String(sourceTerm?.branchId ?? row.branchId)) throw conflict('Employment User Branch changed; refresh the proposal');
      if (decision === 'approve') {
        const all = await StaffEmployment.find({ userId: row.userId, status: { $in: ['draft', 'pending', 'approved', 'changes_requested'] }, _id: { $ne: row._id } }).session(session);
        const oldTerm = row.transferFromEmploymentId ? all.find(x => x._id.equals(row.transferFromEmploymentId)) : undefined;
        if (row.transferFromEmploymentId && (!oldTerm || oldTerm.status !== 'approved' || row.effectiveFrom <= oldTerm.effectiveFrom || String(oldTerm.branchId) === String(row.branchId))) throw conflict('Transfer source is no longer valid');
  if (oldTerm) {
          const sourceBranch = await Branch.findOne({ _id: oldTerm.branchId, isActive: true }).session(session).read('primary').lean();
          const sourceGrant = parseAuthorities().find(g => g.userId === current.user._id.toString().toLowerCase() && g.branchId === String(oldTerm.branchId).toLowerCase() && g.capabilities.includes(HFIN1_CAPABILITIES.EMPLOYMENT_APPROVE));
          if (!sourceBranch || !sourceGrant || !eligibleFor(current.user.role, HFIN1_CAPABILITIES.EMPLOYMENT_APPROVE)) throw forbidden();
        }
        for (const term of all) {
          if (oldTerm && term._id.equals(oldTerm._id)) continue;
          const end = term.effectiveTo ?? '9999-12-31';
          const rowEnd = row.effectiveTo ?? '9999-12-31';
          if (term.effectiveFrom <= rowEnd && end >= row.effectiveFrom) throw conflict('Employment dates overlap an existing term');
        }
        if (oldTerm) {
          const dayBefore = new Date(Date.parse(`${row.effectiveFrom}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
          if (oldTerm.effectiveTo && oldTerm.effectiveTo < dayBefore) throw conflict('Transfer source has already ended');
          oldTerm.effectiveTo = dayBefore; oldTerm.status = 'transferred'; oldTerm.revision++;
          appendEvent(oldTerm, current.user._id, current.user.role, 'transferred', op, fp, reason);
          await oldTerm.save({ session });
          await User.updateOne({ _id: target._id, isActive: true }, { $set: { branchId: row.branchId } }, { session, runValidators: true });
        }
        row.status = 'approved'; row.approvedBy = current.user._id; row.approvedAt = now();
      } else row.status = decision === 'reject' ? 'rejected' : 'changes_requested';
      row.revision++;
      appendEvent(row, current.user._id, current.user.role, decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'changes_requested', op, fp, reason);
      await row.save({ session });
      await audit(session, current.branchId, current.user._id, op, fp, 'hfin1.employment.decision', row._id);
      return employmentDTO(row);
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw conflict('One active employment term already exists for this User');
    throw error;
  }
}

export async function terminateEmployment(identity: JwtPayload | undefined, token: string, idValue: unknown, raw: unknown) {
  const body = objectBody(raw, ['effectiveTo', 'expectedRevision', 'reason', 'operationId', 'branchId']);
  const id = objectId(idValue, 'Employment ID'), effectiveTo = canonicalDate(body.effectiveTo, 'termination date'), expectedRevision = Number(body.expectedRevision), reason = reasonText(body.reason), op = operation(body.operationId);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw bad('Invalid expected revision');
  const initial = await authorizedActor(identity, token, HFIN1_CAPABILITIES.EMPLOYMENT_APPROVE, body.branchId);
  const fp = fingerprint('employment.terminate', { id: id.toHexString(), effectiveTo, expectedRevision, reason });
  return withWrite(initial, identity, token, HFIN1_CAPABILITIES.EMPLOYMENT_APPROVE, async (session, current) => {
    const replay = await priorOperation(session, current.branchId, current.user._id, op, fp, 'hfin1.employment.terminate');
    if (replay) { const old = await StaffEmployment.findOne({ _id: replay.targetId, branchId: current.branchId }).session(session).lean(); if (!old) throw forbidden(404); return employmentDTO(old); }
    const row = await StaffEmployment.findOne({ _id: id, branchId: current.branchId, status: 'approved' }).session(session);
    if (!row) throw forbidden(404);
    if (row.revision !== expectedRevision || String(row.userId) === String(current.user._id)) throw conflict();
    await lockUsers(session, [row.userId]);
    const employee = await User.findOne({ _id: row.userId, isActive: true }).session(session).read('primary').lean();
    if (!employee || employee.role !== row.eligibleRoleAtApproval || String(employee.branchId ?? '') !== String(row.branchId)) throw conflict('Employment authority changed; refresh before termination');
    if (effectiveTo < row.effectiveFrom || (row.effectiveTo && effectiveTo > row.effectiveTo)) throw bad('Termination date is outside the employment term');
    row.effectiveTo = effectiveTo; row.status = 'terminated'; row.revision++;
    appendEvent(row, current.user._id, current.user.role, 'terminated', op, fp, reason);
    await row.save({ session });
    await audit(session, current.branchId, current.user._id, op, fp, 'hfin1.employment.terminate', row._id);
    return employmentDTO(row);
  });
}

function calculateComponents(value: unknown) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 40) throw bad('At least one bounded compensation component is required');
  const policy = parseComponentsPolicy();
  if (!policy.length) throw new RequestContractError(503, 'Compensation component policy is not configured');
  const components: MoneyComponent[] = [];
  const seen = new Set<string>();
  let gross = 0n, deductions = 0n;
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw bad('Invalid compensation component');
    const x = raw as Record<string, unknown>;
    if (Object.keys(x).sort().join(',') !== 'amountMinor,code,kind' || typeof x.code !== 'string' || !Number.isSafeInteger(x.amountMinor) || Number(x.amountMinor) < 0) throw bad('Invalid compensation component');
    const allowed = policy.find(p => p.code === x.code && p.kind === x.kind);
    if (!allowed || seen.has(x.code) || Number(x.amountMinor) > allowed.maxAmountMinor) throw bad('Unsupported or duplicate compensation component');
    seen.add(x.code);
    components.push({ code: x.code, kind: allowed.kind, amountMinor: Number(x.amountMinor) });
    if (allowed.kind === 'earning') gross += BigInt(Number(x.amountMinor));
    else deductions += BigInt(Number(x.amountMinor));
  }
  const net = gross - deductions;
  if (gross > BigInt(Number.MAX_SAFE_INTEGER) || deductions > BigInt(Number.MAX_SAFE_INTEGER) || net < 0n || net > BigInt(Number.MAX_SAFE_INTEGER)) throw bad('Compensation total is outside the supported range');
  return { components, grossMinor: Number(gross), deductionMinor: Number(deductions), netMinor: Number(net), currency: 'PKR' as const };
}

export async function listCompensation(identity: JwtPayload | undefined, token: string, query: unknown) {
  const input = objectBody(query, ['employmentId', 'status', 'cursor', 'limit']);
  const employmentId = objectId(input.employmentId, 'Employment ID');
  const initial = await authorizedActor(identity, token, HFIN1_CAPABILITIES.COMPENSATION_VIEW);
  const employment = await StaffEmployment.findOne({ _id: employmentId, branchId: initial.branchId }).read('primary').lean();
  if (!employment) throw forbidden(404);
  const limit = input.limit === undefined ? 50 : Number(input.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw bad('Invalid page size');
  const filter: Record<string, unknown> = { employmentId, branchId: initial.branchId, ...(input.status === undefined ? {} : { status: enumField(input.status, 'status', ['draft', 'pending', 'changes_requested', 'approved', 'rejected', 'superseded', 'cancelled'] as const) }) };
  if (input.cursor !== undefined) filter._id = { $lt: objectId(input.cursor, 'Cursor') };
  const rows = await CompensationRevision.find(filter).sort({ _id: -1 }).limit(limit + 1).read('primary').lean();
  await authorizedActor(identity, token, HFIN1_CAPABILITIES.COMPENSATION_VIEW);
  return { items: rows.slice(0, limit).map(compensationDTO), nextCursor: rows.length > limit ? String(rows[limit - 1]._id) : null };
}

export async function prepareCompensation(identity: JwtPayload | undefined, token: string, raw: unknown) {
  const body = objectBody(raw, ['employmentId', 'effectiveFrom', 'components', 'supersedesRevisionId', 'reason', 'operationId']);
  const employmentId = objectId(body.employmentId, 'Employment ID'), effectiveFrom = canonicalDate(body.effectiveFrom, 'effective date'), calculation = calculateComponents(body.components), reason = reasonText(body.reason), op = operation(body.operationId);
  const initial = await authorizedActor(identity, token, HFIN1_CAPABILITIES.COMPENSATION_PREPARE);
  if (calculation.netMinor > initial.maxAmountMinor) throw forbidden();
  const fp = fingerprint('compensation.prepare', { employmentId: employmentId.toHexString(), effectiveFrom, ...calculation, reason });
  return withWrite(initial, identity, token, HFIN1_CAPABILITIES.COMPENSATION_PREPARE, async (session, current) => {
    if (calculation.netMinor > current.maxAmountMinor) throw forbidden();
    const replay = await priorOperation(session, current.branchId, current.user._id, op, fp, 'hfin1.compensation.prepare');
    if (replay) { const old = await CompensationRevision.findOne({ _id: replay.targetId, branchId: current.branchId }).session(session).lean(); if (!old) throw forbidden(404); return compensationDTO(old); }
    const employment = await StaffEmployment.findOne({ _id: employmentId, branchId: current.branchId, status: 'approved' }).session(session).lean();
    if (!employment || effectiveFrom < employment.effectiveFrom || (employment.effectiveTo && effectiveFrom > employment.effectiveTo)) throw forbidden(404);
    await lockUsers(session, [employment.userId]);
    const employee = await User.findOne({ _id: employment.userId, isActive: true }).session(session).read('primary').lean();
    if (!employee || employee.role !== employment.eligibleRoleAtApproval || String(employee.branchId ?? '') !== String(employment.branchId)) throw conflict('Employment authority changed; refresh before preparing compensation');
    const previous = await CompensationRevision.find({ employmentId, status: 'approved' }).session(session).sort({ effectiveFrom: -1, revisionNumber: -1 }).limit(1).lean();
    const nextRevision = await CompensationRevision.countDocuments({ employmentId }).session(session) + 1;
    if (previous[0] && effectiveFrom <= previous[0].effectiveFrom) throw conflict('Compensation revisions must advance by effective date');
    const supersedes = previous[0]?._id;
    if (body.supersedesRevisionId !== undefined && String(objectId(body.supersedesRevisionId, 'Superseded revision ID')) !== String(supersedes ?? '')) throw conflict('Compensation basis changed; refresh before preparing');
    const id = new Types.ObjectId();
    const [row] = await CompensationRevision.create([{
      _id: id, employmentId, userId: employment.userId, branchId: current.branchId,
      revision: 1, revisionNumber: nextRevision, effectiveFrom, ...calculation,
      ...(supersedes ? { supersedesRevisionId: supersedes } : {}),
      status: 'draft', preparedBy: current.user._id,
      history: [{ revision: 1, action: 'prepared', actorId: current.user._id, actorRole: current.user.role, operationId: op, fingerprint: fp, reason, createdAt: now() }],
    }], { session });
    await audit(session, current.branchId, current.user._id, op, fp, 'hfin1.compensation.prepare', id, calculation.netMinor);
    return compensationDTO(row);
  });
}

export async function submitCompensation(identity: JwtPayload | undefined, token: string, idValue: unknown, raw: unknown) {
  const body = objectBody(raw, ['expectedRevision', 'reason', 'operationId']);
  const id = objectId(idValue, 'Compensation ID'), expectedRevision = Number(body.expectedRevision), reason = reasonText(body.reason), op = operation(body.operationId);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw bad('Invalid expected revision');
  const initial = await authorizedActor(identity, token, HFIN1_CAPABILITIES.COMPENSATION_SUBMIT);
  const fp = fingerprint('compensation.submit', { id: id.toHexString(), expectedRevision, reason });
  return withWrite(initial, identity, token, HFIN1_CAPABILITIES.COMPENSATION_SUBMIT, async (session, current) => {
    const replay = await priorOperation(session, current.branchId, current.user._id, op, fp, 'hfin1.compensation.submit');
    if (replay) { const old = await CompensationRevision.findOne({ _id: replay.targetId, branchId: current.branchId }).session(session).lean(); if (!old) throw forbidden(404); return compensationDTO(old); }
    const row = await CompensationRevision.findOne({ _id: id, branchId: current.branchId }).session(session);
    if (!row) throw forbidden(404);
    if (row.revision !== expectedRevision || row.status !== 'draft' || String(row.preparedBy) !== String(current.user._id)) throw conflict();
    const employment = await StaffEmployment.findOne({ _id: row.employmentId, branchId: current.branchId, status: 'approved' }).session(session).lean();
    if (!employment || employment.userId.toString() !== row.userId.toString() || row.effectiveFrom < employment.effectiveFrom || (employment.effectiveTo && row.effectiveFrom > employment.effectiveTo)) throw forbidden();
    await lockUsers(session, [employment.userId]);
    const employee = await User.findOne({ _id: employment.userId, isActive: true }).session(session).read('primary').lean();
    if (!employee || employee.role !== employment.eligibleRoleAtApproval || String(employee.branchId ?? '') !== String(employment.branchId)) throw conflict('Employment authority changed; refresh before submission');
    row.status = 'pending'; row.submittedBy = current.user._id; row.revision++;
    appendEvent(row, current.user._id, current.user.role, 'submitted', op, fp, reason);
    await row.save({ session }); await audit(session, current.branchId, current.user._id, op, fp, 'hfin1.compensation.submit', row._id, row.netMinor);
    return compensationDTO(row);
  });
}

export async function decideCompensation(identity: JwtPayload | undefined, token: string, idValue: unknown, raw: unknown) {
  const body = objectBody(raw, ['decision', 'expectedRevision', 'reason', 'operationId']);
  const id = objectId(idValue, 'Compensation ID'), decision = enumField(body.decision, 'decision', ['approve', 'reject'] as const), expectedRevision = Number(body.expectedRevision), reason = reasonText(body.reason), op = operation(body.operationId);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw bad('Invalid expected revision');
  const initial = await authorizedActor(identity, token, HFIN1_CAPABILITIES.COMPENSATION_APPROVE);
  const fp = fingerprint('compensation.decision', { id: id.toHexString(), decision, expectedRevision, reason });
  return withWrite(initial, identity, token, HFIN1_CAPABILITIES.COMPENSATION_APPROVE, async (session, current) => {
    const replay = await priorOperation(session, current.branchId, current.user._id, op, fp, 'hfin1.compensation.decision');
    if (replay) { const old = await CompensationRevision.findOne({ _id: replay.targetId, branchId: current.branchId }).session(session).lean(); if (!old) throw forbidden(404); return compensationDTO(old); }
    const row = await CompensationRevision.findOne({ _id: id, branchId: current.branchId, status: 'pending' }).session(session);
    if (!row) throw forbidden(404);
    if (row.revision !== expectedRevision) throw conflict('Compensation revision is stale; refresh before deciding');
    if (String(row.preparedBy) === String(current.user._id) || String(row.userId) === String(current.user._id) || row.netMinor > current.maxAmountMinor) throw forbidden();
    const employment = await StaffEmployment.findOne({ _id: row.employmentId, branchId: current.branchId, status: 'approved' }).session(session).lean();
    if (!employment) throw forbidden();
    await lockUsers(session, [employment.userId]);
    const employee = await User.findOne({ _id: employment.userId, isActive: true }).session(session).read('primary').lean();
    if (!employee || employee.role !== employment.eligibleRoleAtApproval || String(employee.branchId ?? '') !== String(employment.branchId)) throw conflict('Employment authority changed; refresh before decision');
    if (decision === 'approve') {
      const latest = await CompensationRevision.findOne({ employmentId: row.employmentId, status: 'approved' }).session(session).sort({ effectiveFrom: -1, revisionNumber: -1 }).lean();
      if ((latest && String(row.supersedesRevisionId ?? '') !== String(latest._id)) || (!latest && row.supersedesRevisionId)) throw conflict('Compensation basis changed; prepare a fresh revision');
      const later = await CompensationRevision.exists({ employmentId: row.employmentId, status: 'approved', effectiveFrom: { $gte: row.effectiveFrom } }).session(session);
      if (later) throw conflict('An approved compensation interval already exists');
      row.status = 'approved'; row.approvedBy = current.user._id; row.approvedAt = now();
    } else row.status = 'rejected';
    row.revision++;
    appendEvent(row, current.user._id, current.user.role, decision === 'approve' ? 'approved' : 'rejected', op, fp, reason);
    await row.save({ session }); await audit(session, current.branchId, current.user._id, op, fp, 'hfin1.compensation.decision', row._id, row.netMinor);
    return compensationDTO(row);
  });
}
