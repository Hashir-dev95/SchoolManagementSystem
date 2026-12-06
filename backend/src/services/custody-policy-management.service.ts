import mongoose, {Types, type ClientSession, type Document} from 'mongoose';
import {AsyncLocalStorage} from 'node:async_hooks';
import {verifyAccessToken, type JwtPayload} from './jwt.service';
import {communicationFence} from './teacher-communication-access.service';
import User from '../models/user';
import Session from '../models/session';
import Branch from '../models/branch';
import {CustodyPolicyRevision} from '../models/custodyPolicyRevision';
import {parseCustodyPolicyConfiguration} from './custody-policy-foundation.service';

type Action='prepare'|'read'|'approve'|'activate';
type Authority={userId:string;branchId:string;actions:Action[]};
type Actor={identity:JwtPayload|undefined;token:string;branchId:string};
export class CustodyPolicyManagementError extends Error { constructor(readonly code:'invalid'|'actor'|'session'|'authority'|'unavailable'|'conflict'|'self_approval') {super(code);} }
const fail=(code:CustodyPolicyManagementError['code']):never=>{throw new CustodyPolicyManagementError(code);};
const id=(value:unknown)=>typeof value==='string'&&/^[a-f\d]{24}$/i.test(value)?new Types.ObjectId(value):null;
type Permit={doc:Document;session:ClientSession;consumed:boolean};
const permits=new AsyncLocalStorage<Permit>();
export function consumeCustodyPolicyWritePermit(doc:Document,session:ClientSession|null){const p=permits.getStore();if(!p||p.consumed||p.doc!==doc||p.session!==session||(doc.constructor as {modelName?:string}).modelName!=='CustodyPolicyRevision')return false;p.consumed=true;return true;}
function authorities():Authority[]{const raw=process.env.CUSTODY_POLICY_MANAGEMENT_JSON;if(!raw||raw.length>32000)return[];try{const rows=JSON.parse(raw);if(!Array.isArray(rows)||rows.length>500)return[];const result:Authority[]=[];for(const x of rows){if(!x||Object.keys(x).sort().join(',')!=='actions,branchId,userId'||!id(x.userId)||!id(x.branchId)||!Array.isArray(x.actions)||!x.actions.length||x.actions.some((a:unknown)=>!['prepare','read','approve','activate'].includes(String(a)))||new Set(x.actions).size!==x.actions.length)return[];result.push({userId:String(x.userId).toLowerCase(),branchId:String(x.branchId).toLowerCase(),actions:x.actions});}return new Set(result.map(x=>`${x.userId}:${x.branchId}`)).size===result.length?result:[];}catch{return[];}}
async function authorize(a:Actor,action:Action,tx?:ClientSession){const branchId=id(a.branchId);let claims:JwtPayload;try{claims=verifyAccessToken(a.token);}catch{return fail('session');}if(!branchId||!a.identity||claims.userId!==a.identity.userId||claims.role!==a.identity.role)return fail('session');const actor=await User.findById(claims.userId).session(tx??null).read('primary').lean();const login=await Session.findOne({token:a.token}).session(tx??null).read('primary').lean();const branch=await Branch.findById(branchId).session(tx??null).read('primary').lean();if(!actor?.isActive||actor.role!=='super_admin'||actor.branchId)return fail('actor');if(!login||login.isRevoked||String(login.userId)!==claims.userId||login.role!==actor.role)return fail('session');if(!branch?.isActive)return fail('unavailable');if(!authorities().some(x=>x.userId===claims.userId.toLowerCase()&&x.branchId===branchId.toHexString()&&x.actions.includes(action)))return fail('authority');return{actor,login,branchId};}
async function fence(tx:ClientSession,ctx:Awaited<ReturnType<typeof authorize>>,targetId?:string){for(const [collection,key]of [[User.collection.name,String(ctx.actor._id)],[Branch.collection.name,String(ctx.branchId)],...(targetId?[[User.collection.name,targetId]]:[])] as string[][])await communicationFence(tx,collection,key);const r=await Session.collection.updateOne({_id:ctx.login._id,isRevoked:false},{$inc:{__v:1}},{session:tx});if(!r.matchedCount)fail('session');}
async function save(doc:InstanceType<typeof CustodyPolicyRevision>,tx:ClientSession){if(!tx.inTransaction()||doc.$session()!==tx)fail('conflict');return permits.run({doc,session:tx,consumed:false},()=>doc.save({session:tx}));}
function dto(d:any){return{id:String(d._id),branchId:String(d.branchId),policyId:String(d.policyId),revision:d.revision,status:d.status,configuration:d.configuration,createdBy:String(d.createdBy),approvedBy:d.approvedBy?String(d.approvedBy):null,approvedAt:d.approvedAt??null,activatedBy:d.activatedBy?String(d.activatedBy):null,activatedAt:d.activatedAt??null,approvalReference:d.approvalReference??null};}
async function run<T>(work:(tx:ClientSession)=>Promise<T>):Promise<T>{const tx=await mongoose.startSession();try{return await tx.withTransaction(()=>work(tx),{readPreference:'primary',readConcern:{level:'snapshot'},writeConcern:{w:'majority'}});}catch(e){if(e instanceof mongoose.Error.VersionError||(e&&typeof e==='object'&&'code'in e&&[11000,112].includes(Number((e as {code:unknown}).code))))fail('conflict');throw e;}finally{await tx.endSession();}}
export async function prepareCustodyPolicy(a:Actor,input:{configuration:unknown;reason:string}){if(!parseCustodyPolicyConfiguration(input.configuration)||typeof input.reason!=='string'||input.reason.trim().length<10||input.reason.length>500)fail('invalid');await authorize(a,'prepare');return run(async tx=>{const c=await authorize(a,'prepare',tx);await fence(tx,c);await authorize(a,'prepare',tx);const prior=await CustodyPolicyRevision.findOne({branchId:c.branchId}).sort({revision:-1}).session(tx).lean();const now=new Date();const doc=new CustodyPolicyRevision({branchId:c.branchId,policyId:new Types.ObjectId(),revision:(prior?.revision??0)+1,schemaVersion:1,status:'draft',configuration:input.configuration,createdBy:c.actor._id,history:[{revision:1,actorId:c.actor._id,action:'draft_created',reason:input.reason.trim(),at:now}]});doc.$session(tx);await save(doc,tx);return dto(doc);});}
export async function decideCustodyPolicy(a:Actor,input:{policyId:string;expectedRevision:number;action:'submit'|'withdraw'|'approve'|'activate';reason:string;approvalReference?:string}){
  const policyId=id(input.policyId);
  if(!policyId||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<1||typeof input.reason!=='string'||input.reason.trim().length<10||input.reason.length>500)fail('invalid');
  if(input.action==='approve'&&(!input.approvalReference||input.approvalReference.trim().length<5||input.approvalReference.length>200))fail('invalid');
  const permission:Action=input.action==='submit'||input.action==='withdraw'?'prepare':input.action;
  await authorize(a,permission);
  return run(async tx=>{
    const c=await authorize(a,permission,tx);
    const selected=await CustodyPolicyRevision.findOne({_id:policyId,branchId:c.branchId}).select('+history').session(tx);
    if(selected===null) throw new CustodyPolicyManagementError('unavailable');
    const doc=selected;
    await fence(tx,c); await authorize(a,permission,tx);
    if(doc.revision!==input.expectedRevision||doc.history.length>=100)fail('conflict');
    const now=new Date();
    if(input.action==='submit'){
      if(doc.status!=='draft')fail('conflict');
      doc.status='pending_approval'; doc.history.push({revision:doc.history.length+1,actorId:c.actor._id,action:'submitted_for_approval',reason:input.reason.trim(),at:now});
    }else if(input.action==='withdraw'){
      if(doc.status!=='draft'&&doc.status!=='pending_approval')fail('conflict');
      doc.status='withdrawn'; doc.history.push({revision:doc.history.length+1,actorId:c.actor._id,action:'withdrawn',reason:input.reason.trim(),at:now});
    }else if(input.action==='approve'){
      if(doc.status!=='pending_approval'||String(doc.createdBy)===String(c.actor._id))fail(String(doc.createdBy)===String(c.actor._id)?'self_approval':'conflict');
      doc.status='approved'; doc.approvedBy=c.actor._id; doc.approvedAt=now; doc.approvalReference=input.approvalReference!.trim();
      doc.history.push({revision:doc.history.length+1,actorId:c.actor._id,action:'approved',reason:input.reason.trim(),at:now});
    }else{
      if(doc.status!=='approved'||String(doc.approvedBy)===String(c.actor._id))fail(String(doc.approvedBy)===String(c.actor._id)?'self_approval':'conflict');
      const active=await CustodyPolicyRevision.findOne({branchId:c.branchId,status:'active'}).session(tx).lean();
      if(active)fail('conflict');
      doc.status='active'; doc.activatedBy=c.actor._id; doc.activatedAt=now;
      doc.history.push({revision:doc.history.length+1,actorId:c.actor._id,action:'activated',reason:input.reason.trim(),at:now});
    }
    await save(doc,tx); return dto(doc);
  });
}
export async function getCustodyPolicy(a:Actor,policyId:string){const c=await authorize(a,'read');const key=id(policyId);if(!key)fail('unavailable');const d=await CustodyPolicyRevision.findOne({_id:key,branchId:c.branchId}).select('+history').lean();if(d===null)throw new CustodyPolicyManagementError('unavailable');return{...dto(d),history:d.history};}
export async function listCustodyPolicies(a:Actor){const c=await authorize(a,'read');return(await CustodyPolicyRevision.find({branchId:c.branchId}).sort({revision:-1}).limit(100).lean()).map(dto);}

export async function getCustodyPolicyManagementCapabilities(a: Pick<Actor,'identity'|'token'>){
  const userId=a.identity?.userId.toLowerCase();
  const rows=authorities().filter(row=>row.userId===userId);
  if(!rows.length) return fail('authority');
  const active=await Branch.find({_id:{$in:rows.map(row=>id(row.branchId))},isActive:true}).select('_id name code').read('primary').lean();
  const known=new Set(active.map(branch=>String(branch._id)));
  const branches=[];
  for(const row of rows.filter(x=>known.has(x.branchId))){
    const actions=row.actions;
    const action=actions[0]; if(!action) continue;
    await authorize({...a,branchId:row.branchId},action);
    const branch=active.find(value=>String(value._id)===row.branchId);
    if(branch) branches.push({id:row.branchId,name:branch.name,code:branch.code,actions});
  }
  if(!branches.length) return fail('unavailable');
  return {branches};
}
