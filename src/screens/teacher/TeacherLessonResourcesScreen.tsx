import React,{useEffect,useRef,useState}from'react';
import{Text,TextInput}from'react-native';


import type{NativeStackScreenProps}from'@react-navigation/native-stack';
import type{TeacherStackParamList}from'../../navigation/TeacherNavigator';
import{useAuth}from'../../context/AuthContext';
import{Button,DashboardShell,SectionCard}from'../../components/hiraDashboard';
import{apiClient,ApiError}from'../../services/api/apiClient';
import{lessonResourceService,resourceOperationId,type PublishingContext,type LessonResource}from'../../services/student/lessonResourceService';
import{selectEvidenceDocument,stageEvidenceBounded,cleanupStagedEvidence}from'../../services/custody/evidenceFileService';

export default function TeacherLessonResourcesScreen({route}:NativeStackScreenProps<TeacherStackParamList,'TeacherLessonResources'>){
 const{user,accessToken}=useAuth();if(!user||user.role!=='teacher'||!accessToken)return null;
 return <PublishingWorkspace key={`${user.id}:${accessToken}:${user.branchId??''}:${route.params.lessonPlanId}`} token={accessToken} lessonId={route.params.lessonPlanId}/>;
}
function PublishingWorkspace({token,lessonId}:{token:string;lessonId:string}){
 const[context,setContext]=useState<PublishingContext|null>(null),[title,setTitle]=useState(''),[license,setLicense]=useState(''),[download,setDownload]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[refresh,setRefresh]=useState(0);
 const alive=useRef(true),seq=useRef(0),lock=useRef(false),abort=useRef<AbortController|null>(null),pending=useRef<{key:string;id:string}|null>(null);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;abort.current?.abort();}},[]);
 useEffect(()=>{const ticket=++seq.current;setContext(null);setMessage('Loading current publishing permissions…');lessonResourceService.teacher(token,lessonId).then(value=>{if(alive.current&&ticket===seq.current){setContext(value);setMessage('');}}).catch(()=>{if(alive.current&&ticket===seq.current)setMessage('Publishing is unavailable for your current permission, lesson or school policy.');});},[token,lessonId,refresh]);
 const uploadPending=useRef<{key:string;id:string}|null>(null);
 const fileOp=(key:string)=>{if(uploadPending.current?.key!==key)uploadPending.current={key,id:resourceOperationId()};return uploadPending.current!.id;};
 const op=(key:string)=>{if(pending.current?.key!==key)pending.current={key,id:resourceOperationId()};return pending.current!.id;};
 const run=async(action:()=>Promise<unknown>)=>{if(lock.current)return;lock.current=true;setBusy(true);setMessage('');try{const result=await action();if(result===false){if(alive.current)setMessage('No file selected.');return;}if(alive.current){pending.current=null;setRefresh(value=>value+1);setMessage('Saved by the school server.');}}catch(error){if(alive.current){if(error instanceof ApiError&&[401,403,404,409].includes(error.status)){setContext(null);setRefresh(value=>value+1);}setMessage(error instanceof ApiError&&error.status===503?'Protected storage is unavailable. The draft remains on the server.':'Operation was not confirmed. Refresh before changing the payload; retry unchanged work safely.');}}finally{lock.current=false;if(alive.current)setBusy(false);}};
 const prepare=()=>run(()=>lessonResourceService.prepare(token,lessonId,{title,licenseRef:license,usage:download?'download_allowed':'view_only',operationId:op(JSON.stringify({lessonId,title,license,download}))}));
 const mutation=(row:LessonResource,action:'publish'|'withdraw')=>run(()=>lessonResourceService.mutate(token,row.id,{action,expectedRevision:row.revision,operationId:op(`${action}:${row.id}:${row.revision}`)}));
 const upload=(row:LessonResource)=>run(async()=>{
  const controller=new AbortController();abort.current=controller;let selected:Awaited<ReturnType<typeof selectEvidenceDocument>>=null;let staged:Awaited<ReturnType<typeof stageEvidenceBounded>>|null=null;
  try{selected=await selectEvidenceDocument();if(!selected||!alive.current)return false;staged=await stageEvidenceBounded(selected,controller.signal);if(!alive.current)return;
    const response=await apiClient.requestFile<{success:boolean;data:{evidenceId:string;status:string}}>(`/teacher/lesson-resources/${row.id}/evidence`,{token,path:staged.path,contentType:selected.contentType,idempotencyKey:fileOp(`upload:${row.id}:${selected.contentType}:${staged.sha256}`),signal:controller.signal,onProgress:(sent,total)=>{if(alive.current)setMessage(total>0?`Uploaded ${Math.round(sent*100/total)}%; awaiting scan`:'Uploading…');}});
    if(!alive.current)return;if(!response.success||response.data.status!=='available')throw new Error('Scan did not confirm availability');
    await lessonResourceService.mutate(token,row.id,{action:'associate',expectedRevision:row.revision,evidenceId:response.data.evidenceId,operationId:op(`associate:${row.id}:${row.revision}:${response.data.evidenceId}`)});
  }finally{if(staged)await cleanupStagedEvidence(staged);await selected?.dispose();}
 });
 const more=async()=>{if(lock.current||!context?.nextCursor)return;lock.current=true;setBusy(true);const ticket=seq.current;try{const result=await lessonResourceService.teacher(token,lessonId,context.nextCursor);if(alive.current&&ticket===seq.current)setContext(previous=>previous?{...result,items:[...previous.items,...result.items]}:null);}catch{if(alive.current&&ticket===seq.current){setContext(null);setMessage('Resources are unavailable. Refresh current authority.');}}finally{lock.current=false;if(alive.current)setBusy(false);}};
 const can=(action:string)=>context?.allowedActions.includes(action);
 return <DashboardShell keyboardShouldPersistTaps="handled"><Text>{message}</Text><Text>Files require a genuine configured school license and explicit publishing authority. Offline access is unavailable.</Text><Button title="Refresh lesson resources" disabled={busy} onPress={()=>setRefresh(value=>value+1)}/>{context?<>{context.nextCursor?<Button title="More lesson resources" disabled={busy} onPress={()=>{more().catch(()=>undefined);}}/>:null}<SectionCard title="Prepare lesson file"><TextInput accessibilityLabel="Resource title" value={title} onChangeText={setTitle}/><TextInput accessibilityLabel="License reference" value={license} onChangeText={setLicense}/>{context.licenseOptions.map(value=><Button key={value.reference} title={`Use license ${value.reference}`} disabled={busy} onPress={()=>setLicense(value.reference)}/>)}<Button title={download?'Usage: downloads allowed':'Usage: view only'} disabled={busy} onPress={()=>setDownload(value=>!value)}/><Button title="Prepare resource draft" disabled={busy||!title.trim()||!license||!can('prepare')} onPress={()=>{prepare().catch(()=>undefined);}}/></SectionCard>{context.items.map(row=><SectionCard key={row.id} title={row.title}><Text>{row.status} · revision {row.revision} · {row.licenseRef} · {row.usage}</Text>{row.status==='draft'?<><Button title="Select, upload and associate file" disabled={busy||!can('upload')||!can('associate')} onPress={()=>{upload(row).catch(()=>undefined);}}/><Button title="Publish approved file" disabled={busy||!row.contentType||!can('publish')} onPress={()=>{mutation(row,'publish').catch(()=>undefined);}}/></>:null}{row.status!=='withdrawn'?<Button title="Withdraw resource" disabled={busy||!can('withdraw')} onPress={()=>{mutation(row,'withdraw').catch(()=>undefined);}}/>:null}</SectionCard>)}</>:null}</DashboardShell>;
}
