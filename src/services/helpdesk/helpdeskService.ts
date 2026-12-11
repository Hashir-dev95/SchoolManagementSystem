import {apiClient} from '../api/apiClient';
export type HelpdeskCategory='helpdesk'|'complaint'|'lost_found';
export type HelpdeskStatus='open'|'in_progress'|'claim_review'|'resolved'|'reopened'|'closed';
export interface HelpdeskTicket{_id:string;category:HelpdeskCategory;reportKind?:'lost'|'found';subject:string;description:string;status:HelpdeskStatus;revision:number;assignedTo:string|null;createdAt:string;updatedAt:string;messages:{role:string;body:string;createdAt:string}[];history:{action:string;role:string;message?:string;createdAt:string}[]}
export interface CreateTicket{category:HelpdeskCategory;reportKind?:'lost'|'found';subject:string;description:string}
const path=(role:'parent'|'student',studentId?:string)=>role==='parent'?`/helpdesk/parent/children/${encodeURIComponent(studentId??'')}/tickets`:'/helpdesk/student/tickets';
export const helpdeskService={
 list:async(token:string,role:'parent'|'student',studentId?:string)=> (await apiClient.request<{items:HelpdeskTicket[]}>(path(role,studentId),{token})).items,
 create:async(token:string,role:'parent'|'student',input:CreateTicket,studentId?:string)=> (await apiClient.request<{data:HelpdeskTicket}>(path(role,studentId),{method:'POST',token,body:input})).data,
 get:async(token:string,role:'parent'|'student',id:string,studentId?:string)=> (await apiClient.request<{data:HelpdeskTicket}>(`${path(role,studentId)}/${encodeURIComponent(id)}`,{token})).data,
 reply:async(token:string,role:'parent'|'student',id:string,message:string,expectedRevision:number,studentId?:string)=> (await apiClient.request<{data:HelpdeskTicket}>(`${path(role,studentId)}/${encodeURIComponent(id)}/replies`,{method:'POST',token,body:{message,expectedRevision}})).data,
 found:async(token:string,role:'parent'|'student',studentId?:string)=>{const url=role==='parent'?`/helpdesk/parent/children/${encodeURIComponent(studentId??'')}/lost-found`:'/helpdesk/student/lost-found';return (await apiClient.request<{items:HelpdeskTicket[]}>(url,{token})).items;},
 claim:async(token:string,role:'parent'|'student',id:string,message:string,studentId?:string)=>{const url=role==='parent'?`/helpdesk/parent/children/${encodeURIComponent(studentId??'')}/lost-found/${encodeURIComponent(id)}/claims`:`/helpdesk/student/lost-found/${encodeURIComponent(id)}/claims`;return (await apiClient.request<{data:HelpdeskTicket}>(url,{method:'POST',token,body:{message}})).data;},
 staffList:async(token:string)=> (await apiClient.request<{items:HelpdeskTicket[]}>('/helpdesk/staff/tickets',{token})).items,
 staffAction:async(token:string,id:string,action:string,expectedRevision:number,extra:Record<string,unknown>={})=> (await apiClient.request<{data:HelpdeskTicket}>(`/helpdesk/staff/tickets/${encodeURIComponent(id)}`,{method:'PATCH',token,body:{action,expectedRevision,...extra}})).data,
};
