import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { RouteProp } from '@react-navigation/native';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../services/api/apiClient';
import { hfin1PayrollService as service, type CompensationView, type EmploymentView, type Hfin1Capability, type Hfin1Capabilities, type PayrollRunView } from '../../services/finance/hfin1PayrollService';
import { Button, SectionCard, DashboardStateCard } from '../../components/hiraDashboard';
import { colors, spacing, typography } from '../../theme/hiraDashboard';

type RouteShape = { Hfin1Payroll: { branchId?: string } | undefined };
type Pane = 'Employment' | 'Compensation' | 'Payroll' | 'Payslips';
const monthInKarachi = () => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  return `${parts.find(p => p.type === 'year')?.value}-${parts.find(p => p.type === 'month')?.value}`;
};
const minor = (amount: number) => `PKR ${(amount / 100).toFixed(2)}`;
const message = (error: unknown) => error instanceof ApiError && error.status === 403 ? 'This financial action or record is unavailable.' : error instanceof ApiError && error.status === 404 ? 'This financial record is unavailable.' : error instanceof ApiError && error.status === 409 ? 'The record changed. Refresh and review before trying again.' : error instanceof ApiError && error.status === 503 ? 'Required payroll configuration is unavailable.' : error instanceof ApiError && error.status === 401 ? 'Your session is unavailable. Sign in again.' : 'The request could not be completed. Check the connection and retry.';
const makeOperationId = () => `hfin1_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;

export default function Hfin1PayrollScreen({route}: {route?:RouteProp<RouteShape, 'Hfin1Payroll'>}) {
  const { user, accessToken } = useAuth();
  if (!user || !accessToken) return null;
  const branchId=route?.params?.branchId;
  return <Workspace key={`${user.id}:${user.role}:${accessToken}:${branchId ?? ''}`} token={accessToken} role={user.role} branchId={branchId} />;
}

function Workspace({ token, role, branchId }: { token: string; role: string; branchId?: string }) {
  const [capabilities, setCapabilities] = useState<Hfin1Capabilities | null>(null);
  const [pane, setPane] = useState<Pane>('Employment');
  const [employees, setEmployees] = useState<EmploymentView[]>([]);
  const [candidates, setCandidates] = useState<Array<{id:string;displayName:string;role:string}>>([]);
  const [candidateCursor, setCandidateCursor] = useState<string | null>(null);
  const [selectedEmployment, setSelectedEmployment] = useState<string>('');
  const [compensations, setCompensations] = useState<CompensationView[]>([]);
  const [runs, setRuns] = useState<PayrollRunView[]>([]);
  const [runDetails, setRunDetails] = useState<Record<string, PayrollRunView>>({});
  const [payslips, setPayslips] = useState<Array<{id:string;periodKey:string;currency:string;grossMinor:number;deductionMinor:number;netMinor:number;status:string;paymentStatus:string}>>([]);
  const [components, setComponents] = useState<Array<{code:string;kind:'earning'|'deduction';maxAmountMinor:number}>>([]);
  const [period, setPeriod] = useState(monthInKarachi());
  const [startDate, setStartDate] = useState('2026-01-01');
  const [endDate, setEndDate] = useState('');
  const [earnings, setEarnings] = useState('');
  const [deductions, setDeductions] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const sequence = useRef(0);
  const locked = useRef(false);
  const operations = useRef<Record<string,string>>({});
  const has = useCallback((cap: Hfin1Capability) => capabilities?.capabilities.includes(cap) ?? false, [capabilities]);

  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    setLoading(true); setError(''); setFeedback(''); setCapabilities(null); setEmployees([]); setRuns([]); setCompensations([]); setCandidates([]); setCandidateCursor(null); setRunDetails({}); setPayslips([]);
    try {
      const caps = await service.capabilities(token, branchId);
      if (request !== sequence.current) return;
      setCapabilities(caps);
      const allowed: Pane[] = [];
      if (caps.capabilities.some(x => x.startsWith('staff.employment.'))) allowed.push('Employment');
      if (caps.capabilities.some(x => x.startsWith('payroll.compensation.'))) allowed.push('Compensation');
      if (caps.capabilities.some(x => x.startsWith('payroll.run.'))) allowed.push('Payroll');
      if (caps.capabilities.includes('staff.payslip.viewOwn')) allowed.push('Payslips');
      if (!allowed.includes(pane)) setPane(allowed[0] ?? 'Employment');
      const work: Promise<void>[] = [];
      if (caps.capabilities.includes('staff.employment.view')) work.push(service.employments(token, branchId).then(page => { if (request === sequence.current) setEmployees(page.items); }));
      if (caps.capabilities.includes('staff.employment.prepare')) work.push(service.candidates(token, branchId).then(page => { if (request === sequence.current) { setCandidates(page.items); setCandidateCursor(page.nextCursor); } }));
      if (caps.capabilities.includes('payroll.run.view')) work.push(service.runs(token, branchId).then(page => { if (request === sequence.current) setRuns(page.items); }));
      if (caps.capabilities.includes('payroll.compensation.prepare')) work.push(service.components(token).then(items => { if (request === sequence.current) setComponents(items); }));
      if (caps.capabilities.includes('staff.payslip.viewOwn')) work.push(service.payslips(token).then(page => { if (request === sequence.current) setPayslips(page.items); }));
      await Promise.all(work);
      if (request === sequence.current) setError('');
    } catch (failure) { if (request === sequence.current) setError(message(failure)); }
    finally { if (request === sequence.current) setLoading(false); }
  }, [token, branchId, pane]);
  useEffect(() => { const requestSequence = sequence; refresh(); return () => { requestSequence.current++; }; }, [refresh]);

  const runAction = async <T,>(key: string, payload: unknown, action: (operationId:string) => Promise<T>, success: (value:T)=>void) => {
    if (locked.current) return;
    locked.current = true; setBusy(true); setFeedback('');
    const opKey = `${key}:${JSON.stringify(payload)}`;
    const operationId = operations.current[opKey] ?? makeOperationId();
    operations.current[opKey] = operationId;
    try { const value = await action(operationId); delete operations.current[opKey]; success(value); await refresh(); }
    catch (failure) {
      setFeedback(message(failure));
      if (failure instanceof ApiError && [401, 403, 404].includes(failure.status)) {
        setEmployees([]); setRuns([]); setCompensations([]); setCandidates([]); setPayslips([]); setCapabilities(null);
        await refresh();
      }
    }
    finally { locked.current = false; setBusy(false); }
  };
  const branchPayload = branchId ? { branchId } : {};
  const loadMoreCandidates = async () => {
    const cursor = candidateCursor;
    const request = sequence.current;
    if (!cursor || busy) return;
    try { const page = await service.candidates(token, branchId, cursor); if (request === sequence.current) { setCandidates(current => [...current, ...page.items]); setCandidateCursor(page.nextCursor); } }
    catch (failure) { if (request === sequence.current) setFeedback(message(failure)); }
  };
  const employmentDecision = (row: EmploymentView, decision: 'approve'|'reject'|'changes_requested') => runAction('employment-decision', {id:row.id,revision:row.revision,decision}, op => service.employmentAction(token,row.id,'decision',{...branchPayload,decision,expectedRevision:row.revision,reason:`${decision} by authorized reviewer`,operationId:op}), () => setFeedback('Employment review updated.'));
  const compensationDecision = (row: CompensationView, decision: 'approve'|'reject') => runAction('compensation-decision',{id:row.id,revision:row.revision,decision},op=>service.compensationAction(token,row.id,'decision',{decision,expectedRevision:row.revision,reason:`${decision} by authorized reviewer`,operationId:op}),()=>setFeedback('Compensation review updated.'));
  const payrollDecision = (row: PayrollRunView, decision: 'approve'|'reject'|'changes_requested') => runAction('payroll-decision',{id:row.id,revision:row.revision,digest:row.inputDigest,decision},op=>service.runAction(token,row.id,'decision',{...branchPayload,decision,expectedRevision:row.revision,expectedDigest:row.inputDigest,reason:`${decision} by authorized reviewer`,operationId:op}),()=>setFeedback('Payroll review updated.'));

  return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
    <Text style={styles.title}>Employment and payroll · {role.replaceAll('_', ' ')}</Text>
    <Text style={styles.note}>Administrative salary records only. No payment is sent or recorded by this workflow.</Text>
    {branchId ? <Text style={styles.scope}>Selected Branch: {branchId}</Text> : null}
    <DashboardStateCard loading={loading} error={error || null} onRetry={refresh} />
    {feedback ? <Text accessibilityRole="alert" style={styles.feedback}>{feedback}</Text> : null}
    {!loading && capabilities ? <>
      <View style={styles.tabs}>{(['Employment','Compensation','Payroll','Payslips'] as Pane[]).filter(item => item === 'Payslips' ? capabilities.capabilities.includes('staff.payslip.viewOwn' as Hfin1Capability) : item === 'Employment' ? capabilities.capabilities.some(x=>x.startsWith('staff.employment.')) : item === 'Compensation' ? capabilities.capabilities.some(x=>x.startsWith('payroll.compensation.')) : capabilities.capabilities.some(x=>x.startsWith('payroll.run.'))).map(item=><Button key={item} title={item} variant={pane===item?'primary':'secondary'} onPress={()=>setPane(item)} disabled={busy}/> )}</View>
      {pane==='Employment' ? <>
        {has('staff.employment.prepare') ? <SectionCard title="Prepare employment">
          <Text style={styles.note}>Only existing active canonical accounts are listed. No account is created here.</Text>
          <TextInput accessibilityLabel="Employment start date" placeholder="Effective start YYYY-MM-DD" value={startDate} onChangeText={setStartDate} style={styles.input}/>
          {candidates.map(candidate=><Button key={candidate.id} title={`${candidate.displayName} · ${candidate.role}`} variant="secondary" disabled={busy} onPress={()=>runAction('employment-prepare',{userId:candidate.id,startDate},op=>service.prepareEmployment(token,{...branchPayload,userId:candidate.id,effectiveFrom:startDate,reason:'Employment preparation',operationId:op}),row=>setFeedback(`Employment draft created · ${row.status}`))}/>)}
          {candidateCursor ? <Button title="Load more eligible accounts" variant="secondary" disabled={busy} onPress={loadMoreCandidates}/> : null}
          {!candidates.length ? <Text style={styles.note}>No eligible unlinked staff accounts are available in this scope.</Text> : null}
        </SectionCard> : null}
        <SectionCard title="Employment records">
          {!employees.length ? <Text style={styles.note}>No employment records are available in the authorized scope.</Text> : employees.map(row=><View key={row.id} style={styles.card}>
            <Text style={styles.cardTitle}>{row.eligibleRoleAtApproval} · {row.status}</Text><Text style={styles.note}>Effective {row.effectiveFrom}{row.effectiveTo?` through ${row.effectiveTo}`:''} · Revision {row.revision}</Text>
            {row.status==='draft' && has('staff.employment.submit') ? <Button title="Submit for review" variant="secondary" disabled={busy} onPress={()=>runAction('employment-submit',{id:row.id,revision:row.revision},op=>service.employmentAction(token,row.id,'submit',{...branchPayload,expectedRevision:row.revision,reason:'Submitted for review',operationId:op}),()=>setFeedback('Employment submitted for independent review.'))}/> : null}
            {row.status==='pending' && has('staff.employment.approve') ? <View style={styles.actions}><Button title="Approve employment" variant="primary" disabled={busy} onPress={()=>employmentDecision(row,'approve')}/><Button title="Reject" variant="secondary" disabled={busy} onPress={()=>employmentDecision(row,'reject')}/><Button title="Request changes" variant="secondary" disabled={busy} onPress={()=>employmentDecision(row,'changes_requested')}/></View> : null}
            {row.status==='approved' && has('staff.employment.approve') ? <><TextInput accessibilityLabel="Employment termination effective date" placeholder="Termination date YYYY-MM-DD" value={endDate} onChangeText={setEndDate} style={styles.input}/><Button title="Record termination" variant="secondary" disabled={busy || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)} onPress={()=>runAction('employment-terminate',{id:row.id,revision:row.revision,effectiveTo:endDate},op=>service.employmentAction(token,row.id,'terminate',{...branchPayload,effectiveTo:endDate,expectedRevision:row.revision,reason:'Employment termination',operationId:op}),()=>setFeedback('Employment term closed. Existing liabilities remain unchanged.'))}/></> : null}
            {row.status==='approved' && has('payroll.compensation.view') ? <Button title="View compensation" variant="secondary" disabled={busy} onPress={async()=>{setSelectedEmployment(row.id);setPane('Compensation');try{setCompensations((await service.compensation(token,row.id)).items);}catch(e){setFeedback(message(e));}}}/> : null}
          </View>)}
        </SectionCard>
      </> : null}
      {pane==='Compensation' ? <>
        <SectionCard title="Approved employment records">
          {employees.filter(row=>row.status==='approved').map(row=><Button key={row.id} title={`${row.eligibleRoleAtApproval} · ${row.effectiveFrom} · ${row.id===selectedEmployment?'Selected':'Select'}`} variant={row.id===selectedEmployment?'primary':'secondary'} onPress={()=>{setSelectedEmployment(row.id);service.compensation(token,row.id).then(page=>setCompensations(page.items)).catch(e=>setFeedback(message(e)));}}/>)}
        </SectionCard>
        {has('payroll.compensation.prepare') ? <SectionCard title="Prepare compensation revision">
          {!selectedEmployment ? <Text style={styles.note}>Select an approved employment record above.</Text> : null}
          <TextInput accessibilityLabel="Compensation effective date" placeholder="Effective date YYYY-MM-DD" value={startDate} onChangeText={setStartDate} style={styles.input}/>
          <TextInput accessibilityLabel="Earning minor units" keyboardType="number-pad" placeholder="Earning amount in minor units" value={earnings} onChangeText={setEarnings} style={styles.input}/>
          <TextInput accessibilityLabel="Deduction minor units" keyboardType="number-pad" placeholder="Deduction amount in minor units" value={deductions} onChangeText={setDeductions} style={styles.input}/>
          <Text style={styles.note}>Configured earning and deduction types: {components.map(x=>x.code).join(', ') || 'unavailable'}. Gross, deduction and net are calculated by the server.</Text>
          <Button title="Prepare compensation draft" disabled={busy || !selectedEmployment || !earnings || Number(earnings)<0 || (deductions!=='' && Number(deductions)<0)} onPress={()=>{const payload={employmentId:selectedEmployment,effectiveFrom:startDate,components:[{code:components.find(c=>c.kind==='earning')?.code,kind:'earning',amountMinor:Number(earnings)},...(deductions? [{code:components.find(c=>c.kind==='deduction')?.code,kind:'deduction',amountMinor:Number(deductions)}]:[])]};runAction('compensation-prepare',payload,op=>service.prepareCompensation(token,{...payload,reason:'Compensation preparation',operationId:op}),row=>setFeedback(`Compensation draft created · ${minor(row.netMinor)}`));}}/>
        </SectionCard> : null}
        <SectionCard title="Compensation history">
          {!selectedEmployment ? <Text style={styles.note}>Select an approved employment record in the Employment section to view its compensation revisions.</Text> : <Button title="Refresh compensation" variant="secondary" onPress={()=>service.compensation(token,selectedEmployment).then(page=>setCompensations(page.items)).catch(e=>setFeedback(message(e)))}/>}
          {compensations.map(row=><View key={row.id} style={styles.card}><Text style={styles.cardTitle}>{row.status} · {minor(row.netMinor)} · effective {row.effectiveFrom}</Text><Text style={styles.note}>Revision {row.revision} · Gross {minor(row.grossMinor)} · Deductions {minor(row.deductionMinor)}</Text>
            {row.status==='draft' && has('payroll.compensation.submit') ? <Button title="Submit compensation" variant="secondary" disabled={busy} onPress={()=>runAction('compensation-submit',{id:row.id,revision:row.revision},op=>service.compensationAction(token,row.id,'submit',{expectedRevision:row.revision,reason:'Submitted for independent review',operationId:op}),()=>setFeedback('Compensation submitted.'))}/> : null}
            {row.status==='pending' && has('payroll.compensation.approve') ? <View style={styles.actions}><Button title="Approve" disabled={busy} onPress={()=>compensationDecision(row,'approve')}/><Button title="Reject" variant="secondary" disabled={busy} onPress={()=>compensationDecision(row,'reject')}/></View> : null}
          </View>)}
        </SectionCard>
      </> : null}
      {pane==='Payroll' ? <>
        {has('payroll.run.prepare') ? <SectionCard title="Monthly payroll preparation">
          <TextInput accessibilityLabel="Payroll period" placeholder="YYYY-MM · Asia/Karachi" value={period} onChangeText={setPeriod} maxLength={7} style={styles.input}/>
          <Button title="Prepare monthly payroll" disabled={busy || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)} onPress={()=>runAction('payroll-prepare',{period,branchId},op=>service.prepareRun(token,{...branchPayload,periodKey:period,operationId:op}),row=>setFeedback(`Payroll draft · ${row.itemCount} staff · Net ${minor(row.totalNetMinor)}`))}/>
        </SectionCard> : null}
        <SectionCard title="Payroll runs">
          {!runs.length ? <Text style={styles.note}>No payroll runs are available in the authorized scope.</Text> : runs.map(row=><View key={row.id} style={styles.card}><Text style={styles.cardTitle}>{row.periodKey} · {row.state}</Text><Text style={styles.note}>{row.itemCount} staff · Gross {minor(row.totalGrossMinor)} · Deductions {minor(row.totalDeductionMinor)} · Net {minor(row.totalNetMinor)}</Text>
            <Button title="View authorized payroll items" variant="secondary" disabled={busy} onPress={async()=>{const request=sequence.current;try{const detail=await service.run(token,row.id,branchId);if(request===sequence.current)setRunDetails(current=>({...current,[row.id]:detail}));}catch(failure){if(request===sequence.current)setFeedback(message(failure));}}}/>
            {row.state==='draft' && has('payroll.run.prepare') ? <Button title="Validate snapshot" variant="secondary" disabled={busy} onPress={()=>runAction('payroll-validate',{id:row.id,revision:row.revision},op=>service.runAction(token,row.id,'validate',{...branchPayload,expectedRevision:row.revision,operationId:op}),()=>setFeedback('Payroll inputs validated.'))}/> : null}
            {row.state==='validated' && has('payroll.run.submit') ? <Button title="Submit for Principal review" variant="secondary" disabled={busy} onPress={()=>runAction('payroll-submit',{id:row.id,revision:row.revision,digest:row.inputDigest},op=>service.runAction(token,row.id,'submit',{...branchPayload,expectedRevision:row.revision,expectedDigest:row.inputDigest,operationId:op}),()=>setFeedback('Payroll submitted for independent review.'))}/> : null}
            {row.state==='pending' && has('payroll.run.approve') ? <View style={styles.actions}><Button title="Approve payroll liabilities" disabled={busy} onPress={()=>payrollDecision(row,'approve')}/><Button title="Reject" variant="secondary" disabled={busy} onPress={()=>payrollDecision(row,'reject')}/><Button title="Request changes" variant="secondary" disabled={busy} onPress={()=>payrollDecision(row,'changes_requested')}/></View> : null}
            {runDetails[row.id]?.items?.map(line=><Text key={line.entitlementId} style={styles.note}>Staff liability · {line.userId} · {minor(line.netMinor)} · payout eligible: {line.netMinor>0?'yes':'no'}</Text>)}
          </View>)}
        </SectionCard>
      </> : null}
      {pane==='Payslips' ? <SectionCard title="My approved salary statements">
        {!payslips.length ? <Text style={styles.note}>No released payroll statements are available to this account.</Text> : payslips.map(row=><View key={row.id} style={styles.card}><Text style={styles.cardTitle}>{row.periodKey} · Released salary statement</Text><Text style={styles.note}>Gross {minor(row.grossMinor)} · Deductions {minor(row.deductionMinor)} · Net {minor(row.netMinor)}</Text><Text style={styles.note}>Payment status: {row.paymentStatus === 'not_recorded' ? 'Not recorded' : row.paymentStatus}</Text></View>)}
      </SectionCard> : null}
      <Button title="Refresh records" variant="secondary" disabled={busy} onPress={refresh}/>
    </> : null}
    {busy ? <ActivityIndicator color={colors.primary} /> : null}
  </ScrollView>;
}

const styles=StyleSheet.create({page:{flex:1,backgroundColor:colors.background},content:{padding:spacing.lg,gap:spacing.md},title:{...typography.h2,color:colors.ink},note:{...typography.body,color:colors.muted,marginVertical:spacing.xs},scope:{...typography.caption,color:colors.muted},feedback:{...typography.body,color:colors.primary},tabs:{gap:spacing.sm},card:{padding:spacing.md,marginVertical:spacing.sm,borderRadius:12,backgroundColor:colors.card,gap:spacing.sm},cardTitle:{...typography.h3,color:colors.ink},input:{borderWidth:1,borderColor:colors.border,borderRadius:10,padding:spacing.md,color:colors.ink,backgroundColor:colors.card},actions:{gap:spacing.sm}});
