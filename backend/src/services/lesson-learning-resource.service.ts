import {createHash} from 'node:crypto';
import mongoose,{type ClientSession} from 'mongoose';
import User from '../models/user';
import Student from '../models/student';
import Subject from '../models/subject';
import Session from '../models/session';
import {StudentEnrollment,activeEnrollmentFilter} from '../models/studentEnrollment';
import {LessonLearningResource} from '../models/lessonLearningResource';
import {ProtectedEvidence} from '../models/protectedEvidence';
import {AcademicWorkAudience} from '../models/academicWorkAudience';
import {StudentLearningBookmark} from '../models/studentLearningBookmark';
import {readAcademicLessonAuthority,withAcademicLessonMutation,resolveAcademicWorkRecipients} from './academic-work.service';
import {communicationFence} from './teacher-communication-access.service';
import {currentAcademicActor,requireActiveAcademicBranch} from './teacher-scope.service';
import {resolveStudentReadScope} from './student-self-scope.service';
import {protectedEvidenceRuntime} from './protected-evidence-runtime';
import type {createProtectedEvidenceService} from './protected-evidence.service';
import type {EvidenceInput} from './protected-evidence-storage';
import {verifyAccessToken,type JwtPayload} from './jwt.service';
import {publishingAuthority,licensedRead,resourcePolicy,RESOURCE_ACTIONS,type ResourceAction} from './lesson-resource-policy';
import {objectBody,objectIdField,textField,enumField,RequestContractError} from '../utils/request-validation';

type Identity=JwtPayload|undefined;
type Runtime=ReturnType<typeof createProtectedEvidenceService>|null;
const unavailable=()=>new RequestContractError(404,'Learning resource is unavailable');
const conflict=()=>new RequestContractError(409,'Resource changed; refresh before retrying');
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const operation=(value:unknown)=>{const result=textField(value,'operation',80,16);if(!/^[A-Za-z0-9_-]+$/.test(result))throw new RequestContractError(400,'Invalid operation');return result;};
const dto=(row:InstanceType<typeof LessonLearningResource>)=>({id:String(row._id),lessonPlanId:String(row.lessonPlanId),lessonPlanRevision:row.lessonPlanRevision,
  subjectId:String(row.subjectId),title:row.title,status:row.status,revision:row.revision,publishedRevision:row.publishedRevision??null,
  licenseRef:row.licenseRef,usage:row.usage,contentType:row.contentType??null,byteLength:row.byteLength??null,
  offlineEligible:false as const,offlineReason:'secure_offline_policy_unconfigured' as const});

async function login(identity:Identity,token:string,tx?:ClientSession){
  const decoded=verifyAccessToken(token),actor=await currentAcademicActor(identity,tx);
  if(decoded.userId!==String(actor._id)||decoded.role!==actor.role)throw unavailable();
  const session=await Session.findOne({token,userId:actor._id,role:actor.role,isRevoked:false}).session(tx??null).read('primary').lean();
  if(!session)throw new RequestContractError(401,'Session is unavailable');
  await requireActiveAcademicBranch(String(actor.branchId),tx);
  return {actor,session,evidenceActor:{userId:String(actor._id),branchId:String(actor.branchId),sessionId:String(session._id)}};
}
async function teacher(identity:Identity,token:string,lessonId:unknown,action:ResourceAction){
  const context=await login(identity,token);
  if(context.actor.role!=='teacher')throw unavailable();
  const authority=await readAcademicLessonAuthority(identity,lessonId);
  publishingAuthority(authority.scope.actorId,authority.scope.branchId,action);
  return {...context,authority};
}
export async function listTeacherLessonResources(identity:Identity,token:string,lessonId:unknown,query:Record<string,unknown>={}){
  if(Object.keys(query).some(key=>key!=='cursor'))throw new RequestContractError(400,'Unsupported filters');
  const cursor=query.cursor===undefined?undefined:objectIdField(query.cursor,'cursor');
  const ctx=await teacher(identity,token,lessonId,'read');
  const rows=await LessonLearningResource.find({branchId:ctx.authority.scope.branchId,lessonPlanId:ctx.authority.plan._id,publisherId:ctx.actor._id,...(cursor?{_id:{$lt:cursor}}:{})}).sort({_id:-1}).limit(51).read('primary');
  const page=rows.slice(0,50);
  const allowedActions=RESOURCE_ACTIONS.filter(action=>{try{publishingAuthority(String(ctx.actor._id),ctx.authority.scope.branchId,action);return true;}catch{return false;}});
  return {items:page.map(dto),nextCursor:rows.length>50?String(page.at(-1)!._id):null,allowedActions,licenseOptions:resourcePolicy().licenses.filter(value=>value.branchId===ctx.authority.scope.branchId).map(value=>({reference:value.reference,downloadAllowed:value.downloadAllowed})),offlineSupported:false};
}
export async function prepareLessonResource(identity:Identity,token:string,lessonId:unknown,raw:unknown){
  const input=objectBody(raw,['title','licenseRef','usage','operationId']);
  const title=textField(input.title,'title',200,1),licenseRef=textField(input.licenseRef,'license reference',120,1),usage=enumField(input.usage,'usage',['view_only','download_allowed'] as const),op=operation(input.operationId);
  await teacher(identity,token,lessonId,'prepare');
  const fingerprint=digest({lessonId:String(lessonId),title,licenseRef,usage});
  return withAcademicLessonMutation(identity,token,lessonId,async(tx,authority)=>{
    publishingAuthority(authority.scope.actorId,authority.scope.branchId,'prepare',licenseRef,usage);
    const replay=await LessonLearningResource.findOne({publisherId:authority.scope.actorId,createOperationId:op}).session(tx);
    if(replay){if(replay.createFingerprint!==fingerprint)throw conflict();return dto(replay);}
    if(authority.plan.state!=='approved'||!authority.plan.approvedRevision)throw conflict();
    const row=new LessonLearningResource({branchId:authority.scope.branchId,lessonPlanId:authority.plan._id,lessonPlanRevision:authority.plan.approvedRevision,
      subjectId:authority.plan.subjectId,classId:authority.plan.classId,sectionId:authority.plan.sectionId,publisherId:authority.scope.actorId,title,licenseRef,usage,
      createOperationId:op,createFingerprint:fingerprint});
    await row.save({session:tx});return dto(row);
  });
}
async function ownedResource(identity:Identity,token:string,id:unknown,action:ResourceAction){
  const row=await LessonLearningResource.findById(objectIdField(id,'resource')).select('+evidenceDigest').read('primary');
  if(!row)throw unavailable();
  const ctx=await teacher(identity,token,String(row.lessonPlanId),action);
  if(String(row.publisherId)!==String(ctx.actor._id)||String(row.branchId)!==ctx.authority.scope.branchId)throw unavailable();
  publishingAuthority(ctx.authority.scope.actorId,ctx.authority.scope.branchId,action,row.licenseRef,row.usage);
  return {row,ctx};
}
export async function uploadLessonResource(identity:Identity,token:string,id:unknown,type:string,op:string,source:EvidenceInput,runtime:Runtime=protectedEvidenceRuntime){
  const initial=await ownedResource(identity,token,id,'upload');operation(op);
  if(initial.row.status!=='draft')throw conflict();
  if(!['application/pdf','image/png','image/jpeg'].includes(type))throw new RequestContractError(400,'Choose PDF, PNG or JPEG');
  const retentionPolicyRef=process.env.LESSON_RESOURCE_RETENTION_POLICY_REF;
  if(!runtime||!retentionPolicyRef)throw new RequestContractError(503,'Protected lesson storage is unavailable');
  return runtime.ingest({actor:initial.ctx.evidenceActor,operationId:op,domain:'lesson_resource',purpose:'lesson_material',ownerType:'teacher',ownerId:String(initial.ctx.actor._id),
    resourceId:String(initial.row._id),retentionPolicyRef,declaredContentType:type,source,authorize:async request=>{
      try{const current=await ownedResource(identity,token,id,'upload');return current.row.status==='draft'&&current.row.revision===initial.row.revision&&
        current.ctx.authority.plan.approvedRevision===initial.row.lessonPlanRevision&&request.action==='upload'&&request.domain==='lesson_resource'&&request.purpose==='lesson_material'&&
        request.ownerType==='teacher'&&request.ownerId===String(current.ctx.actor._id)&&request.resourceId===String(current.row._id)&&request.branchId===current.ctx.authority.scope.branchId&&request.actorId===String(current.ctx.actor._id);
      }catch{return false;}
    }});
}
export async function mutateLessonResource(identity:Identity,token:string,id:unknown,raw:unknown){
  const input=objectBody(raw,['action','expectedRevision','operationId','evidenceId']);
  const action=enumField(input.action,'action',['associate','publish','withdraw'] as const),op=operation(input.operationId);
  if(typeof input.expectedRevision!=='number'||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<1)throw conflict();
  if(action!=='associate'&&input.evidenceId!==undefined)throw new RequestContractError(400,'Unexpected evidence');
  const initial=await ownedResource(identity,token,id,action),fingerprint=digest({action,expectedRevision:input.expectedRevision,...(action==='associate'?{evidenceId:input.evidenceId}:{})});
  return withAcademicLessonMutation(identity,token,String(initial.row.lessonPlanId),async(tx,authority)=>{
    publishingAuthority(authority.scope.actorId,authority.scope.branchId,action,initial.row.licenseRef,initial.row.usage);
    const row=await LessonLearningResource.findOne({_id:initial.row._id,publisherId:authority.scope.actorId,branchId:authority.scope.branchId}).select('+evidenceDigest').session(tx);
    if(!row)throw unavailable();
    const replay=row.operations.find(value=>value.id===op);
    if(replay){if(replay.fingerprint!==fingerprint)throw conflict();return dto(row);}
    if(row.revision!==input.expectedRevision||row.operations.length>=256)throw conflict();
    // Keep the final history slot available for a terminal withdrawal. A
    // published resource must remain withdrawable within the fixed history cap.
    if(action!=='withdraw'&&row.operations.length>=255)throw conflict();
    if(action==='withdraw'){
      if(row.status==='withdrawn')throw conflict();row.status='withdrawn';
    }else{
      if(row.status!=='draft'||authority.plan.state!=='approved'||authority.plan.approvedRevision!==row.lessonPlanRevision)throw conflict();
      const evidenceId=action==='associate'?textField(input.evidenceId,'evidence',32,32):row.evidenceId;
      if(!evidenceId||!/^[a-f0-9]{32}$/.test(evidenceId))throw conflict();
      const evidence=await ProtectedEvidence.findOne({evidenceId,branchId:row.branchId,domain:'lesson_resource',purpose:'lesson_material',ownerType:'teacher',ownerId:row.publisherId,
        resourceId:row._id,uploaderId:row.publisherId,status:'available',scanStatus:'clean'}).select('+sha256 +scanDigest').session(tx);
      if(!evidence||!evidence.sha256||evidence.sha256!==evidence.scanDigest||!evidence.detectedContentType||!evidence.byteLength)throw conflict();
      const fenced=await ProtectedEvidence.updateOne({_id:evidence._id,revision:evidence.revision,status:'available'},{$inc:{__v:1}},{session:tx});if(!fenced.matchedCount)throw conflict();
      if(action==='associate'){
        row.evidenceId=evidenceId;row.evidenceRevision=evidence.revision;row.evidenceDigest=evidence.sha256;row.contentType=evidence.detectedContentType;row.byteLength=evidence.byteLength;
      }else{
        if(row.evidenceRevision!==evidence.revision||row.evidenceDigest!==evidence.sha256)throw conflict();
        const recipients=await resolveAcademicWorkRecipients(authority.scope.branchId,{classId:String(row.classId),sectionId:String(row.sectionId)},tx,500);
        if(!recipients.length||recipients.length>500)throw new RequestContractError(409,'Publication audience is empty or exceeds the supported bound');
        for(const recipient of recipients){
          await communicationFence(tx,Student.collection.name,String(recipient.studentId));
          await communicationFence(tx,User.collection.name,String(recipient.recipientUserId));
          const membership=await StudentEnrollment.findOne({studentId:recipient.studentId,branchId:row.branchId,classId:row.classId,sectionId:row.sectionId,...activeEnrollmentFilter(),effectiveTo:null}).session(tx);
          if(!membership)throw conflict();await communicationFence(tx,StudentEnrollment.collection.name,String(membership._id));
        }
        row.status='published';row.publishedRevision=row.revision+1;
        await AcademicWorkAudience.insertMany(recipients.map(value=>({branchId:row.branchId,workType:'lesson_resource',workId:row._id,publishedRevision:row.publishedRevision,
          studentId:value.studentId,recipientUserId:value.recipientUserId,admissionNumber:value.admissionNumber,studentName:value.studentName,entitledAt:new Date()})),{session:tx});
      }
    }
    row.revision++;row.operations.push({id:op,fingerprint,action,revision:row.revision,actorId:new mongoose.Types.ObjectId(authority.scope.actorId),at:new Date()});
    await row.save({session:tx});return dto(row);
  });
}
async function studentResource(identity:Identity,token:string,id:unknown,publishedRevision:unknown,download:boolean){
  if(!['string','number'].includes(typeof publishedRevision)||!/^[1-9]\d*$/.test(String(publishedRevision))||!Number.isSafeInteger(Number(publishedRevision)))throw new RequestContractError(400,'Invalid publication revision');
  const ctx=await login(identity,token);if(ctx.actor.role!=='student')throw unavailable();
  const student=await Student.findOne({isActive:true}).where('userId').equals(ctx.actor._id).where('branchId').equals(ctx.actor.branchId).lean();if(!student)throw unavailable();
  const row=await LessonLearningResource.findOne({_id:objectIdField(id,'resource'),branchId:String(ctx.actor.branchId),status:'published',publishedRevision:Number(publishedRevision)}).select('+evidenceDigest').read('primary');
  if(!row||!await AcademicWorkAudience.exists({branchId:row.branchId,workType:'lesson_resource',workId:row._id,publishedRevision:row.publishedRevision,studentId:String(student._id),recipientUserId:ctx.actor._id,state:'assigned'}))throw unavailable();
  licensedRead(String(row.branchId),row.licenseRef,download);
  if(download){if(row.usage!=='download_allowed')throw unavailable();const current=await resolveStudentReadScope(String(ctx.actor._id),String(row.branchId));if(String(current.enrollment.classId)!==String(row.classId)||String(current.enrollment.sectionId)!==String(row.sectionId))throw unavailable();}
  return {row,ctx,student};
}
export async function readLessonResource(identity:Identity,token:string,id:unknown,publishedRevision:unknown,mode:'view'|'download',runtime:Runtime=protectedEvidenceRuntime){
  const initial=await studentResource(identity,token,id,publishedRevision,mode==='download');
  if(!runtime)throw new RequestContractError(503,'Protected lesson storage is unavailable');
  if(!initial.row.evidenceId)throw unavailable();
  const result=await runtime.readAvailable({actor:initial.ctx.evidenceActor,evidenceId:initial.row.evidenceId,authorize:async request=>{
    try{const current=await studentResource(identity,token,id,publishedRevision,mode==='download');
      const evidence=await ProtectedEvidence.findOne({evidenceId:current.row.evidenceId,revision:current.row.evidenceRevision,status:'available',scanStatus:'clean'}).select('+sha256 +scanDigest').lean();
      return !!evidence&&evidence.sha256===current.row.evidenceDigest&&evidence.scanDigest===current.row.evidenceDigest&&request.action==='read'&&
        request.domain==='lesson_resource'&&request.purpose==='lesson_material'&&request.ownerType==='teacher'&&request.ownerId===String(current.row.publisherId)&&request.resourceId===String(current.row._id)&&request.branchId===String(current.row.branchId)&&request.actorId===String(current.ctx.actor._id);
    }catch{return false;}
  }});
  if(createHash('sha256').update(result.content).digest('hex')!==initial.row.evidenceDigest||result.metadata.revision!==initial.row.evidenceRevision)throw unavailable();
  return result;
}
export async function listStudentLessonResources(identity:Identity,token:string,query:Record<string,unknown>,runtime:Runtime=protectedEvidenceRuntime){
  if(Object.keys(query).some(key=>!['limit','cursor','q','subjectId','contentType','bookmarked'].includes(key)))throw new RequestContractError(400,'Unsupported filters');
  const limit=query.limit===undefined?25:Number(query.limit);if(!Number.isSafeInteger(limit)||limit<1||limit>50)throw new RequestContractError(400,'Invalid limit');
  const search=query.q===undefined?'':textField(query.q,'search',80).toLowerCase();
  const cursor=query.cursor===undefined?undefined:objectIdField(query.cursor,'cursor');
  const subject=query.subjectId===undefined?undefined:objectIdField(query.subjectId,'subject');
  const type=query.contentType===undefined?undefined:enumField(query.contentType,'content type',['application/pdf','image/png','image/jpeg'] as const);
  if(query.bookmarked!==undefined&&query.bookmarked!=='true'&&query.bookmarked!=='false')throw new RequestContractError(400,'Invalid bookmark filter');
  const ctx=await login(identity,token);if(ctx.actor.role!=='student')throw unavailable();
  const student=await Student.findOne({isActive:true}).where('userId').equals(ctx.actor._id).where('branchId').equals(ctx.actor.branchId).lean();if(!student)throw unavailable();
  const audience=await AcademicWorkAudience.find({branchId:String(ctx.actor.branchId),recipientUserId:ctx.actor._id,studentId:String(student._id),workType:'lesson_resource',state:'assigned',...(cursor?{_id:{$lt:cursor}}:{})}).sort({_id:-1}).limit(limit+1).lean();
  const page=audience.slice(0,limit),items=[];
  for(const entry of page){
    let access:Awaited<ReturnType<typeof studentResource>>;try{access=await studentResource(identity,token,String(entry.workId),entry.publishedRevision,false);}catch(error){if(error instanceof RequestContractError&&[403,404].includes(error.status))continue;throw error;}
    const row=access.row;if(subject&&String(row.subjectId)!==subject||type&&row.contentType!==type||search&&!row.title.toLowerCase().includes(search))continue;
    const bookmark=await StudentLearningBookmark.exists({userId:ctx.actor._id,lessonResourceId:row._id,publishedRevision:row.publishedRevision});if(query.bookmarked==='true'&&!bookmark)continue;
    let downloadEligible=false;try{await studentResource(identity,token,String(row._id),row.publishedRevision,true);downloadEligible=true;}catch{/* Online historical access remains independent of current download eligibility. */}
    const evidence=await ProtectedEvidence.exists({evidenceId:row.evidenceId,revision:row.evidenceRevision,branchId:row.branchId,
      resourceId:row._id,domain:'lesson_resource',purpose:'lesson_material',ownerType:'teacher',ownerId:row.publisherId,
      sha256:row.evidenceDigest,scanDigest:row.evidenceDigest,status:'available',scanStatus:'clean'});
    const subjectRecord=await Subject.findOne({_id:row.subjectId,branchId:row.branchId}).select('name').lean();
    items.push({...dto(row),subjectName:subjectRecord?.name??'Lesson subject',bookmarked:!!bookmark,available:!!evidence&&runtime!==null,
      availability:!evidence?'evidence_unavailable':runtime===null?'provider_unavailable':'available',
      downloadEligible:!!evidence&&downloadEligible&&runtime!==null});
  }
  return {items,nextCursor:audience.length>limit&&page.length?String(page.at(-1)!._id):null};
}
export async function bookmarkLessonResource(identity:Identity,token:string,id:unknown,publishedRevision:unknown,saved:boolean){
  const access=await studentResource(identity,token,id,publishedRevision,false);
  const key={userId:access.ctx.actor._id,studentId:access.student._id,branchId:access.row.branchId,lessonResourceId:access.row._id,publishedRevision:access.row.publishedRevision,resourceId:'file'};
  if(saved)await StudentLearningBookmark.updateOne(key,{$setOnInsert:key},{upsert:true});else await StudentLearningBookmark.deleteOne(key);
  return {id:String(access.row._id),publishedRevision:access.row.publishedRevision,bookmarked:saved};
}
export const ensureLessonResourceIndexes=()=>LessonLearningResource.createIndexes();
