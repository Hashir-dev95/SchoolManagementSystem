import {apiClient, ApiError} from '../src/services/api/apiClient';
import {custodyRecordService as service,custodyErrorMessage} from '../src/services/custody/custodyRecordService';
import type {StagedEvidenceFile} from '../src/services/custody/evidenceFileService';
jest.mock('../src/services/api/apiClient',()=>({...jest.requireActual('../src/services/api/apiClient'),apiClient:{request:jest.fn(),requestFile:jest.fn()}}));
const request=jest.mocked(apiClient.request);
const requestFile=jest.mocked(apiClient.requestFile);
beforeEach(()=>{request.mockReset().mockResolvedValue({success:true,data:{id:'r1',state:'draft',revision:1}} as never);requestFile.mockReset().mockResolvedValue({success:true,data:{evidenceId:'e1',domain:'custody',purpose:'verification',status:'quarantined',contentType:'image/png',byteLength:100,revision:1,createdAt:'now',updatedAt:'now'}} as never);});

test('Parent record paths bind verified child, enrollment, proposal and cursor inputs',async()=>{
 await service.parentStudent.list('jwt','student/a','enroll/1','next==');
 expect(request).toHaveBeenLastCalledWith('/parent/me/children/student%2Fa/custody-records?enrollmentId=enroll%2F1&limit=50&cursor=next%3D%3D',{token:'jwt',method:'GET'});
 await service.parentCollector.list('jwt','proposal/a');
 expect(request).toHaveBeenLastCalledWith('/parent/me/pickup-authorizations/proposal%2Fa/collector-verification-records?limit=50',{token:'jwt',method:'GET'});
});
test('draft and lifecycle contracts carry operation identity and expected revision',async()=>{
 await service.parentStudent.create('jwt','s','e','summary','op_create_12345');
 expect(request).toHaveBeenLastCalledWith('/parent/me/children/s/custody-records',{token:'jwt',method:'POST',body:{enrollmentId:'e',summary:'summary',operationId:'op_create_12345'}});
 await service.parentStudent.action('jwt','s','r', 'submit',4,'op_submit_12345');
 expect(request).toHaveBeenLastCalledWith('/parent/me/children/s/custody-records/r/actions/submit',{token:'jwt',method:'POST',body:{expectedRevision:4,operationId:'op_submit_12345',reason:'Parent submitted for administrative review'}});
 await service.parentCollector.edit('jwt','p','r',5,'updated','op_edit_12345');
 expect(request).toHaveBeenLastCalledWith('/parent/me/pickup-authorizations/p/collector-verification-records/r',{token:'jwt',method:'PATCH',body:{expectedRevision:5,operationId:'op_edit_12345',summary:'updated',reason:'Parent draft update'}});
});
test('Principal scope and decisions use typed administrative routes only',async()=>{
 await service.principal.list('jwt','student','s','e');
 expect(request).toHaveBeenLastCalledWith('/principal/custody-records?studentId=s&enrollmentId=e&limit=50',{token:'jwt',method:'GET'});
 await service.principal.action('jwt','collector','r','complete_review',3,'reviewed','op_review_12345');
 expect(request).toHaveBeenLastCalledWith('/principal/collector-verification-records/r/actions/complete_review',{token:'jwt',method:'POST',body:{expectedRevision:3,operationId:'op_review_12345',reason:'reviewed'}});
 expect(request).not.toHaveBeenCalledWith(expect.stringContaining('/approvals/'),expect.anything());
});
test('Principal formal verification uses its separate typed route and record revision fence',async()=>{
 await service.principal.verification('jwt','student','record-1');
 expect(request).toHaveBeenLastCalledWith('/principal/custody-records/record-1/verification',{token:'jwt',method:'GET'});
 await service.principal.decideVerification('jwt','student','record-1',7,'decision','Synthetic reason','verified','verify-op-12345');
 expect(request).toHaveBeenLastCalledWith('/principal/custody-records/record-1/verification',{token:'jwt',method:'POST',body:{expectedRecordRevision:7,operationId:'verify-op-12345',action:'decision',outcome:'verified',reason:'Synthetic reason'}});
 expect(request).not.toHaveBeenCalledWith(expect.stringContaining('/actions/verify'),expect.anything());
});
test('Principal collector identity verification uses its own typed route and lifecycle payload',async()=>{
 await service.principal.verification('jwt','collector','collector-1');
 expect(request).toHaveBeenLastCalledWith('/principal/collector-verification-records/collector-1/verification',{token:'jwt',method:'GET'});
 await service.principal.decideVerification('jwt','collector','collector-1',9,'decision','Synthetic identity review','verified','collector-verify-12345');
 expect(request).toHaveBeenLastCalledWith('/principal/collector-verification-records/collector-1/verification',{token:'jwt',method:'POST',body:{expectedRecordRevision:9,operationId:'collector-verify-12345',action:'decision',outcome:'verified',reason:'Synthetic identity review'}});
 expect(request).not.toHaveBeenCalledWith(expect.stringContaining('/actions/verify_identity'),expect.anything());
});
test('evidence uses raw supported bytes and Idempotency-Key, and 503 stays unavailable',async()=>{
 await service.uploadEvidence('jwt','student','s','r','application/pdf',new ArrayBuffer(4),'evidence-op-12345');
 expect(request).toHaveBeenLastCalledWith('/parent/me/children/s/custody-records/r/evidence',{method:'POST',token:'jwt',body:expect.any(ArrayBuffer),rawBody:true,headers:{'Content-Type':'application/pdf','Idempotency-Key':'evidence-op-12345'}});
 await expect(service.uploadEvidence('jwt','student','s','r','image/png',new ArrayBuffer(10_000_001),'too-large-12345')).rejects.toMatchObject({status:400});
 request.mockRejectedValueOnce(new ApiError(503,'unavailable'));
 await expect(service.uploadEvidence('jwt','student','s','r','image/png',new ArrayBuffer(4),'evidence-op-67890')).rejects.toMatchObject({status:503});
 expect(custodyErrorMessage(new ApiError(503,'private detail'))).toMatch(/unavailable/i);
});
test('native evidence upload streams a staged file and association is a separate revisioned operation',async()=>{
 const staged:StagedEvidenceFile={path:'/private/cache/synthetic.tmp',byteLength:100,sha256:'a'.repeat(64)};
 const uploaded=await service.uploadEvidenceFile('jwt','collector','proposal','record','image/png',staged,'upload-op-12345',{onProgress:jest.fn()});
 expect(uploaded).toMatchObject({evidenceId:'e1',status:'quarantined'});
 expect(requestFile).toHaveBeenLastCalledWith('/parent/me/pickup-authorizations/proposal/collector-verification-records/record/evidence',{token:'jwt',path:staged.path,contentType:'image/png',idempotencyKey:'upload-op-12345',onProgress:expect.any(Function)});
 await service.associateEvidence('jwt','collector','proposal','record','e1',7,'association-op-12345');
 expect(request).toHaveBeenLastCalledWith('/parent/me/pickup-authorizations/proposal/collector-verification-records/record/evidence-associations',{token:'jwt',method:'POST',body:{evidenceId:'e1',expectedRevision:7,operationId:'association-op-12345'}});
 expect(requestFile).toHaveBeenCalledTimes(1);
});
