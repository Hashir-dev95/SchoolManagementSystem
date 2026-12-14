import React, {useCallback, useEffect, useRef, useState} from 'react';
import { Text, View } from "react-native";


import {useFocusEffect} from '@react-navigation/native';
import {useAuth} from '../../context/AuthContext';
import {ApiError} from '../../services/api/apiClient';
import {parentService, type VerifiedChild} from '../../services/parent/parentService';
import {custodyRecordService as service, custodyErrorMessage, custodyStateLabel, type CustodyRecord, type RecordDetail} from '../../services/custody/custodyRecordService';
import {useCustodyEvidence} from '../../services/custody/useCustodyEvidence';
import ParentEvidencePanel from '../../components/custody/ParentEvidencePanel';
import {Button, DashboardShell, DashboardStateCard, SectionCard, WorkspaceTabs} from '../../components/hiraDashboard';
import {ParentInfoNote, ParentPageIntro} from '../../components/parent/ParentUI';
import {colors, spacing, typography} from '../../theme/hiraDashboard';
import {LocalizedText} from '../../components/localization/LocalizedText';
import {LocalizedTextInput} from '../../components/localization/LocalizedTextInput';



const denied = (e: unknown) => e instanceof ApiError && [401,403,404].includes(e.status);
const childLabel = (c: VerifiedChild) => `${c.fullName} · ${c.enrollment.schoolClass.name} ${c.enrollment.section.name}`;
type LinkParams = {recordId?:string;scopeId?:string;enrollmentId?:string};
export default function ParentCustodyRecordsScreen({route}:{route?:{params?:LinkParams}} = {}) {
  const {user, accessToken, logout} = useAuth();
  if (!user || user.role !== 'parent' || !accessToken) return <LocalizedText>Parent session unavailable.</LocalizedText>;
  return <Workspace key={`${user.id}:${user.role}:${user.branchId}:${accessToken}:${route?.params?.recordId??''}`} token={accessToken} logout={logout} link={route?.params}/>;
}
function Workspace({token, logout, link}: {token: string; logout: () => Promise<void>; link?:LinkParams}) {
  const generation = useRef(0), active = useRef(false), running = useRef(false), op = useRef<{key: string; id: string}|null>(null);
  const [children,setChildren] = useState<VerifiedChild[]>([]), [selected,setSelected] = useState(link?.scopeId??'');
  const initialOpened = useRef(false);
  const [rows,setRows] = useState<readonly CustodyRecord[]>([]), [nextCursor,setNextCursor] = useState<string|null>(null), [detail,setDetail] = useState<RecordDetail|null>(null);
  const [summary,setSummary] = useState(''), [loading,setLoading] = useState(true), [busy,setBusy] = useState(false), [error,setError] = useState<string|null>(null), [notice,setNotice] = useState('');
  const child = children.find(c => c.studentId === selected);
  const conceal = useCallback((failure: unknown) => {generation.current++;setChildren([]);setSelected('');setRows([]);setNextCursor(null);setDetail(null);setSummary('');setLoading(false);setBusy(false);setError(custodyErrorMessage(failure));if(failure instanceof ApiError && failure.status===401)logout().catch(()=>undefined);},[logout]);
  const refreshDetail = useCallback(async () => {
    const target = child, targetId = detail?.record.id;
    if (!target || !targetId) return;
    const fresh = await service.parentStudent.detail(token, target.studentId, targetId);
    if (active.current && target.studentId === selected) setDetail(fresh);
  },[child,detail?.record.id,token,selected]);
  const evidence = useCustodyEvidence({
    scopeKey: detail && child ? `${token}:student:${child.studentId}:${child.enrollment.enrollmentId}:${detail.record.id}` : null,
    token, kind: 'student', scopeId: child?.studentId ?? '', recordId: detail?.record.id ?? '', expectedRevision: detail?.record.revision ?? 0,
    onDenied: conceal, onConflict: () => refreshDetail(), onAssociated: refreshDetail,
  });
  const resetEvidence = evidence.reset;
  const load = useCallback(async () => {
    const request=++generation.current;setLoading(true);setError(null);setRows([]);setDetail(null);
    try { const result=await parentService.children(token);if(!active.current||request!==generation.current)return;setChildren(result.items);const chosen=link?.scopeId?result.items.find(c=>c.studentId===link.scopeId&&c.enrollment.enrollmentId===link.enrollmentId):result.items.find(c=>c.studentId===selected)??result.items[0];setSelected(chosen?.studentId??'');if(link?.scopeId&&!chosen)setError('This linked record is unavailable for the selected verified child.'); }
    catch(e){if(active.current&&request===generation.current){if(denied(e))conceal(e);else setError('Verified children could not be loaded. Retry.');}}
    finally{if(active.current&&request===generation.current)setLoading(false);}
  },[token,selected,conceal,link?.scopeId,link?.enrollmentId]);
  useFocusEffect(useCallback(()=>{active.current=true;load();return()=>{active.current=false;generation.current++;setRows([]);setDetail(null);setSummary('');resetEvidence();};},[load,resetEvidence]));
  const loadRows=useCallback(async (target=child,cursor?:string|null,append=false) => {if(!target)return;const request=++generation.current;setLoading(true);if(!append){setRows([]);setNextCursor(null);}setDetail(null);try{const page=await service.parentStudent.list(token,target.studentId,target.enrollment.enrollmentId,cursor);if(active.current&&request===generation.current){setRows(old=>append?[...old,...page.items]:page.items);setNextCursor(page.nextCursor);}}catch(e){if(active.current&&request===generation.current){if(denied(e))conceal(e);else setError(custodyErrorMessage(e));}}finally{if(active.current&&request===generation.current)setLoading(false);}},[child,token,conceal]);
  useEffect(()=>{if(active.current&&child)loadRows(child);},[child,loadRows]);
  const getOp=(key:string)=>{if(op.current?.key!==key)op.current={key,id:service.operationId()};return op.current.id;};
  const run=async(key:string, action:()=>Promise<CustodyRecord>)=>{if(running.current||evidence.busy||!child)return;running.current=true;setBusy(true);setError(null);setNotice('');const editing=detail?.record;try{const row=await action();op.current=null;if(!active.current)return;setSummary('');setDetail(null);setNotice(`Server confirmed ${custodyStateLabel(row.state)}. Administrative status is not custody verification or release approval.`);await loadRows(child);}catch(e){if(denied(e))conceal(e);else if(e instanceof ApiError&&e.status===409){setError(custodyErrorMessage(e));if(editing){try{const fresh=await service.parentStudent.detail(token,child.studentId,editing.id);if(active.current)setDetail(fresh);}catch(refreshError){if(denied(refreshError))conceal(refreshError);}}else await loadRows(child);}else setError(custodyErrorMessage(e));}finally{running.current=false;setBusy(false);}};
  const create=()=>{const value=summary.trim();if(value.length<3){setError('Add a short record summary first.');return;}const key=`create:${child?.studentId}:${child?.enrollment.enrollmentId}:${value}`;return run(key,()=>service.parentStudent.create(token,child!.studentId,child!.enrollment.enrollmentId,value,getOp(key)));};
  const mutate=(action:'edit'|'submit'|'withdraw')=>{if(!detail||!child)return;const current=detail.record;const value=summary.trim();if(action==='edit'&&value.length<3){setError('Add a short record summary first.');return;}const key=`${action}:${current.id}:${current.revision}:${action==='edit'?value:''}`;return run(key,()=>action==='edit'?service.parentStudent.edit(token,child.studentId,current.id,current.revision,value,getOp(key)):service.parentStudent.action(token,child.studentId,current.id,action,current.revision,getOp(key)));};
  const currentStudentId=child?.studentId;
  const open=useCallback(async(row:CustodyRecord)=>{if(!currentStudentId)return;const request=++generation.current;setLoading(true);setDetail(null);try{const value=await service.parentStudent.detail(token,currentStudentId,row.id);if(active.current&&request===generation.current){setDetail(value);setSummary(value.record.summary);}}catch(e){if(active.current&&request===generation.current){if(denied(e))conceal(e);else setError(custodyErrorMessage(e));}}finally{if(active.current&&request===generation.current)setLoading(false);}},[token,currentStudentId,conceal]);
  useEffect(()=>{if(!link?.recordId||initialOpened.current||!child||child.studentId!==link.scopeId||child.enrollment.enrollmentId!==link.enrollmentId)return;const row=rows.find(item=>item.id===link.recordId);if(row){initialOpened.current=true;open(row);}},[link,child,rows,open]);
  return <DashboardShell keyboardShouldPersistTaps="handled"><ParentPageIntro eyebrow="Family services" title="Student custody records" subtitle="Share and follow private records for your verified child."/><ParentInfoNote title="For school review" children="These records and documents support administrative review. A completed review does not verify custody or permit a child’s release."/>
    <DashboardStateCard loading={loading} error={error} onRetry={()=>child?loadRows(child):load()}/>
    {children.length>1?<WorkspaceTabs items={children.map(childLabel)} selected={child?childLabel(child):''} accessibilityLabel="Verified children" onSelect={label=>{const next=children.find(c=>childLabel(c)===label);if(next){generation.current++;setSelected(next.studentId);setRows([]);setDetail(null);setSummary('');setError(null);}}}/>:null}
    {notice?<Text accessibilityRole="alert" style={s.note}>{notice}</Text>:null}
    {child&&!detail?<><SectionCard title="Start a custody record"><Text style={s.note}>Add a short summary, save it, and attach supporting documents if needed.</Text><LocalizedText style={s.title}>Record summary</LocalizedText><LocalizedTextInput accessibilityLabel="Record summary" multiline value={summary} onChangeText={setSummary} placeholder="Describe the information for school review" style={s.input} localizeLabels/><Button title="Save draft" disabled={busy||loading} onPress={()=>create()} localizeTitle/></SectionCard><SectionCard title="Your record history">{rows.length?rows.map(row=><View key={row.id} style={s.row}><Text style={s.title}>{custodyStateLabel(row.state)}</Text><Text style={s.note}>{row.summary}</Text><Button title="Open record" variant="secondary" disabled={busy} onPress={()=>open(row)} localizeTitle/></View>):<Text style={s.note}>No records for this enrollment yet.</Text>}{nextCursor?<Button title="Load more records" disabled={busy||loading} onPress={()=>loadRows(child,nextCursor,true)} localizeTitle/>:null}</SectionCard></>:null}
    {detail?<><Button title="Back to records" variant="secondary" disabled={busy||evidence.busy} onPress={()=>{evidence.reset();setDetail(null);setSummary('');loadRows(child);}}/><SectionCard title={`Record · ${custodyStateLabel(detail.record.state)}`}><LocalizedText style={s.title}>Record summary</LocalizedText><LocalizedTextInput accessibilityLabel="Record summary" editable={['draft','changes_requested'].includes(detail.record.state)&&!busy} multiline value={summary} onChangeText={setSummary} style={s.input} localizeLabels/>{detail.record.state==='draft'||detail.record.state==='changes_requested'?<><Button title="Save draft changes" disabled={busy||loading||evidence.busy} onPress={()=>mutate('edit')} localizeTitle/><Button title={detail.record.state==='draft'?'Submit for administrative review':'Resubmit for administrative review'} disabled={busy||loading||evidence.busy} onPress={()=>mutate('submit')}/></>:null}{detail.record.state==='submitted'?<Button title="Withdraw request" variant="danger" disabled={busy||loading||evidence.busy} onPress={()=>mutate('withdraw')} localizeTitle/>:null}{detail.record.evidence.map(item=><Text key={item.evidenceId} style={s.note}>Document attached · {item.contentType}</Text>)}{detail.history.map((h,i)=><Text key={`${h.revision}:${i}`} style={s.note}>{h.action.replaceAll('_',' ')} · {new Date(h.at).toLocaleDateString()} {h.reason}</Text>)}</SectionCard><ParentEvidencePanel selected={evidence.selected} receipt={evidence.receipt} busy={evidence.busy} uploading={evidence.uploading} progress={evidence.progress} error={evidence.error} notice={evidence.notice} canManage={['draft','changes_requested'].includes(detail.record.state)&&!loading} onSelect={()=>{evidence.select();}} onRemove={evidence.removeSelection} onUpload={()=>{evidence.upload();}} onCancelUpload={evidence.cancelUpload} onAssociate={()=>{evidence.associate();}}/></>:null}
  </DashboardShell>;
}
const s={input:{minHeight:92,borderColor:colors.border,borderWidth:1,borderRadius:12,padding:spacing.md,color:colors.ink,fontFamily:typography.body.fontFamily,textAlignVertical:'top' as const,marginVertical:spacing.sm},row:{paddingVertical:spacing.sm,borderBottomWidth:1,borderColor:colors.border},title:{...typography.body,color:colors.ink,fontWeight:'700' as const},note:{...typography.caption,color:colors.muted,marginVertical:spacing.xs}};
