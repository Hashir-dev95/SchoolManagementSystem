import React,{useEffect,useRef,useState}from'react';
import { Text } from "react-native";


import{Button,SectionCard}from'../../components/hiraDashboard';
import{apiClient}from'../../services/api/apiClient';
import {LocalizedTextInput} from '../../components/localization/LocalizedTextInput';

type Material={homeworkId:string;publishedRevision:number;resourceId:string;label:string;value:string;subjectId:string;subjectName:string;bookmarked:boolean};
export default function PublishedLearningMaterials({token}:{token:string}){
 const[items,setItems]=useState<Material[]>([]),[query,setQuery]=useState(''),[subject,setSubject]=useState(''),[saved,setSaved]=useState(false),[cursor,setCursor]=useState<string|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[reload,setReload]=useState(0);
 const alive=useRef(true),seq=useRef(0),locked=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 const load=async(reset:boolean)=>{if(locked.current&&!reset)return;locked.current=true;setBusy(true);const n=++seq.current;setMessage('Loading published materials…');try{
  const params=new URLSearchParams({limit:'25',q:query,bookmarked:String(saved)});if(!reset&&cursor)params.set('cursor',cursor);if(subject)params.set('subjectId',subject);
  const result=await apiClient.request<{data:{items:Material[];nextCursor:string|null}}>(`/student/catch-ups/published-resources?${params}`,{token});
  if(!alive.current||n!==seq.current)return;setItems(previous=>reset?result.data.items:[...previous,...result.data.items]);setCursor(result.data.nextCursor);setMessage(result.data.items.length?'':'No matching published materials on this page.');
 }catch{if(alive.current&&n===seq.current){setItems([]);setMessage('Published materials are unavailable. Retry after checking your session.')}}finally{if(n===seq.current){locked.current=false;if(alive.current)setBusy(false)}}};
 const loadRef=useRef(load);loadRef.current=load;
 useEffect(()=>{seq.current++;setItems([]);setCursor(null);const timer=setTimeout(()=>{loadRef.current(true).catch(()=>undefined)},250);return()=>clearTimeout(timer)},[token,query,subject,saved,reload]);
 const bookmark=async(item:Material)=>{if(locked.current)return;locked.current=true;try{
  await apiClient.request(`/student/catch-ups/published-resources/${item.homeworkId}/${item.publishedRevision}/${item.resourceId}/bookmark`,{token,method:item.bookmarked?'DELETE':'POST'});
  if(alive.current)setReload(v=>v+1);
 }catch{if(alive.current)setMessage('Bookmark was not confirmed. Refresh and try again.')}finally{locked.current=false}};
 return <><Text>Published assignment and approved lesson materials. All content here is text; no file download or offline storage is implied.</Text><LocalizedTextInput accessibilityLabel="Search published materials" value={query} onChangeText={setQuery} localizeLabels/><Button title={saved?'Show all published materials':'Show bookmarked published materials'} onPress={()=>setSaved(v=>!v)}/><Button title="All subjects" onPress={()=>setSubject('')}/>{[...new Map(items.map(item=>[item.subjectId,item.subjectName])).entries()].map(([id,name])=><Button key={id} title={`Subject: ${name}`} onPress={()=>setSubject(id)}/>)}<Text>{message}</Text>{items.map(item=><SectionCard key={`${item.homeworkId}:${item.publishedRevision}:${item.resourceId}`} title={item.label}><Text>{item.value}</Text><Text>Text · published revision {item.publishedRevision}</Text><Button title={item.bookmarked?'Remove published bookmark':'Bookmark published material'} onPress={()=>{bookmark(item).catch(()=>undefined)}}/></SectionCard>)}{cursor?<Button title="More published materials" disabled={busy} onPress={()=>{load(false).catch(()=>undefined)}}/>:null}<Button title="Refresh published materials" disabled={busy} onPress={()=>setReload(v=>v+1)}/></>;
}
