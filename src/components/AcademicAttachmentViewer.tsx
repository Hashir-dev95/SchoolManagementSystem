import React,{useEffect,useRef,useState}from'react';
import{Image,Modal,Text,StyleSheet}from'react-native';
import{Button,DashboardShell}from'./hiraDashboard';
import{apiClient,type PrivateDownload}from'../services/api/apiClient';
import{reviewerDocumentService}from'../services/custody/reviewerDocumentService';

/** App-private temporary inspection only; no export to public or offline storage. */
export default function AcademicAttachmentViewer({token,path,label='View protected attachment'}:{token:string;path:string;label?:string}){
 const[file,setFile]=useState<PrivateDownload|null>(null),[image,setImage]=useState(''),[message,setMessage]=useState(''),[page,setPage]=useState(0),[count,setCount]=useState(0),[busy,setBusy]=useState(false);
 const active=useRef(true),epoch=useRef(0),cached=useRef<PrivateDownload|null>(null),abort=useRef<AbortController|null>(null),locked=useRef(false);
 const close=()=>{epoch.current++;abort.current?.abort();const old=cached.current;cached.current=null;locked.current=false;if(old)old.dispose().catch(()=>undefined);setFile(null);setImage('');setBusy(false)};
 useEffect(()=>{active.current=true;return()=>{active.current=false;abort.current?.abort();cached.current?.dispose().catch(()=>undefined);cached.current=null;}},[token,path]);
 const open=async()=>{if(locked.current)return;locked.current=true;setBusy(true);setMessage('');const ticket=++epoch.current;const controller=new AbortController();abort.current=controller;try{
  const downloaded=await apiClient.downloadPrivate(path,{token,signal:controller.signal});
  if(!active.current||ticket!==epoch.current){await downloaded.dispose();return;}cached.current=downloaded;
  if(downloaded.contentType==='application/pdf'){const rendered=await reviewerDocumentService.page(downloaded,0);if(!active.current||ticket!==epoch.current){await downloaded.dispose();return;}setImage(rendered.image);setCount(rendered.pageCount);setPage(0);}
  setFile(downloaded);
 }catch{if(active.current&&ticket===epoch.current){close();setMessage('Attachment unavailable. Check your current access and retry.')}}finally{if(active.current&&ticket===epoch.current){locked.current=false;setBusy(false)}}};
 const turn=async(next:number)=>{if(!file||busy)return;setBusy(true);const ticket=epoch.current;try{const rendered=await reviewerDocumentService.page(file,next);if(active.current&&ticket===epoch.current){setImage(rendered.image);setPage(next)}}catch{if(active.current&&ticket===epoch.current){close();setMessage('The document could not be displayed.')}}finally{if(active.current&&ticket===epoch.current)setBusy(false)}};
 return <><Button title={busy?'Loading attachment…':label} disabled={busy} onPress={()=>{open().catch(()=>undefined)}}/><Text>{message}</Text><Modal visible={!!file} onRequestClose={close}><DashboardShell>{file?<><Image accessibilityLabel="Homework attachment preview" source={{uri:file.contentType==='application/pdf'?image:`file://${file.path}`}} style={styles.preview} resizeMode="contain"/>{file.contentType==='application/pdf'?<><Text>Page {page+1} of {count}</Text><Button title="Previous attachment page" disabled={busy||page===0} onPress={()=>{turn(page-1).catch(()=>undefined)}}/><Button title="Next attachment page" disabled={busy||page+1>=count} onPress={()=>{turn(page+1).catch(()=>undefined)}}/></>:null}</>:null}<Button title="Close attachment" onPress={close}/></DashboardShell></Modal></>;
}

const styles=StyleSheet.create({preview:{height:450,width:'100%'}});
