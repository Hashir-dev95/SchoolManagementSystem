import {apiClient} from '../api/apiClient';
export type StudyContent=Readonly<{sections:ReadonlyArray<{heading:string;body:string}>;cards:ReadonlyArray<{prompt:string;answer:string;sourceRef?:string}>}>;
export type StudyMaterial=Readonly<{id:string;kind:'notes'|'flashcards';title:string;sourceRef:string;publishedRevision:number;subjectId:string;subjectName?:string;content:StudyContent;bookmarked?:boolean}>;
export type PersonalStudyNote=Readonly<{id:string;title:string;body:string;sourceMaterialId:string|null;sourceMaterialRevision:number|null;subjectId:string|null;revision:number}>;
export type RevisionTask=Readonly<{id:string;title:string;details:string;plannedDate:string;subjectId:string|null;sourceMaterialId:string|null;sourceMaterialRevision:number|null;status:'pending'|'completed';revision:number}>;
export type StudyMaterialPage=Readonly<{items:ReadonlyArray<StudyMaterial>;nextCursor:string|null}>;
const call=async<T>(token:string,path:string,method:'GET'|'POST'|'PATCH'|'DELETE'='GET',body?:unknown)=>(await apiClient.request<{success:boolean;data:T}>(path,{token,method,...(body===undefined?{}:{body})})).data;
const id=(value:string)=>encodeURIComponent(value);
const query=(values:Record<string,string|undefined>)=>{const params=new URLSearchParams();Object.entries(values).forEach(([key,value])=>{if(value)params.set(key,value)});const suffix=params.toString();return suffix?`?${suffix}`:''};
export const studentStudyToolsService={
  materials:(token:string,filters:{kind?:'notes'|'flashcards';subjectId?:string;q?:string;bookmarked?:boolean}={})=>call<StudyMaterialPage>(token,`/student/study-tools/materials${query({kind:filters.kind,subjectId:filters.subjectId,q:filters.q,bookmarked:filters.bookmarked===undefined?undefined:String(filters.bookmarked)})}`),
  bookmark:(token:string,material:StudyMaterial,saved:boolean)=>call(token,`/student/study-tools/materials/${id(material.id)}/${material.publishedRevision}/bookmark`,saved?'POST':'DELETE',saved?{}:undefined),
  notes:(token:string)=>call<{items:PersonalStudyNote[]}>(token,'/student/study-tools/notes'),
  createNote:(token:string,body:{title:string;body:string;sourceMaterialId?:string;sourceMaterialRevision?:number})=>call<PersonalStudyNote>(token,'/student/study-tools/notes','POST',body),
  updateNote:(token:string,note:PersonalStudyNote,body:{title:string;body:string;sourceMaterialId?:string;sourceMaterialRevision?:number})=>call<PersonalStudyNote>(token,`/student/study-tools/notes/${id(note.id)}`,'PATCH',{...body,expectedRevision:note.revision}),
  deleteNote:(token:string,noteId:string)=>call<{deleted:boolean}>(token,`/student/study-tools/notes/${id(noteId)}`,'DELETE'),
  planner:(token:string,status?:'pending'|'completed')=>call<{items:RevisionTask[]}>(token,`/student/study-tools/planner${query({status})}`),
  createTask:(token:string,body:{title:string;details:string;plannedDate:string;subjectId?:string;sourceMaterialId?:string;sourceMaterialRevision?:number})=>call<RevisionTask>(token,'/student/study-tools/planner','POST',body),
  updateTask:(token:string,task:RevisionTask,body:{title:string;details:string;plannedDate:string})=>call<RevisionTask>(token,`/student/study-tools/planner/${id(task.id)}`,'PATCH',{...body,expectedRevision:task.revision}),
  taskAction:(token:string,task:RevisionTask,action:'complete'|'reopen')=>call<RevisionTask>(token,`/student/study-tools/planner/${id(task.id)}/${action}`,'POST',{expectedRevision:task.revision}),
  deleteTask:(token:string,task:RevisionTask)=>call<{deleted:boolean}>(token,`/student/study-tools/planner/${id(task.id)}`,'DELETE',{expectedRevision:task.revision}),
};
