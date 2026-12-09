import React, {useEffect, useRef, useState} from 'react';
import {Text} from 'react-native';
import {Button, SectionCard} from '../../components/hiraDashboard';
import {apiClient, ApiError} from '../../services/api/apiClient';
import {selectEvidenceDocument, stageEvidenceBounded, cleanupStagedEvidence} from '../../services/custody/evidenceFileService';

export default function HomeworkAttachmentPanel({token, homeworkId, onAvailable}: {token:string;homeworkId:string;onAvailable:(id:string)=>void}) {
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('Optional PDF, PNG or JPEG, up to 10 MB.');
  const alive=useRef(true),locked=useRef(false),controller=useRef<AbortController|null>(null),retry=useRef<{digest:string;id:string}|null>(null);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();};},[]);
  const upload=async()=>{
    if(locked.current)return;locked.current=true;setBusy(true);
    let selected:Awaited<ReturnType<typeof selectEvidenceDocument>>=null;
    let staged:Awaited<ReturnType<typeof stageEvidenceBounded>>|null=null;
    const signal=new AbortController();controller.current=signal;
    try{
      selected=await selectEvidenceDocument();if(!selected||!alive.current)return;
      staged=await stageEvidenceBounded(selected,signal.signal);if(!alive.current)return;
      if(retry.current?.digest!==staged.sha256)retry.current={digest:staged.sha256,id:`homework_file_${Date.now()}_${Math.random().toString(36).slice(2)}`};
      const result=await apiClient.requestFile<{success:boolean;data:{evidenceId:string;status:string}}>(`/student/evidence/homework/${encodeURIComponent(homeworkId)}/attachments`,{
        token,path:staged.path,contentType:selected.contentType,idempotencyKey:retry.current!.id,signal:signal.signal,
      });
      if(!alive.current)return;
      if(result.success&&result.data.status==='available'){onAvailable(result.data.evidenceId);setMessage('Scanned attachment ready. It will be associated when you confirm submission.');}
      else setMessage('The attachment is not available for submission. Scanning must complete successfully.');
    }catch(error){if(alive.current)setMessage(error instanceof ApiError&&error.status===503?'Protected attachment storage is unavailable. You can still submit text.':'Attachment upload was not confirmed. Retry the same file safely.');}
    finally{if(staged)await cleanupStagedEvidence(staged);await selected?.dispose();locked.current=false;if(alive.current)setBusy(false);}
  };
  return <SectionCard title="Optional attachment"><Text>{message}</Text><Button title={busy?'Uploading attachment…':'Select and upload attachment'} disabled={busy} onPress={()=>{upload().catch(()=>undefined);}}/></SectionCard>;
}
