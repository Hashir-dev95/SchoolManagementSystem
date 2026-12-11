import {apiClient} from '../api/apiClient';
import type {StudyContent} from '../student/studyToolsService';
export type StudyMaterialReview=Readonly<{approvalId:string;id:string;kind:'notes'|'flashcards';title:string;sourceRef:string;status:string;revision:number;submittedRevision:number;submittedContent:StudyContent|null}>;
const call=async<T>(token:string,path:string,method:'GET'|'PATCH'='GET',body?:unknown)=>(await apiClient.request<{success:boolean;data:T}>(path,{token,method,...(body===undefined?{}:{body})})).data;
export const principalStudyMaterialReviewService={list:(token:string)=>call<{items:StudyMaterialReview[]}>(token,'/principal/study-material-reviews'),decide:(token:string,item:StudyMaterialReview,action:'approved'|'changes_requested'|'rejected',reason:string)=>call<{material:StudyMaterialReview}>(token,`/principal/study-material-reviews/${encodeURIComponent(item.approvalId)}`,'PATCH',{action,reason,expectedRevision:item.revision})};
