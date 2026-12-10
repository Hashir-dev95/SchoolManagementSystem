import {Types} from 'mongoose';
import {RequestContractError} from '../utils/request-validation';
export const RESOURCE_ACTIONS = ['read','prepare','upload','associate','publish','withdraw'] as const;
export type ResourceAction = typeof RESOURCE_ACTIONS[number];
type Grant = {userId:string;branchId:string;actions:ResourceAction[]};
type License = {reference:string;branchId:string;viewAllowed:boolean;downloadAllowed:boolean};
const record = (value:unknown):value is Record<string,unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const keys = (value:Record<string,unknown>, allowed:string[]) => Object.keys(value).every(key=>allowed.includes(key));
export function resourcePolicy() {
  const deny=()=>new RequestContractError(403,'Learning resource policy is unavailable');
  let input:unknown;try {input=JSON.parse(process.env.ACADEMIC_RESOURCE_PUBLISHING ?? '{}');} catch {throw deny();}
  if(!record(input)||!keys(input,['grants','licenses'])||!Array.isArray(input.grants)||!Array.isArray(input.licenses)||input.grants.length>1000||input.licenses.length>1000)throw deny();
  const grants:Grant[]=input.grants.map(value=>{
    if(!record(value)||!keys(value,['userId','branchId','actions'])||typeof value.userId!=='string'||!Types.ObjectId.isValid(value.userId)||typeof value.branchId!=='string'||!Types.ObjectId.isValid(value.branchId)||!Array.isArray(value.actions)||!value.actions.length||value.actions.some(action=>!RESOURCE_ACTIONS.includes(action)))throw deny();
    return {userId:value.userId,branchId:value.branchId,actions:value.actions};
  });
  const licenses:License[]=input.licenses.map(value=>{
    if(!record(value)||!keys(value,['reference','branchId','viewAllowed','downloadAllowed'])||typeof value.reference!=='string'||!/^[A-Za-z0-9._:-]{1,120}$/.test(value.reference)||typeof value.branchId!=='string'||!Types.ObjectId.isValid(value.branchId)||value.viewAllowed!==true||typeof value.downloadAllowed!=='boolean')throw deny();
    return {reference:value.reference,branchId:value.branchId,viewAllowed:true,downloadAllowed:value.downloadAllowed};
  });
  if(new Set(grants.map(value=>`${value.userId}:${value.branchId}`)).size!==grants.length||new Set(licenses.map(value=>`${value.branchId}:${value.reference}`)).size!==licenses.length)throw deny();
  return {grants,licenses};
}
export function publishingAuthority(userId:string,branchId:string,action:ResourceAction,licenseRef?:string,usage?:string) {
  const policy=resourcePolicy();
  if(!policy.grants.some(value=>value.userId===userId&&value.branchId===branchId&&value.actions.includes(action)))throw new RequestContractError(403,'Resource action is not authorized');
  if(licenseRef!==undefined){const license=policy.licenses.find(value=>value.branchId===branchId&&value.reference===licenseRef);if(!license||usage==='download_allowed'&&!license.downloadAllowed)throw new RequestContractError(403,'Resource usage is not licensed');}
}
export function licensedRead(branchId:string,reference:string,download:boolean) {
  const license=resourcePolicy().licenses.find(value=>value.branchId===branchId&&value.reference===reference);
  if(!license||download&&!license.downloadAllowed)throw new RequestContractError(403,'Resource usage is unavailable');
}
