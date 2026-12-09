import {apiClient} from '../api/apiClient';

export type CatchUpResource = Readonly<{resourceId:string;type:'text'|'chapter'|'resource_link';label:string;value:string}>;
export type CatchUpActivity = Readonly<{
  catchUpId:string;revision:number;status:string;academic:{classId:string;sectionId:string;subjectId:string};
  absence:{originalStatus:string;effectiveStatus:string;occurrenceDate:string;attendanceRemainsSeparate:true};
  lesson:null|Readonly<{lessonDeliveryId:string;revision:number;syllabusVersion:number;topicIds:string[];topics:ReadonlyArray<{topicId:string;title:string}>}>;
  resources:ReadonlyArray<CatchUpResource>;dueAt:string;assignedAt:string;
  evidence:ReadonlyArray<{revision:number;content:string;submittedAt:string}>;
  progress:{linkedWork:ReadonlyArray<{workType:'homework'|'quiz';workId:string;publishedRevision:number;state:string;releasedReview:null|{feedback:string;releasedAt:string|null}}>};
}>;
export type CatchUpPage=Readonly<{items:ReadonlyArray<CatchUpActivity>;total:number;nextCursor:string|null}>;
export type LearningResource=Readonly<CatchUpResource & {catchUpId:string;subjectId:string;occurrenceDate:string;catchUpStatus:string;bookmarked:boolean}>;
export type LearningResourcePage=Readonly<{items:ReadonlyArray<LearningResource>;nextCursor:string|null}>;
const request=async<T>(token:string,path:string,method:'GET'|'POST'|'DELETE'='GET',body?:unknown)=>(await apiClient.request<{success:boolean;data:T}>(`/student/catch-ups${path}`,{token,method,...(body===undefined?{}:{body})})).data;
const query=(values:Record<string,string|undefined>)=>{const params=new URLSearchParams();Object.entries(values).forEach(([key,value])=>{if(value!==undefined&&value!=='')params.set(key,value)});const result=params.toString();return result?`?${result}`:''};
export const studentCatchUpService={
  list:(token:string,limit=50,cursor?:string)=>request<CatchUpPage>(token,`/${query({limit:String(limit),cursor})}`.replace('/?','?')),
  detail:(token:string,id:string)=>request<CatchUpActivity>(token,`/${encodeURIComponent(id)}`),
  submitEvidence:(token:string,id:string,content:string,clientOperationId:string)=>request<CatchUpActivity>(token,`/${encodeURIComponent(id)}/evidence`,'POST',{content,clientOperationId}),
  resources:(token:string,filters:{limit?:number;cursor?:string;q?:string;type?:CatchUpResource['type'];bookmarked?:boolean}={})=>request<LearningResourcePage>(token,`/resources${query({limit:String(filters.limit??25),cursor:filters.cursor,q:filters.q,type:filters.type,bookmarked:filters.bookmarked?'true':undefined})}`),
  bookmark:(token:string,catchUpId:string,resourceId:string,bookmarked:boolean)=>request(token,`/resources/${encodeURIComponent(catchUpId)}/${encodeURIComponent(resourceId)}/bookmark`,bookmarked?'POST':'DELETE'),
};
