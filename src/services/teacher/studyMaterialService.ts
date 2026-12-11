import {apiClient} from '../api/apiClient';
import type {StudyContent} from '../student/studyToolsService';
export type TeacherStudyMaterial=Readonly<{id:string;kind:'notes'|'flashcards';title:string;sourceRef:string;status:string;revision:number;submittedRevision:number|null;publishedRevision:number|null;updatedAt:string}>;
export type StudyDraft=Readonly<{kind:'notes'|'flashcards';title:string;sourceRef:string;content:StudyContent;revision?:number}>;
const call=async<T>(token:string,path:string,method:'GET'|'POST'|'PATCH'='GET',body?:unknown)=>(await apiClient.request<{success:boolean;data:T}>(path,{token,method,...(body===undefined?{}:{body})})).data;
const id=(value:string)=>encodeURIComponent(value);
export const teacherStudyMaterialService={
  list:(token:string,lessonId:string)=>call<{items:TeacherStudyMaterial[]}>(token,`/teacher/study-materials/lessons/${id(lessonId)}`),
  detail:(token:string,materialId:string)=>call<TeacherStudyMaterial & StudyDraft>(token,`/teacher/study-materials/${id(materialId)}`),
  create:(token:string,lessonId:string,draft:StudyDraft,operationId:string)=>call<TeacherStudyMaterial>(token,`/teacher/study-materials/lessons/${id(lessonId)}`,'POST',{...draft,operationId}),
  updateById:(token:string,materialId:string,draft:StudyDraft,operationId:string)=>call<TeacherStudyMaterial>(token,`/teacher/study-materials/${id(materialId)}`,'PATCH',{title:draft.title,sourceRef:draft.sourceRef,content:draft.content,expectedRevision:draft.revision,operationId}),
  submit:(token:string,materialId:string,expectedRevision:number,operationId:string)=>call<TeacherStudyMaterial>(token,`/teacher/study-materials/${id(materialId)}/submit`,'POST',{expectedRevision,operationId}),
  withdraw:(token:string,materialId:string,expectedRevision:number,operationId:string)=>call<TeacherStudyMaterial>(token,`/teacher/study-materials/${id(materialId)}/withdraw`,'POST',{expectedRevision,operationId}),
};
