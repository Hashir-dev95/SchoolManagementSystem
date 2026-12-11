import assert from 'node:assert/strict';
import {after,before,beforeEach,test} from 'node:test';
import type {Server} from 'node:http';
import mongoose from 'mongoose';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import app from '../src/app';
import User,{type UserRole} from '../src/models/user';
import Branch from '../src/models/branch';
import Session from '../src/models/session';
import SchoolClass from '../src/models/schoolClass';
import Section from '../src/models/section';
import {AcademicPeriod} from '../src/models/academicPeriod';
import {StudentEnrollment} from '../src/models/studentEnrollment';
import Subject from '../src/models/subject';
import {ClassSubject} from '../src/models/classSubject';
import Student from '../src/models/student';
import TeacherAssignment from '../src/models/teacherAssignment';
import {Syllabus} from '../src/models/syllabus';
import {LessonPlan} from '../src/models/lessonPlan';
import {AcademicWorkAudience} from '../src/models/academicWorkAudience';
import {LessonStudyMaterial,ensureLessonStudyMaterialIndexes} from '../src/models/lessonStudyMaterial';
import {StudentPersonalNote} from '../src/models/studentPersonalNote';
import {StudentRevisionTask} from '../src/models/studentRevisionTask';
import {StudentLearningBookmark} from '../src/models/studentLearningBookmark';
import ApprovalRequest from '../src/models/approvalRequest';
import {generateAccessToken} from '../src/services/jwt.service';
import {registerSession} from '../src/services/session.service';
import {schoolToday} from '../src/services/school-date.service';
import {ensureAcademicWorkIndexes} from '../src/services/academic-work.service';

let repl:MongoMemoryReplSet,server:Server,base:string;
let branch:mongoose.Types.ObjectId,foreignBranch:mongoose.Types.ObjectId,planId:mongoose.Types.ObjectId,studentId:mongoose.Types.ObjectId;
let teacher:{id:mongoose.Types.ObjectId;token:string},principal:{id:mongoose.Types.ObjectId;token:string},learner:{id:mongoose.Types.ObjectId;token:string},outsider:{id:mongoose.Types.ObjectId;token:string};
const oldSecret=process.env.JWT_SECRET,oldResource=process.env.ACADEMIC_RESOURCE_PUBLISHING,oldApproval=process.env.PRINCIPAL_APPROVAL_AUTHORITY;
const oid=()=>new mongoose.Types.ObjectId();
const actor=async(role:UserRole,branchId:mongoose.Types.ObjectId)=>{const id=oid();await User.collection.insertOne({_id:id,fullName:`Synthetic ${role}`,email:`${id}@test.invalid`,password:'private',role,branchId,isActive:true});const token=generateAccessToken(String(id),role);await registerSession(String(id),token,role);return{id,token};};
const request=async(path:string,person:{token:string},method='GET',body?:unknown)=>{const response=await fetch(base+path,{method,headers:{Authorization:`Bearer ${person.token}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});return{status:response.status,json:await response.json() as any};};

before(async()=>{process.env.JWT_SECRET='study-tools-isolated-test-secret';repl=await MongoMemoryReplSet.create({replSet:{count:1}});await mongoose.connect(repl.getUri(),{dbName:'track_b5_study_tools',autoIndex:false});await ensureAcademicWorkIndexes();await ensureLessonStudyMaterialIndexes();server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));base=`http://127.0.0.1:${(server.address() as {port:number}).port}/api`;});
beforeEach(async()=>{
  for(const model of [LessonStudyMaterial,StudentPersonalNote,StudentRevisionTask,StudentLearningBookmark,ApprovalRequest,AcademicWorkAudience,StudentEnrollment,AcademicPeriod,LessonPlan,Syllabus,TeacherAssignment,Student,ClassSubject,Subject,Section,SchoolClass,Session,User,Branch])await model.collection.deleteMany({});
  branch=oid();foreignBranch=oid();await Branch.collection.insertMany([{_id:branch,name:'Synthetic Branch',code:'SYN',address:'Synthetic',city:'Lahore',isActive:true},{_id:foreignBranch,name:'Other Branch',code:'OTH',address:'Synthetic',city:'Lahore',isActive:true}]);
  teacher=await actor('teacher',branch);principal=await actor('principal',branch);learner=await actor('student',branch);outsider=await actor('student',foreignBranch);
  const periodId=oid(),classId=oid(),sectionId=oid(),subjectId=oid(),assignmentId=oid(),otherPeriodId=oid(),otherClassId=oid(),otherSectionId=oid(),otherStudentId=oid(),syllabusId=oid(),topic=oid(),unit=oid();planId=oid();studentId=oid();const now=new Date();
  await AcademicPeriod.collection.insertOne({_id:periodId,branchId:branch,name:'Synthetic term',code:`T-${periodId.toString().slice(-8)}`,startDate:'2026-01-01',endDate:'2027-12-31',status:'active',revision:1,createdBy:teacher.id,updatedBy:teacher.id});
  await SchoolClass.collection.insertOne({_id:classId,branchId:branch,academicPeriodId:periodId,name:'Grade 8',code:'8',academicYear:'2026',isActive:true});await Section.collection.insertOne({_id:sectionId,branchId:branch,classId,name:'A',code:'A',isActive:true});await Subject.collection.insertOne({_id:subjectId,branchId:branch,name:'Mathematics',isActive:true});await ClassSubject.collection.insertOne({branchId:branch,academicPeriodId:periodId,classId,subjectId,createdBy:teacher.id,updatedBy:teacher.id,isActive:true});
  await TeacherAssignment.collection.insertOne({_id:assignmentId,teacherId:teacher.id,branchId:branch,classId,sectionId,subjectId,validFrom:new Date(now.getTime()-86400000),validUntil:new Date(now.getTime()+86400000*30),isActive:true,createdBy:teacher.id,updatedBy:teacher.id});
  await Student.collection.insertOne({_id:studentId,userId:learner.id,branchId:branch,classId,sectionId,admissionNumber:'SYN-1',isActive:true});await StudentEnrollment.collection.insertOne({studentId,branchId:branch,academicPeriodId:periodId,classId,sectionId,status:'active',effectiveFrom:new Date(now.getTime()-86400000),effectiveTo:null,reason:'Synthetic fixture',createdBy:teacher.id,updatedBy:teacher.id});
  await AcademicPeriod.collection.insertOne({_id:otherPeriodId,branchId:foreignBranch,name:'Other synthetic term',code:`O-${otherPeriodId.toString().slice(-8)}`,startDate:'2026-01-01',endDate:'2027-12-31',status:'active',revision:1,createdBy:outsider.id,updatedBy:outsider.id});await SchoolClass.collection.insertOne({_id:otherClassId,branchId:foreignBranch,academicPeriodId:otherPeriodId,name:'Other grade',code:'9',academicYear:'2026',isActive:true});await Section.collection.insertOne({_id:otherSectionId,branchId:foreignBranch,classId:otherClassId,name:'B',code:'B',isActive:true});await Student.collection.insertOne({_id:otherStudentId,userId:outsider.id,branchId:foreignBranch,classId:otherClassId,sectionId:otherSectionId,admissionNumber:'SYN-2',isActive:true});await StudentEnrollment.collection.insertOne({studentId:otherStudentId,branchId:foreignBranch,academicPeriodId:otherPeriodId,classId:otherClassId,sectionId:otherSectionId,status:'active',effectiveFrom:new Date(now.getTime()-86400000),effectiveTo:null,reason:'Synthetic fixture',createdBy:outsider.id,updatedBy:outsider.id});
  await Syllabus.collection.insertOne({_id:syllabusId,branchId:branch,classId,subjectId,academicYear:'2026',title:'Mathematics',version:1,revision:1,status:'published',units:[{_id:unit,title:'Numbers',order:1,topics:[{_id:topic,title:'Integers',order:1,outcomes:[]}]}],createdBy:teacher.id,updatedBy:teacher.id,publishedBy:teacher.id,publishedAt:now});
  await LessonPlan.collection.insertOne({_id:planId,branchId:branch,teacherId:teacher.id,assignmentId,classId,sectionId,subjectId,academicYear:'2026',syllabusId,unitId:unit,topicIds:[topic],teachingDate:schoolToday(),objectives:'Synthetic objective',teachingActivities:'Synthetic practice',state:'approved',revision:1,approvedRevision:1,submissions:[{revision:1,content:{topicIds:[topic]},submittedAt:now,submittedBy:teacher.id}],createOperationId:'study_plan_create_01',createFingerprint:'synthetic',createdBy:teacher.id,updatedBy:teacher.id});
  const auth={grants:[{userId:String(teacher.id),branchId:String(branch),actions:['read','prepare','publish','withdraw']}],licenses:[]};process.env.ACADEMIC_RESOURCE_PUBLISHING=JSON.stringify(auth);process.env.PRINCIPAL_APPROVAL_AUTHORITY=JSON.stringify({[String(principal.id)]:{branchId:String(branch),types:['study_material']}});
});
after(async()=>{if(server)await new Promise<void>(resolve=>server.close(()=>resolve()));await mongoose.disconnect();await repl?.stop();if(oldSecret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=oldSecret;if(oldResource===undefined)delete process.env.ACADEMIC_RESOURCE_PUBLISHING;else process.env.ACADEMIC_RESOURCE_PUBLISHING=oldResource;if(oldApproval===undefined)delete process.env.PRINCIPAL_APPROVAL_AUTHORITY;else process.env.PRINCIPAL_APPROVAL_AUTHORITY=oldApproval;});

test('teacher drafts require approved lesson scope and Principal review publishes only an immutable assigned version',async()=>{
  const created=await request(`/teacher/study-materials/lessons/${planId}`,teacher,'POST',{kind:'notes',title:'Integer notes',sourceRef:'Lesson timestamp 04:10',content:{sections:[{heading:'Integers',body:'A signed whole number.'}]},operationId:'study_create_operation_01'});assert.equal(created.status,200,JSON.stringify(created.json));const id=created.json.data.id;
  assert.equal((await request(`/teacher/study-materials/lessons/${planId}`,teacher,'POST',{kind:'notes',title:'Integer notes',sourceRef:'Lesson timestamp 04:10',content:{sections:[{heading:'Integers',body:'A signed whole number.'}]},operationId:'study_create_operation_01'})).json.data.id,id);assert.equal(await LessonStudyMaterial.countDocuments(),1);assert.equal((await request(`/teacher/study-materials/lessons/${planId}`,learner,'POST',{kind:'notes',title:'x',sourceRef:'',content:{sections:[{heading:'x',body:'x'}]},operationId:'study_create_operation_02'})).status,403);
  assert.equal((await request('/student/study-tools/materials',learner)).json.data.items.length,0);
  assert.equal((await request(`/teacher/study-materials/${id}`,outsider)).status,403);
  const submitted=await request(`/teacher/study-materials/${id}/submit`,teacher,'POST',{expectedRevision:1,operationId:'study_submit_operation_01'});assert.equal(submitted.status,200,JSON.stringify(submitted.json));const approvalId=(await request('/principal/study-material-reviews',principal)).json.data.items[0].approvalId;assert.equal((await request(`/approval-requests/${approvalId}`,principal,'PATCH',{action:'approved',reason:''})).status,400);
  process.env.PRINCIPAL_APPROVAL_AUTHORITY='{}';assert.equal((await request(`/principal/study-material-reviews/${approvalId}`,principal,'PATCH',{action:'approved',reason:'',expectedRevision:1})).status,403);process.env.PRINCIPAL_APPROVAL_AUTHORITY=JSON.stringify({[String(principal.id)]:{branchId:String(branch),types:['study_material']}});
  const approved=await request(`/principal/study-material-reviews/${approvalId}`,principal,'PATCH',{action:'approved',reason:'',expectedRevision:1});assert.equal(approved.status,200,JSON.stringify(approved.json));assert.equal((await request('/student/study-tools/materials',learner)).json.data.items.length,1);assert.equal((await request('/student/study-tools/materials',outsider)).json.data.items.length,0);
  const page=await request('/student/study-tools/materials',learner);const material=page.json.data.items[0];assert.equal(material.title,'Integer notes');assert.equal(material.content.sections[0].body,'A signed whole number.');
  assert.equal((await request(`/student/study-tools/materials/${id}/1/bookmark`,learner,'POST',{})).status,200);assert.equal(await StudentLearningBookmark.countDocuments({userId:learner.id}),1);
  const privateNote=await request('/student/study-tools/notes',learner,'POST',{title:'My lesson notes',body:'Private',sourceMaterialId:id,sourceMaterialRevision:1});assert.equal(privateNote.status,200,JSON.stringify(privateNote.json));assert.equal((await request(`/student/study-tools/notes/${privateNote.json.data.id}`,learner,'PATCH',{title:'Updated private notes',body:'Still private',expectedRevision:1})).status,200);
  const linkedTask=await request('/student/study-tools/planner',learner,'POST',{title:'Review published notes',details:'',plannedDate:'2026-12-20',sourceMaterialId:id,sourceMaterialRevision:1});assert.equal(linkedTask.status,200,JSON.stringify(linkedTask.json));assert.equal((await request(`/student/study-tools/planner/${linkedTask.json.data.id}`,learner,'PATCH',{title:'Review published notes again',details:'',plannedDate:'2026-12-21',expectedRevision:1})).status,200);
  const saved=await request(`/teacher/study-materials/${id}`,teacher);assert.equal(saved.status,200,JSON.stringify(saved.json));const direct=await LessonStudyMaterial.findById(id);assert.ok(direct);direct!.set('content',{sections:[{heading:'Changed',body:'forbidden'}],cards:[]});await assert.rejects(direct!.save(),/Published study material is immutable/);assert.equal((await LessonStudyMaterial.findById(id))?.content.sections[0].body,'A signed whole number.');assert.equal((await request(`/teacher/study-materials/${id}`,teacher,'PATCH',{title:'Changed after publication',sourceRef:'',content:{sections:[{heading:'x',body:'y'}]},expectedRevision:2,operationId:'study_edit_operation_01'})).status,409);
  assert.equal(await AcademicWorkAudience.countDocuments({workType:'study_material',workId:id,state:'assigned'}),1);
});

test('personal notes and revision tasks remain private to the current enrolled student',async()=>{
  const made=await request('/student/study-tools/notes',learner,'POST',{title:'Private notes',body:'My own revision notes'});assert.equal(made.status,200,JSON.stringify(made.json));assert.equal((await request('/student/study-tools/notes',outsider)).json.data.items.length,0);assert.equal((await request(`/student/study-tools/notes/${made.json.data.id}`,outsider,'PATCH',{title:'read',body:'no',expectedRevision:1})).status,404);
  const task=await request('/student/study-tools/planner',learner,'POST',{title:'Review integers',details:'Complete practice',plannedDate:'2026-12-20'});assert.equal(task.status,200,JSON.stringify(task.json));assert.equal((await request('/student/study-tools/planner',outsider)).json.data.items.length,0);
  assert.equal((await request(`/student/study-tools/planner/${task.json.data.id}/complete`,learner,'POST',{expectedRevision:1})).status,200);assert.equal((await request('/student/study-tools/planner?status=completed',learner)).json.data.items[0].status,'completed');
});

test('teacher withdrawal closes its pending review atomically and operation replay does not advance revision',async()=>{
  const created=await request(`/teacher/study-materials/lessons/${planId}`,teacher,'POST',{kind:'notes',title:'Withdrawable notes',sourceRef:'Lesson 02:00',content:{sections:[{heading:'Practice',body:'Synthetic note.'}]},operationId:'study_withdraw_create_01'});assert.equal(created.status,200,JSON.stringify(created.json));const id=created.json.data.id;
  const submitted=await request(`/teacher/study-materials/${id}/submit`,teacher,'POST',{expectedRevision:1,operationId:'study_withdraw_submit_01'});assert.equal(submitted.status,200,JSON.stringify(submitted.json));
  const requestId=(await request('/principal/study-material-reviews',principal)).json.data.items[0].approvalId;const withdrawn=await request(`/teacher/study-materials/${id}/withdraw`,teacher,'POST',{expectedRevision:1,operationId:'study_withdraw_operation_01'});assert.equal(withdrawn.status,200,JSON.stringify(withdrawn.json));assert.equal(withdrawn.json.data.revision,2);assert.equal(withdrawn.json.data.status,'withdrawn');
  const persisted=await LessonStudyMaterial.findById(id);assert.equal(persisted?.operations.at(-1)?.actorId.toString(),teacher.id.toString());assert.equal((await ApprovalRequest.findById(requestId))?.status,'withdrawn');
  const replay=await request(`/teacher/study-materials/${id}/withdraw`,teacher,'POST',{expectedRevision:1,operationId:'study_withdraw_operation_01'});assert.equal(replay.status,200,JSON.stringify(replay.json));assert.equal(replay.json.data.revision,2);assert.equal(await LessonStudyMaterial.countDocuments({_id:id}),1);
});
