import { apiClient } from '../api/apiClient';

export type Hfin1Capability =
  | 'staff.employment.view' | 'staff.employment.prepare' | 'staff.employment.submit' | 'staff.employment.approve'
  | 'payroll.compensation.view' | 'payroll.compensation.prepare' | 'payroll.compensation.submit' | 'payroll.compensation.approve'
  | 'payroll.run.view' | 'payroll.run.prepare' | 'payroll.run.submit' | 'payroll.run.approve' | 'staff.payslip.viewOwn';
export type Hfin1Capabilities = { branchId: string; capabilities: Hfin1Capability[]; maxAmountMinor: number | null };
export type Hfin1History = { revision: number; action: string; actorId: string; actorRole: string; reason: string | null; at: string; inputDigest: string | null }[];
export type EmploymentView = { id: string; userId: string; branchId: string; eligibleRoleAtApproval: string; effectiveFrom: string; effectiveTo: string | null; status: string; revision: number; history: Hfin1History };
export type CompensationView = { id: string; employmentId: string; userId: string; branchId: string; revision: number; revisionNumber: number; effectiveFrom: string; currency: 'PKR'; components: {code:string;kind:'earning'|'deduction';amountMinor:number}[]; grossMinor:number; deductionMinor:number; netMinor:number; status:string; history:Hfin1History };
export type PayrollRunView = { id:string;branchId:string;periodKey:string;periodStart:string;periodEnd:string;runAttempt:number;revision:number;state:string;currency:'PKR';itemCount:number;totalGrossMinor:number;totalDeductionMinor:number;totalNetMinor:number;inputDigest:string;ruleVersion:string;history:Hfin1History;items?: {userId:string;employmentId:string;compensationRevisionId:string;entitlementId:string;employmentRevision:number;compensationRevision:number;currency:'PKR';components:{code:string;kind:'earning'|'deduction';amountMinor:number}[];grossMinor:number;deductionMinor:number;netMinor:number}[] };
export type PayslipView = {id:string;payrollItemId:string;branchId:string;periodKey:string;currency:'PKR';grossMinor:number;deductionMinor:number;netMinor:number;status:'released';paymentStatus:'not_recorded';releasedAt:string};
type Page<T> = {items:T[];nextCursor:string|null};
const base = '/hfin1';
async function get<T>(path:string, token:string):Promise<T>{return (await apiClient.request<{success:boolean;data:T}>(`${base}${path}`,{token})).data;}
async function post<T>(path:string, token:string, body:unknown):Promise<T>{return (await apiClient.request<{success:boolean;data:T}>(`${base}${path}`,{method:'POST',token,body})).data;}
const branchQuery=(branchId?:string)=>branchId?`?branchId=${encodeURIComponent(branchId)}`:'';
export const hfin1PayrollService={
  capabilities:(token:string,branchId?:string)=>get<Hfin1Capabilities>(`/capabilities${branchQuery(branchId)}`,token),
  candidates:(token:string,branchId?:string,cursor?:string|null)=>get<Page<{id:string;displayName:string;role:string}>>(`/employment-candidates?${new URLSearchParams({...(branchId?{branchId}:{}),...(cursor?{cursor}:{})}).toString()}`,token),
  employments:(token:string,branchId?:string,status?:string)=>get<Page<EmploymentView>>(`/employments?${new URLSearchParams({...(branchId?{branchId}:{}),...(status?{status}:{})}).toString()}`,token),
  prepareEmployment:(token:string,body:unknown)=>post<EmploymentView>('/employments',token,body),
  employmentAction:(token:string,id:string,action:'submit'|'decision'|'terminate',body:unknown)=>post<EmploymentView>(`/employments/${encodeURIComponent(id)}/${action}`,token,body),
  components:(token:string)=>get<{code:string;kind:'earning'|'deduction';maxAmountMinor:number}[]>('/compensation-components',token),
  compensation:(token:string,employmentId:string,status?:string)=>get<Page<CompensationView>>(`/employments/${encodeURIComponent(employmentId)}/compensation?${status?`status=${encodeURIComponent(status)}`:''}`,token),
  prepareCompensation:(token:string,body:unknown)=>post<CompensationView>('/compensation',token,body),
  compensationAction:(token:string,id:string,action:'submit'|'decision',body:unknown)=>post<CompensationView>(`/compensation/${encodeURIComponent(id)}/${action}`,token,body),
  runs:(token:string,branchId?:string,status?:string)=>get<Page<PayrollRunView>>(`/payroll-runs?${new URLSearchParams({...(branchId?{branchId}:{}),...(status?{status}:{})}).toString()}`,token),
  run:(token:string,id:string,branchId?:string)=>get<PayrollRunView>(`/payroll-runs/${encodeURIComponent(id)}${branchQuery(branchId)}`,token),
  prepareRun:(token:string,body:unknown)=>post<PayrollRunView>('/payroll-runs',token,body),
  runAction:(token:string,id:string,action:'validate'|'submit'|'decision'|'cancel',body:unknown)=>post<PayrollRunView>(`/payroll-runs/${encodeURIComponent(id)}/${action}`,token,body),
  payslips:(token:string)=>get<Page<PayslipView>>('/my/payslips',token),
};
