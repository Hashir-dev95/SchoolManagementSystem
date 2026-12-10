import {apiClient} from '../api/apiClient';
export type LessonResource = Readonly<{id:string;lessonPlanId:string;lessonPlanRevision:number;subjectId:string;subjectName?:string;title:string;status:'draft'|'published'|'withdrawn';revision:number;publishedRevision:number|null;licenseRef:string;usage:'view_only'|'download_allowed';contentType:string|null;byteLength:number|null;offlineEligible:false;offlineReason:string;available?:boolean;availability?:'provider_unavailable'|'evidence_unavailable'|'available';downloadEligible?:boolean;bookmarked?:boolean}>;
export type ResourcePage = Readonly<{items:LessonResource[];nextCursor:string|null}>;
export type PublishingContext=Readonly<{items:LessonResource[];nextCursor?:string|null;allowedActions:string[];licenseOptions:{reference:string;downloadAllowed:boolean}[];offlineSupported:false}>;
const call=async<T>(token:string,path:string,method:'GET'|'POST'|'DELETE'='GET',body?:unknown)=>(await apiClient.request<{success:boolean;data:T}>(path,{token,method,...(body===undefined?{}:{body})})).data;
export const resourceOperationId=()=>`resource_${Date.now()}_${Math.random().toString(36).slice(2)}`;
export const lessonResourceService={
  teacher:(token:string,lessonId:string,cursor?:string)=>call<PublishingContext>(token,`/teacher/lesson-resources/lessons/${encodeURIComponent(lessonId)}${cursor?`?cursor=${encodeURIComponent(cursor)}`:''}`),
  prepare:(token:string,lessonId:string,body:{title:string;licenseRef:string;usage:string;operationId:string})=>call<LessonResource>(token,`/teacher/lesson-resources/lessons/${encodeURIComponent(lessonId)}`,'POST',body),
  mutate:(token:string,id:string,body:{action:'associate'|'publish'|'withdraw';expectedRevision:number;operationId:string;evidenceId?:string})=>call<LessonResource>(token,`/teacher/lesson-resources/${encodeURIComponent(id)}`,'POST',body),
  list:(token:string,filters:{limit?:number;cursor?:string;q?:string;subjectId?:string;contentType?:string;bookmarked?:boolean}={})=>{
    const query=new URLSearchParams();for(const [key,value] of Object.entries(filters))if(value!==undefined&&value!=='')query.set(key,String(value));
    return call<ResourcePage>(token,`/student/lesson-resources?${query}`);
  },
  bookmark:(token:string,row:LessonResource,saved:boolean)=>call(token,`/student/lesson-resources/${encodeURIComponent(row.id)}/${row.publishedRevision}/bookmark`,saved?'POST':'DELETE'),
  contentPath:(row:LessonResource,mode:'view'|'download')=>`/student/lesson-resources/${encodeURIComponent(row.id)}/${row.publishedRevision}/content?mode=${mode}`,
};
