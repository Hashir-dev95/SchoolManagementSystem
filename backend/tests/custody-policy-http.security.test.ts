import assert from 'node:assert/strict';
import {after,beforeEach,test} from 'node:test';
import User from '../src/models/user';
import Session from '../src/models/session';
import {CustodyPolicyRevision} from '../src/models/custodyPolicyRevision';
import {generateAccessToken} from '../src/services/jwt.service';
import {apiHttp,oid,put,state} from './helpers/student-workspace.fixture';

const old=process.env.CUSTODY_POLICY_MANAGEMENT_JSON;
beforeEach(()=>{delete process.env.CUSTODY_POLICY_MANAGEMENT_JSON;});
after(()=>{if(old===undefined)delete process.env.CUSTODY_POLICY_MANAGEMENT_JSON;else process.env.CUSTODY_POLICY_MANAGEMENT_JSON=old;});
async function makeUser(role:'super_admin'|'principal'='super_admin') {const u=await User.create({fullName:'Synthetic policy operator',email:`${oid()}@test.invalid`,password:'test-only',role,isActive:true});const token=generateAccessToken(String(u._id),role);await put(Session,{token,userId:u._id,role,isRevoked:false});return{user:u,token};}
function allow(rows:Array<{userId:string;branchId:string;actions:string[]}>) {process.env.CUSTODY_POLICY_MANAGEMENT_JSON=JSON.stringify(rows);}
const root='/admin/custody-policies';const reason='Synthetic API lifecycle operation';const config={separationOfDuties:'required',validityDays:30};
test('authenticated policy APIs expose capabilities, list/detail and enforce independent lifecycle actions',async()=>{
 const prep=await makeUser(),approve=await makeUser(),activate=await makeUser();
 allow([{userId:String(prep.user._id),branchId:String(state.branch._id),actions:['prepare','read']},{userId:String(approve.user._id),branchId:String(state.branch._id),actions:['approve']},{userId:String(activate.user._id),branchId:String(state.branch._id),actions:['activate']}]);
 const caps=await apiHttp(`${root}/capabilities`,prep.token);assert.equal(caps.status,200);assert.equal(JSON.stringify(caps.json).includes('userId'),false);
 const created=await apiHttp(root,prep.token,{branchId:String(state.branch._id),configuration:config,reason});assert.equal(created.status,201);const policyId=created.json.data.id;
 assert.equal((await apiHttp(`${root}?branchId=${state.branch._id}`,prep.token)).status,200);
 assert.equal((await apiHttp(`${root}/${policyId}?branchId=${state.branch._id}`,prep.token)).status,200);
 const submitted=await apiHttp(`${root}/${policyId}/actions/submit`,prep.token,{branchId:String(state.branch._id),expectedRevision:1,reason});assert.equal(submitted.status,200);
 assert.equal((await apiHttp(`${root}/${policyId}/actions/approve`,approve.token,{branchId:String(state.branch._id),expectedRevision:1,reason})).status,400,'approval reference is required');
 const approved=await apiHttp(`${root}/${policyId}/actions/approve`,approve.token,{branchId:String(state.branch._id),expectedRevision:1,reason,approvalReference:'SYNTHETIC-REFERENCE'});assert.equal(approved.status,200);
 assert.equal((await apiHttp(`${root}/${policyId}/actions/activate`,approve.token,{branchId:String(state.branch._id),expectedRevision:1,reason})).status,403);
 const active=await apiHttp(`${root}/${policyId}/actions/activate`,activate.token,{branchId:String(state.branch._id),expectedRevision:1,reason});assert.equal(active.status,200);assert.equal(active.json.data.status,'active');
 assert.equal((await CustodyPolicyRevision.findById(policyId).lean())?.status,'active');
});
test('HTTP policy authority denies missing auth, wrong role, absent grants, foreign Branch and self approval',async()=>{
 const prep=await makeUser(),other=await makeUser(),principal=await makeUser('principal');
 assert.equal((await apiHttp(`${root}/capabilities`,'' )).status,401);
 assert.equal((await apiHttp(`${root}/capabilities`,principal.token)).status,403);
 assert.equal((await apiHttp(root,prep.token,{branchId:String(state.branch._id),configuration:config,reason})).status,403);
 allow([{userId:String(prep.user._id),branchId:String(state.branch._id),actions:['prepare','approve','read']}]);
 const created=await apiHttp(root,prep.token,{branchId:String(state.branch._id),configuration:config,reason});const id=created.json.data.id;
 assert.equal((await apiHttp(`${root}/${id}?branchId=${state.foreign._id}`,prep.token)).status,403);
 await apiHttp(`${root}/${id}/actions/submit`,prep.token,{branchId:String(state.branch._id),expectedRevision:1,reason});
 assert.equal((await apiHttp(`${root}/${id}/actions/approve`,prep.token,{branchId:String(state.branch._id),expectedRevision:1,reason,approvalReference:'SYNTHETIC'})).status,403);
 allow([{userId:String(other.user._id),branchId:String(state.branch._id),actions:['approve']}]);
 const stale=await apiHttp(`${root}/${id}/actions/approve`,other.token,{branchId:String(state.branch._id),expectedRevision:99,reason,approvalReference:'SYNTHETIC'});assert.equal(stale.status,409);
 const outcomes=await Promise.all([1,2].map(()=>apiHttp(`${root}/${id}/actions/approve`,other.token,{branchId:String(state.branch._id),expectedRevision:1,reason,approvalReference:'SYNTHETIC'})));
 assert.equal(outcomes.filter(x=>x.status===200).length,1);assert.equal(outcomes.filter(x=>x.status===409).length,1);
});
test('strict policy HTTP validation and explicit authorized withdrawal',async()=>{
 const prep=await makeUser();allow([{userId:String(prep.user._id),branchId:String(state.branch._id),actions:['prepare','read']}]);
 assert.equal((await apiHttp(root,prep.token,{branchId:String(state.branch._id),configuration:{...config,unexpected:true},reason})).status,400);
 const created=await apiHttp(root,prep.token,{branchId:String(state.branch._id),configuration:config,reason});
 assert.equal((await apiHttp(`${root}/${created.json.data.id}/actions/withdraw`,prep.token,{branchId:String(state.branch._id),expectedRevision:1,reason})).status,200);
 assert.equal((await CustodyPolicyRevision.findById(created.json.data.id).lean())?.status,'withdrawn');
});
