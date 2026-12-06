import assert from 'node:assert/strict';
import {test} from 'node:test';
import User from '../src/models/user';
import Session from '../src/models/session';
import {CustodyPolicyRevision} from '../src/models/custodyPolicyRevision';
import {evaluateCustodyVerifierGrant} from '../src/services/custody-policy-foundation.service';
import {CustodyPolicyManagementError,prepareCustodyPolicy,decideCustodyPolicy,getCustodyPolicy} from '../src/services/custody-policy-management.service';
import {generateAccessToken} from '../src/services/jwt.service';
import {oid,state} from './helpers/student-workspace.fixture';

type Principal={identity:ReturnType<typeof generateAccessToken> extends string ? {userId:string;role:'super_admin'} : never;token:string;branchId:string};
const makeActor=(userId:string,token:string,branchId:string):Principal=>({identity:{userId,role:'super_admin'},token,branchId} as Principal);
let prepared:Principal,approver:Principal,activator:Principal,outsider:Principal, foreignBranch:string;
async function actor(){const user=await User.create({fullName:'Synthetic policy manager',email:`${oid()}@test.invalid`,password:'test-only',role:'super_admin',isActive:true});const token=generateAccessToken(String(user._id),'super_admin');await Session.create({token,userId:user._id,role:'super_admin',isRevoked:false});return makeActor(String(user._id),token,String(state.branch._id));}
function configure(rows:Array<{userId:string;branchId:string;actions:string[]}>) {process.env.CUSTODY_POLICY_MANAGEMENT_JSON=JSON.stringify(rows);}
const reason='Synthetic policy lifecycle test justification';
async function completeDraft(){const d=await prepareCustodyPolicy(prepared,{configuration:{separationOfDuties:'not_configured',validityDays:null},reason});await decideCustodyPolicy(prepared,{policyId:d.id,expectedRevision:d.revision,action:'submit',reason});return d;}

test('authorized policy preparation, submission, independent approval and separate activation are audited',async()=>{
  prepared=await actor();approver=await actor();activator=await actor();outsider=await actor();
  configure([prepared,approver,activator].map((a,i)=>({userId:a.identity.userId,branchId:a.branchId,actions:[['prepare','read'],['approve'],['activate']][i]})));
  await CustodyPolicyRevision.createIndexes();
  const draft=await prepareCustodyPolicy(prepared,{configuration:{separationOfDuties:'required',validityDays:30},reason});
  assert.equal(draft.status,'draft');
  const submitted=await decideCustodyPolicy(prepared,{policyId:draft.id,expectedRevision:1,action:'submit',reason});assert.equal(submitted.status,'pending_approval');
  await assert.rejects(decideCustodyPolicy(prepared,{policyId:draft.id,expectedRevision:1,action:'approve',reason,approvalReference:'synthetic-only-reference'}),e=>e instanceof CustodyPolicyManagementError&&e.code==='authority');
  await assert.rejects(decideCustodyPolicy(approver,{policyId:draft.id,expectedRevision:2,action:'approve',reason}),e=>e instanceof CustodyPolicyManagementError&&e.code==='invalid');
  const approved=await decideCustodyPolicy(approver,{policyId:draft.id,expectedRevision:1,action:'approve',reason,approvalReference:'SYNTHETIC-TEST-REFERENCE'});assert.equal(approved.status,'approved');
  await assert.rejects(decideCustodyPolicy(approver,{policyId:draft.id,expectedRevision:1,action:'activate',reason}),e=>e instanceof CustodyPolicyManagementError&&e.code==='authority');
  const active=await decideCustodyPolicy(activator,{policyId:draft.id,expectedRevision:1,action:'activate',reason});assert.equal(active.status,'active');
  const read=await getCustodyPolicy(prepared,draft.id);assert.equal(read.history.length,4);assert.equal(read.approvalReference,'SYNTHETIC-TEST-REFERENCE');
  assert.equal((await evaluateCustodyVerifierGrant({userId:prepared.identity.userId,branchId:prepared.branchId,sessionId:String((await Session.findOne({token:prepared.token}))!._id),scope:'student_custody'})).allowed,false);
});

test('explicit withdrawal and unauthorized or cross-Branch actions fail closed',async()=>{
  prepared=await actor();approver=await actor();activator=await actor();outsider=await actor();foreignBranch=String(state.foreign._id);
  configure([{userId:prepared.identity.userId,branchId:prepared.branchId,actions:['prepare','read']}]);
  const draft=await prepareCustodyPolicy(prepared,{configuration:{separationOfDuties:'not_configured',validityDays:null},reason});
  const withdrawn=await decideCustodyPolicy(prepared,{policyId:draft.id,expectedRevision:1,action:'withdraw',reason});assert.equal(withdrawn.status,'withdrawn');
  await assert.rejects(prepareCustodyPolicy(outsider,{configuration:{separationOfDuties:'not_configured',validityDays:null},reason}),e=>e instanceof CustodyPolicyManagementError&&e.code==='authority');
  const wrongBranch={...prepared,branchId:foreignBranch};
  await assert.rejects(getCustodyPolicy(wrongBranch,draft.id),e=>e instanceof CustodyPolicyManagementError&&e.code==='authority');
});

test('policy creator cannot self-approve and stale or concurrent revisions cannot both mutate',async()=>{
  prepared=await actor();approver=await actor();activator=await actor();
  configure([{userId:prepared.identity.userId,branchId:prepared.branchId,actions:['prepare','approve']},{userId:approver.identity.userId,branchId:prepared.branchId,actions:['approve']}]);
  const draft=await completeDraft();
  await assert.rejects(decideCustodyPolicy(prepared,{policyId:draft.id,expectedRevision:1,action:'approve',reason,approvalReference:'SYNTHETIC-REF'}),e=>e instanceof CustodyPolicyManagementError&&e.code==='self_approval');
  const results=await Promise.allSettled([1,2].map(()=>decideCustodyPolicy(approver,{policyId:draft.id,expectedRevision:1,action:'approve',reason,approvalReference:'SYNTHETIC-REF'})));
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.filter(x=>x.status==='rejected').length,1);
  await assert.rejects(decideCustodyPolicy(approver,{policyId:draft.id,expectedRevision:1,action:'approve',reason,approvalReference:'SYNTHETIC-REF'}),e=>e instanceof CustodyPolicyManagementError&&e.code==='conflict');
});

test('approved content is immutable and model save bypass is denied',async()=>{
  prepared=await actor();approver=await actor();activator=await actor();configure([{userId:prepared.identity.userId,branchId:prepared.branchId,actions:['prepare']},{userId:approver.identity.userId,branchId:prepared.branchId,actions:['approve']}]);
  const draft=await completeDraft();const approved=await decideCustodyPolicy(approver,{policyId:draft.id,expectedRevision:1,action:'approve',reason,approvalReference:'SYNTHETIC-REF'});
  const doc=await CustodyPolicyRevision.findOne({_id:draft.id}).select('+history').orFail();doc.configuration={separationOfDuties:'not_configured',validityDays:null};
  assert.throws(()=>doc.save(),/authorized lifecycle service/);
  await assert.rejects(decideCustodyPolicy(activator,{policyId:draft.id,expectedRevision:1,action:'activate',reason}),e=>e instanceof CustodyPolicyManagementError&&e.code==='authority');
  assert.equal((await CustodyPolicyRevision.findById(draft.id).lean())?.status,'approved');assert.equal(approved.status,'approved');
});

test('a failed transition leaves persisted policy state and history unchanged',async()=>{
  prepared=await actor();approver=await actor();configure([{userId:prepared.identity.userId,branchId:prepared.branchId,actions:['prepare']}]);
  const draft=await prepareCustodyPolicy(prepared,{configuration:{separationOfDuties:'not_configured',validityDays:null},reason});
  const before=await CustodyPolicyRevision.findById(draft.id).select('+history').lean();
  await assert.rejects(decideCustodyPolicy(approver,{policyId:draft.id,expectedRevision:1,action:'submit',reason}),e=>e instanceof CustodyPolicyManagementError&&e.code==='authority');
  const after=await CustodyPolicyRevision.findById(draft.id).select('+history').lean();assert.equal(after?.status,before?.status);assert.deepEqual(after?.history,before?.history);assert.equal(after?.revision,before?.revision);
});
