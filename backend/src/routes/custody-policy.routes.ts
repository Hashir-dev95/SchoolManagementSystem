import {Router,type Response} from 'express';
import {authenticateToken,type AuthenticatedRequest} from '../middleware/auth.middleware';
import {requireRole} from '../middleware/rbac.middleware';
import {CustodyPolicyManagementError,getCustodyPolicyManagementCapabilities,listCustodyPolicies,getCustodyPolicy,prepareCustodyPolicy,decideCustodyPolicy} from '../services/custody-policy-management.service';

const router=Router();
class InputError extends Error{}
const invalid=():never=>{throw new InputError('Invalid custody policy request');};
function keys(value:unknown,allowed:readonly string[]){if(!value||typeof value!=='object'||Array.isArray(value))return invalid();const row=value as Record<string,unknown>;if(Object.keys(row).some(key=>!allowed.includes(key)))return invalid();return row;}
function id(value:unknown){if(typeof value!=='string'||!/^[a-f\d]{24}$/i.test(value))return invalid();return value.toLowerCase();}
function param(value:string|string[]|undefined){return id(typeof value==='string'?value:undefined);}
function revision(value:unknown){if(!Number.isSafeInteger(value)||Number(value)<1)return invalid();return Number(value);}
function context(req:AuthenticatedRequest){return{identity:req.user,token:req.headers.authorization?.slice(7)??''};}
function status(error:unknown){if(error instanceof InputError)return{code:400,message:'Invalid custody policy request'};if(error instanceof CustodyPolicyManagementError){if(error.code==='invalid')return{code:400,message:'Invalid custody policy request'};if(error.code==='session')return{code:401,message:'Session is unavailable'};if(error.code==='actor'||error.code==='authority')return{code:403,message:'Custody policy management is not permitted'};if(error.code==='unavailable')return{code:404,message:'Custody policy is unavailable'};if(error.code==='self_approval')return{code:403,message:'Independent custody policy authority is required'};if(error.code==='conflict')return{code:409,message:'Custody policy changed; refresh and retry'};}return{code:500,message:'Custody policy service is unavailable'};}
const endpoint=(run:(req:AuthenticatedRequest)=>Promise<unknown>,success=200)=>async(req:AuthenticatedRequest,res:Response)=>{res.setHeader('Cache-Control','no-store');try{res.status(success).json({success:true,data:await run(req)});}catch(error){const result=status(error);res.status(result.code).json({success:false,message:result.message});}};
router.use(authenticateToken,requireRole('super_admin'));
router.get('/capabilities',endpoint(async req=>{if(Object.keys(req.query).length)invalid();return getCustodyPolicyManagementCapabilities(context(req));}));
router.get('/',endpoint(async req=>{const query=keys(req.query,['branchId']);return listCustodyPolicies({...context(req),branchId:id(query.branchId)});}));
router.get('/:policyId',endpoint(async req=>{const query=keys(req.query,['branchId']);const branchId=id(query.branchId);const capabilities=await getCustodyPolicyManagementCapabilities(context(req));if(!capabilities.branches.some(row=>row.id===branchId&&row.actions.includes('read')))throw new CustodyPolicyManagementError('authority');return getCustodyPolicy({...context(req),branchId},param(req.params.policyId));}));
router.post('/',endpoint(async req=>{if(Object.keys(req.query).length)invalid();const body=keys(req.body,['branchId','configuration','reason']);if(typeof body.reason!=='string')invalid();return prepareCustodyPolicy({...context(req),branchId:id(body.branchId)},{configuration:body.configuration,reason:body.reason as string});},201));
router.post('/:policyId/actions/:action',endpoint(async req=>{if(Object.keys(req.query).length)invalid();const action=typeof req.params.action==='string'?req.params.action:'';if(!['submit','withdraw','approve','activate'].includes(action))invalid();const body=keys(req.body,['branchId','expectedRevision','reason','approvalReference']);if(typeof body.reason!=='string')invalid();if(body.approvalReference!==undefined&&typeof body.approvalReference!=='string')invalid();return decideCustodyPolicy({...context(req),branchId:id(body.branchId)},{policyId:param(req.params.policyId),expectedRevision:revision(body.expectedRevision),action:action as 'submit'|'withdraw'|'approve'|'activate',reason:body.reason as string,...(body.approvalReference===undefined?{}:{approvalReference:body.approvalReference as string})});}));
export default router;
