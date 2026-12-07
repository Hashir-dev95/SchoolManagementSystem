import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import { state, parentState, put, oid, apiHttp } from './helpers/finance.fixture';
import User from '../src/models/user';
import { ParentStudentLink } from '../src/models/parentStudentLink';
import { Notification } from '../src/models/notification';
import SafetyAlert from '../src/models/safetyAlert';
import { StudentCustodyRecordEvent, ensureStudentCustodyRecordIndexes } from '../src/models/studentCustodyRecord';
import { StudentCustodyVerification, ensureStudentCustodyVerificationIndexes } from '../src/models/studentCustodyVerification';
import { CollectorVerificationRecordEvent, ensureCollectorVerificationRecordIndexes } from '../src/models/collectorVerificationRecord';
import { CollectorIdentityVerification, ensureCollectorIdentityVerificationIndexes } from '../src/models/collectorIdentityVerification';
import { authorizeCustodySafetyAlert, publishCustodyRecordEvent, publishCustodySafetyAlert } from '../src/services/custody-safety-notification.service';
import { ensureCustodySafetyNotificationIndexes } from '../src/services/custody-safety-notification.service';
import { generateAccessToken } from '../src/services/jwt.service';
import { registerSession } from '../src/services/session.service';
import { processSafetyAlertAction } from '../src/services/safety-alert.service';
import { RequestContractError } from '../src/utils/request-validation';

const principalId = () => String(parentState.verifier._id);
let principal: any;
let record: any;
const makeRecord = async (recordState = 'submitted') => {
  const value = {
    _id: oid(), branchId: state.branch._id, studentId: state.student._id,
    enrollmentId: state.enrollment._id, academicPeriodId: state.period._id,
    classId: state.cls._id, sectionId: state.section._id, createdBy: parentState.parent._id,
    state: recordState, revision: recordState === 'review_completed' ? 2 : 1,
    summary: 'synthetic private record summary', createdAt: new Date(), updatedAt: new Date(),
  };
  await mongoose.connection.db!.collection('studentcustodyrecords').insertOne(value);
  record = value;
  return value;
};
const makeCollectorRecord = async () => {
  const value = {
    _id: oid(), branchId: state.branch._id, studentId: state.student._id,
    enrollmentId: state.enrollment._id, academicPeriodId: state.period._id,
    classId: state.cls._id, sectionId: state.section._id,
    pickupPersonId: oid(), pickupAuthorizationId: oid(), pickupSubmissionId: oid(),
    submissionCycle: 1, personRevision: 0, identityFingerprint: 'a'.repeat(64),
    requesterId: parentState.parent._id, parentStudentLinkId: parentState.link._id,
    policyId: oid(), policyRevision: 1, createdBy: parentState.parent._id,
    state: 'review_completed', revision: 2, summary: 'synthetic private collector record',
    createdAt: new Date(), updatedAt: new Date(),
  };
  await mongoose.connection.db!.collection('collectorverificationrecords').insertOne(value);
  return value;
};
const withTransaction = async (work: (session: mongoose.ClientSession) => Promise<unknown>) => {
  const session = await mongoose.startSession();
  try { return await session.withTransaction(() => work(session), {readPreference:'primary',readConcern:{level:'snapshot'},writeConcern:{w:'majority'}}); }
  finally { await session.endSession(); }
};

 before(async () => { await Promise.all([ensureCustodySafetyNotificationIndexes(),ensureStudentCustodyRecordIndexes(),ensureStudentCustodyVerificationIndexes(),ensureCollectorVerificationRecordIndexes(),ensureCollectorIdentityVerificationIndexes()]); });
after(async () => { delete process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON; });
beforeEach(async () => {
  await Notification.deleteMany({});
  await SafetyAlert.deleteMany({});
  await mongoose.connection.db!.collection('studentcustodyrecords').deleteMany({});
  principal = await put(User, { fullName:'Authorized reviewer', email:`review-${oid()}@test.invalid`, password:'synthetic-only', role:'principal', branchId:state.branch._id, isActive:true });
  record = await makeRecord();
  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON = JSON.stringify([{principalUserId:String(principal._id),branchId:String(state.branch._id),studentCustody:['read_verification'],collectorVerification:[]}]);
});

test('Parent administrative transition notification is generic, transactional and concealed after link revocation', async () => {
  await withTransaction(async session => {
    await mongoose.connection.db!.collection(StudentCustodyRecordEvent.collection.name).insertOne({recordId:record._id,branchId:record.branchId,studentId:record.studentId,enrollmentId:record.enrollmentId,revision:2,action:'changes_requested',actorId:principal._id,at:new Date()},{session});
    await publishCustodyRecordEvent({kind:'student',record,event:'changes_requested',revision:2,actorId:principalId(),session});
  });
  const notice = await Notification.findOne({recipientUserId:parentState.parent._id,sourceId:record._id}).lean();
  assert.ok(notice);
  assert.equal(notice!.eventType,'admin_changes_requested');
  assert.equal(notice!.title,'A school record was updated');
  assert.equal(notice!.body,'Open the school app to view information available to your account.');
  assert.equal(notice!.deepLinkType,'student_custody_record');
  assert.equal(String(notice!.deepLinkTargetId),String(record._id));
  assert.equal(JSON.stringify(notice).includes('synthetic private record summary'),false);
  const response = await apiHttp(`/notifications/${notice!._id}`,parentState.token);
  assert.equal(response.status,200);
  assert.equal(response.json.data.deepLink.scopeId,String(state.student._id));
  const visibleInbox=await apiHttp('/notifications/me',parentState.token);
  assert.ok(visibleInbox.json.data.items.some((item:{notificationId:string})=>item.notificationId===String(notice!._id)),JSON.stringify(visibleInbox));
  await ParentStudentLink.collection.updateOne({_id:parentState.link._id},{$set:{status:'revoked',isActive:false}});
  const denied = await apiHttp(`/notifications/${notice!._id}`,parentState.token);
  assert.equal(denied.status,404);
  const concealedInbox=await apiHttp('/notifications/me',parentState.token);
  assert.equal(concealedInbox.json.data.items.some((item:{notificationId:string})=>item.notificationId===String(notice!._id)),false);
  assert.equal(concealedInbox.json.data.total,visibleInbox.json.data.total-1);
  assert.equal(concealedInbox.json.data.unread,visibleInbox.json.data.unread-1);
});

test('formal Student custody events notify only explicitly authorized Principals and create deduplicated administrative alerts for revocation', async () => {
  const isolated = await makeRecord('review_completed');
  const work = async (session: mongoose.ClientSession) => {
    await mongoose.connection.db!.collection(StudentCustodyVerification.collection.name).updateOne({recordId:isolated._id,revision:3},{$setOnInsert:{recordId:isolated._id,branchId:isolated.branchId,studentId:isolated.studentId,enrollmentId:isolated.enrollmentId,revision:3,action:'revoked',reviewerId:principal._id,at:new Date()}},{upsert:true,session});
    await publishCustodyRecordEvent({kind:'student',record:isolated,event:'verification_revoked',revision:3,actorId:principalId(),session});
    await publishCustodySafetyAlert({kind:'student',record:isolated,event:'revoked',revision:3,session});
  };
  await withTransaction(work);
  await withTransaction(work);
  const notices = await Notification.find({sourceId:isolated._id}).lean();
  assert.equal(notices.length,1);
  assert.equal(notices[0]!.recipientRole,'principal');
  assert.equal(notices[0]!.eventType,'formal_revoked');
  assert.equal(notices[0]!.body,'Open the school app to view information available to your account.');
  assert.equal(JSON.stringify(notices[0]).includes('outcome'),false);
  assert.equal(await SafetyAlert.countDocuments({type:'custody_exception',sourceRecordId:isolated._id,sourceRevision:3}),1);
  const token=generateAccessToken(String(principal._id),'principal');
  await registerSession(String(principal._id),token,'principal');
  const inboxRead=await apiHttp(`/notifications/${notices[0]!._id}`,token);
  assert.equal(inboxRead.status,200);
  assert.equal(inboxRead.json.data.deepLink.scopeId,String(state.student._id));
  const alert=await SafetyAlert.findOne({type:'custody_exception',sourceRecordId:isolated._id});
  assert.ok(alert);
  const alertsBefore=await apiHttp('/principal/safety-alerts',token);
  assert.equal(alertsBefore.status,200);
  assert.ok(alertsBefore.json.data.some((item:{id:string})=>item.id===String(alert!._id)));
  const detailBefore=await apiHttp(`/principal/safety-alerts/${alert!._id}`,token);
  assert.equal(detailBefore.status,200);
  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON=JSON.stringify([{principalUserId:String(principal._id),branchId:String(state.branch._id),studentCustody:[],collectorVerification:[]}]);
  const revokedRead=await apiHttp(`/notifications/${notices[0]!._id}`,token);
  assert.equal(revokedRead.status,404);
  const alertsAfter=await apiHttp('/principal/safety-alerts',token);
  assert.equal(alertsAfter.json.data.some((item:{id:string})=>item.id===String(alert!._id)),false);
  assert.equal((await apiHttp(`/principal/safety-alerts/${alert!._id}`,token)).status,404);
  await assert.rejects(
    processSafetyAlertAction({alertId:String(alert!._id),actorId:String(principal._id),branchId:String(state.branch._id),action:'resolve'}),
    (error:unknown)=>error instanceof RequestContractError&&error.status===404,
  );
  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON=JSON.stringify([{principalUserId:String(principal._id),branchId:String(state.branch._id),studentCustody:['read_verification'],collectorVerification:[]}]);
  const session = await mongoose.startSession();
  try {
    const alerts = await SafetyAlert.find({type:'custody_exception',sourceRecordId:isolated._id}).session(session).lean();
    assert.equal(await session.withTransaction(()=>authorizeCustodySafetyAlert(alerts[0]!,String(principal._id),session)),true);
    await User.updateOne({_id:principal._id},{$set:{isActive:false}});
    assert.equal(await session.withTransaction(()=>authorizeCustodySafetyAlert(alerts[0]!,String(principal._id),session)),false);
  } finally { await session.endSession(); }
});

test('rolled back custody mutation publishes no notification or safety alert', async () => {
  await assert.rejects(withTransaction(async session => {
    await mongoose.connection.db!.collection(StudentCustodyVerification.collection.name).insertOne({recordId:record._id,branchId:record.branchId,studentId:record.studentId,enrollmentId:record.enrollmentId,revision:3,action:'invalidated',reviewerId:principal._id,at:new Date()},{session});
    await publishCustodyRecordEvent({kind:'student',record,event:'verification_invalidated',revision:3,actorId:principalId(),session});
    await publishCustodySafetyAlert({kind:'student',record,event:'invalidated',revision:2,session});
    throw new Error('force rollback');
  }),/force rollback/);
  assert.equal(await Notification.countDocuments({sourceId:record._id}),0);
  assert.equal(await SafetyAlert.countDocuments({sourceRecordId:record._id}),0);
});

test('all approved Student administrative transitions notify only the current requester', async () => {
  for (const event of ['changes_requested','review_completed','revoked','invalidated'] as const) {
    const current = await makeRecord(event === 'review_completed' ? 'review_completed' : 'submitted');
    await withTransaction(async session => {
      await mongoose.connection.db!.collection(StudentCustodyRecordEvent.collection.name).insertOne({
        recordId:current._id,branchId:current.branchId,studentId:current.studentId,
        enrollmentId:current.enrollmentId,revision:current.revision,action:event,
        actorId:principal._id,at:new Date(),
      },{session});
      await publishCustodyRecordEvent({kind:'student',record:current,event,revision:current.revision,actorId:String(principal._id),session});
    });
    const notices=await Notification.find({sourceId:current._id}).lean();
    assert.equal(notices.length,1,event);
    assert.equal(notices[0]!.recipientRole,'parent',event);
    assert.equal(notices[0]!.eventType,'admin_'+event,event);
    assert.equal(notices[0]!.title,'A school record was updated',event);
    assert.equal(notices[0]!.body,'Open the school app to view information available to your account.',event);
    assert.equal(String(notices[0]!.recipientUserId),String(parentState.parent._id),event);
  }
});

test('all approved formal Student decisions reach only authorized Principals; alerts are limited to revoke and invalidate', async () => {
  const authorizingPrincipal=String(principal._id);
  const initiatingPrincipal=String(parentState.verifier._id);
  for (const [index,event] of (['decision','revoked','invalidated'] as const).entries()) {
    const current=await makeRecord('review_completed');
    const revision=index+1;
    await withTransaction(async session=>{
      await mongoose.connection.db!.collection(StudentCustodyVerification.collection.name).insertOne({
        recordId:current._id,branchId:current.branchId,studentId:current.studentId,
        enrollmentId:current.enrollmentId,recordRevision:current.revision,revision,
        action:event,...(event==='decision'?{outcome:'verified'}:{}),
        reviewerId:initiatingPrincipal,reason:'synthetic private verification reason',
        evidence:[],operationId:'matrix-student-'+revision+'-'+oid(),fingerprint:'c'.repeat(64),at:new Date(),
      },{session});
      await publishCustodyRecordEvent({kind:'student',record:current,event:'verification_'+event,revision,actorId:initiatingPrincipal,session});
      if(event==='revoked'||event==='invalidated') await publishCustodySafetyAlert({kind:'student',record:current,event,revision,session});
    });
    const notices=await Notification.find({sourceId:current._id}).lean();
    assert.equal(notices.length,1,event);
    assert.equal(notices[0]!.recipientRole,'principal',event);
    assert.equal(String(notices[0]!.recipientUserId),authorizingPrincipal,event);
    assert.equal(notices[0]!.eventType,'formal_'+event,event);
    assert.equal(notices[0]!.body,'Open the school app to view information available to your account.',event);
    assert.equal(await Notification.countDocuments({sourceId:current._id,recipientRole:'parent'}),0,event);
    assert.equal(await SafetyAlert.countDocuments({sourceRecordId:current._id,type:'custody_exception'}),event==='decision'?0:1,event);
  }
});

test('all approved collector administrative and formal events preserve requester and reviewer separation', async () => {
  process.env.CUSTODY_RECORD_REVIEW_AUTHORITY_JSON=JSON.stringify([{
    principalUserId:String(principal._id),branchId:String(state.branch._id),
    studentCustody:['read_verification'],collectorVerification:['read_identity_verification'],
  }]);
  for (const event of ['changes_requested','review_completed','revoked','invalidated'] as const) {
    const current=await makeCollectorRecord();
    await withTransaction(async session=>{
      await mongoose.connection.db!.collection(CollectorVerificationRecordEvent.collection.name).insertOne({
        recordId:current._id,branchId:current.branchId,studentId:current.studentId,
        enrollmentId:current.enrollmentId,revision:current.revision,action:event,
        actorId:parentState.verifier._id,at:new Date(),
      },{session});
      await publishCustodyRecordEvent({kind:'collector',record:current,event,revision:current.revision,actorId:String(parentState.verifier._id),session});
    });
    const notices=await Notification.find({sourceId:current._id}).lean();
    assert.equal(notices.length,1,event);
    assert.equal(notices[0]!.recipientRole,'parent',event);
    assert.equal(notices[0]!.eventType,'admin_'+event,event);
    assert.equal(String(notices[0]!.recipientUserId),String(parentState.parent._id),event);
  }
  for (const [index,event] of (['decision','revoked','invalidated'] as const).entries()) {
    const current=await makeCollectorRecord();
    const revision=index+1;
    await withTransaction(async session=>{
      await mongoose.connection.db!.collection(CollectorIdentityVerification.collection.name).insertOne({
        recordId:current._id,branchId:current.branchId,studentId:current.studentId,
        enrollmentId:current.enrollmentId,pickupPersonId:current.pickupPersonId,
        pickupAuthorizationId:current.pickupAuthorizationId,pickupSubmissionId:current.pickupSubmissionId,
        submissionCycle:current.submissionCycle,personRevision:current.personRevision,
        identityFingerprint:current.identityFingerprint,requesterId:current.requesterId,
        parentStudentLinkId:current.parentStudentLinkId,recordRevision:current.revision,
        revision,action:event,...(event==='decision'?{outcome:'verified'}:{}),
        reviewerId:parentState.verifier._id,reason:'synthetic private identity reason',
        evidence:[],operationId:'matrix-collector-'+revision+'-'+oid(),fingerprint:'d'.repeat(64),at:new Date(),
      },{session});
      await publishCustodyRecordEvent({kind:'collector',record:current,event:'verification_'+event,revision,actorId:String(parentState.verifier._id),session});
      if(event==='revoked'||event==='invalidated') await publishCustodySafetyAlert({kind:'collector',record:current,event,revision,session});
    });
    const notices=await Notification.find({sourceId:current._id}).lean();
    assert.equal(notices.length,1,event);
    assert.equal(notices[0]!.recipientRole,'principal',event);
    assert.equal(String(notices[0]!.recipientUserId),String(principal._id),event);
    assert.equal(notices[0]!.eventType,'formal_'+event,event);
    assert.equal(await Notification.countDocuments({sourceId:current._id,recipientRole:'parent'}),0,event);
    assert.equal(await SafetyAlert.countDocuments({sourceRecordId:current._id,type:'custody_exception'}),event==='decision'?0:1,event);
  }
});
