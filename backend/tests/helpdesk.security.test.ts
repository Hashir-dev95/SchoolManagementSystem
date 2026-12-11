import assert from 'node:assert/strict';
import {test} from 'node:test';
import {state,apiHttp} from './helpers/student-workspace.fixture';
import User from '../src/models/user';
import {ParentStudentLink} from '../src/models/parentStudentLink';
import {generateAccessToken} from '../src/services/jwt.service';
import {registerSession} from '../src/services/session.service';

async function actor(role:'parent'|'principal'|'teacher',email:string){const user=await User.create({fullName:`Synthetic ${role}`,email,password:'synthetic-only',role,branchId:state.branch._id,isActive:true});const token=generateAccessToken(String(user._id),role);await registerSession(String(user._id),token,role);return {user,token};}
async function parentLink(parentId:string){const principal=await actor('principal',`verifier-${Date.now()}@test.invalid`);return ParentStudentLink.create({parentUserId:parentId,studentId:state.student._id,branchId:state.branch._id,relationship:'guardian',status:'verified',isActive:true,createdBy:principal.user._id,verifiedBy:principal.user._id,verifiedAt:new Date()});}
const ticketBody={category:'complaint',subject:'Classroom support',description:'Please help with a classroom concern.'};
function safeHttpFailure(response:{status:number;json:unknown}){
 const payload=response.json&&typeof response.json==='object'?response.json as Record<string,unknown>:{};
 const rawCode=typeof payload.code==='string'?payload.code:'';
 const code=/^[A-Za-z0-9_.-]{1,48}$/.test(rawCode)?rawCode:`HTTP_${response.status}`;
 const rawMessage=typeof payload.message==='string'?payload.message:'No error message returned';
 const message=rawMessage.replace(/Bearer\s+\S+/gi,'Bearer [redacted]').replace(/[A-Fa-f0-9]{24}/g,'[id]').replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g,'[email]').replace(/[\r\n\t]+/g,' ').slice(0,160);
 return `HTTP ${response.status} (${code}): ${message}`;
}

test('Student creates and reads only own scoped requests; replies are revision fenced',async()=>{
 const created=await apiHttp('/helpdesk/student/tickets',state.token,ticketBody);assert.equal(created.status,201);const ticket=created.json.data;assert.equal(ticket.status,'open');assert.equal(ticket.revision,1);assert.equal('branchId' in ticket,false);assert.equal('requesterId' in ticket,false);assert.equal('assignedTo' in ticket,false);
 const listed=await apiHttp('/helpdesk/student/tickets',state.token);assert.equal(listed.status,200);assert.equal(listed.json.items.length,1);assert.equal(listed.json.items[0]._id,ticket._id);
 const detail=await apiHttp(`/helpdesk/student/tickets/${ticket._id}`,state.token);assert.equal(detail.status,200);
 const bad=await apiHttp('/helpdesk/student/tickets',state.token,{...ticketBody,requesterId:String(state.other._id)});assert.equal(bad.status,400);
 const misplacedKind=await apiHttp('/helpdesk/student/tickets',state.token,{...ticketBody,reportKind:'found'});assert.equal(misplacedKind.status,400);
 const reply=await apiHttp(`/helpdesk/student/tickets/${ticket._id}/replies`,state.token,{message:'I can provide more details.',expectedRevision:1});assert.equal(reply.status,200);assert.equal(reply.json.data.revision,2);
 const stale=await apiHttp(`/helpdesk/student/tickets/${ticket._id}/replies`,state.token,{message:'stale reply',expectedRevision:1});assert.equal(stale.status,409);
 assert.equal((await apiHttp(`/helpdesk/student/tickets/${ticket._id}`,'' )).status,401);
});

test('Parent tickets require exact current verified child scope and are concealed after relationship revocation',async()=>{
 const parent=await actor('parent',`parent-${Date.now()}@test.invalid`);const link=await parentLink(String(parent.user._id));const path=`/helpdesk/parent/children/${state.student._id}/tickets`;
 const created=await apiHttp(path,parent.token,{category:'helpdesk',subject:'Transport question',description:'Please contact me about the route.'});assert.equal(created.status,201);const id=created.json.data._id;
 const own=await apiHttp(path,parent.token);assert.equal(own.status,200,safeHttpFailure(own));assert.equal(own.json.items.length,1);assert.equal(own.json.items[0]._id,id);
 const detail=await apiHttp(`${path}/${id}`,parent.token);assert.equal(detail.status,200,safeHttpFailure(detail));assert.equal(detail.json.data._id,id);
 const reply=await apiHttp(`${path}/${id}/replies`,parent.token,{message:'I can clarify the route question.',expectedRevision:1});assert.equal(reply.status,200,safeHttpFailure(reply));assert.equal(reply.json.data.revision,2);
 const wrongChild=await apiHttp(`/helpdesk/parent/children/${state.otherStudent._id}/tickets`,parent.token,{category:'helpdesk',subject:'Wrong scope',description:'No.'});assert.equal(wrongChild.status,403);
 await ParentStudentLink.updateOne({_id:link._id},{$set:{status:'revoked',isActive:false,revokedAt:new Date()}});
 const concealed=await apiHttp(`${path}/${id}`,parent.token);assert.equal(concealed.status,403);assert.equal(JSON.stringify(concealed.json).includes(id),false);
 const revokedList=await apiHttp(path,parent.token);assert.equal(revokedList.status,403);assert.equal('items' in revokedList.json,false);
});

test('Principal assignment is Branch-scoped; assigned Teacher can respond and resolve, then Principal can reopen',async()=>{
 const created=await apiHttp('/helpdesk/student/tickets',state.token,ticketBody);assert.equal(created.status,201);const id=created.json.data._id;
 const principal=await actor('principal',`principal-${Date.now()}@test.invalid`);const teacher=await actor('teacher',`teacher-${Date.now()}@test.invalid`);const otherTeacher=await actor('teacher',`other-teacher-${Date.now()}@test.invalid`);
 const queue=await apiHttp('/helpdesk/staff/tickets',principal.token);assert.equal(queue.status,200);assert.equal(queue.json.items.length,1);
 const assign=await apiHttp(`/helpdesk/staff/tickets/${id}`,principal.token,{action:'assign',assignedTo:String(teacher.user._id),expectedRevision:1},'PATCH');assert.equal(assign.status,200);assert.equal(assign.json.data.revision,2);
 const teacherQueue=await apiHttp('/helpdesk/staff/tickets',teacher.token);assert.equal(teacherQueue.json.items.length,1);
 const otherQueue=await apiHttp('/helpdesk/staff/tickets',otherTeacher.token);assert.equal(otherQueue.json.items.length,0);
 assert.equal((await apiHttp(`/helpdesk/staff/tickets/${id}`,otherTeacher.token,undefined,'GET')).status,404);
 const foreign=await User.create({fullName:'Foreign Principal',email:`foreign-principal-${Date.now()}@test.invalid`,password:'synthetic-only',role:'principal',branchId:state.foreign._id,isActive:true});const foreignToken=generateAccessToken(String(foreign._id),'principal');await registerSession(String(foreign._id),foreignToken,'principal');
 assert.equal((await apiHttp(`/helpdesk/staff/tickets/${id}`,foreignToken,undefined,'GET')).status,404);
 const resolved=await apiHttp(`/helpdesk/staff/tickets/${id}`,teacher.token,{action:'resolve',expectedRevision:2},'PATCH');assert.equal(resolved.status,200);assert.equal(resolved.json.data.status,'resolved');
 const reopened=await apiHttp(`/helpdesk/staff/tickets/${id}`,principal.token,{action:'reopen',expectedRevision:3},'PATCH');assert.equal(reopened.status,200);assert.equal(reopened.json.data.status,'reopened');assert.equal(reopened.json.data.history.length,4);
});

test('Lost and Found reports are branch visible, claims require current requester scope and staff review is auditable',async()=>{
 const report=await apiHttp('/helpdesk/student/tickets',state.token,{category:'lost_found',reportKind:'found',subject:'Blue lunch bag',description:'Found near the library after classes.'});assert.equal(report.status,201);const id=report.json.data._id;
 const parent=await actor('parent',`claim-parent-${Date.now()}@test.invalid`);await parentLink(String(parent.user._id));const found=await apiHttp(`/helpdesk/parent/children/${state.student._id}/lost-found`,parent.token);assert.equal(found.status,200);assert.equal(found.json.items.length,1);assert.equal(found.json.items[0].messages.length,0);
 const bad=await apiHttp(`/helpdesk/parent/children/${state.otherStudent._id}/lost-found/${id}/claims`,parent.token,{message:'This is my item.'});assert.equal(bad.status,403);
 const claim=await apiHttp(`/helpdesk/parent/children/${state.student._id}/lost-found/${id}/claims`,parent.token,{message:'I can identify the item privately.'});assert.equal(claim.status,201);assert.equal(claim.json.data.status,'claim_review');
 const unsupportedAction=await apiHttp(`/helpdesk/staff/tickets/${id}`,parent.token,{action:'resolve',expectedRevision:2},'PATCH');assert.equal(unsupportedAction.status,403);
 const principal=await actor('principal',`claim-principal-${Date.now()}@test.invalid`);const reviewed=await apiHttp(`/helpdesk/staff/tickets/${id}`,principal.token,{action:'review_claim',expectedRevision:2},'PATCH');assert.equal(reviewed.status,200);assert.equal(reviewed.json.data.status,'claim_review');
 const closed=await apiHttp(`/helpdesk/staff/tickets/${id}`,principal.token,{action:'return_item',expectedRevision:3},'PATCH');assert.equal(closed.status,200);assert.equal(closed.json.data.status,'closed');assert.deepEqual(closed.json.data.history.slice(-2).map((entry:{action:string})=>entry.action),['review_claim','return_item']);
});
