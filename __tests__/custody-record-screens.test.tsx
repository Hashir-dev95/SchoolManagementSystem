import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {Alert,TextInput} from 'react-native';
import ParentScreen from '../src/screens/parent/ParentCustodyRecordsScreen';
import ParentCollectorScreen from '../src/screens/parent/ParentCollectorRecordsScreen';
import PrincipalScreen from '../src/screens/principal/PrincipalCustodyRecordsScreen';
import {Button,WorkspaceTabs} from '../src/components/hiraDashboard';
import type {VerifiedChild} from '../src/services/parent/parentService';
import type {CustodyRecord,CollectorRecord,RecordDetail} from '../src/services/custody/custodyRecordService';

let mockAuth:{user:{id:string;role:string;branchId:string}|null;accessToken:string|null;logout:jest.Mock};
let mockOperationSequence=0;
const mockNav=jest.fn();
jest.mock('../src/context/AuthContext',()=>({useAuth:()=>mockAuth}));
jest.mock('@react-navigation/native',()=>{const ReactModule=jest.requireActual('react');const FocusContext=ReactModule.createContext(true);return {FocusContext,useFocusEffect:(effect:()=>void|(()=>void))=>{const focus=ReactModule.useContext(FocusContext);ReactModule.useEffect(()=>focus?effect():undefined,[effect,focus]);},useNavigation:()=>({navigate:mockNav})};});
jest.mock('../src/services/parent/parentService',()=>({parentService:{children:jest.fn()}}));
jest.mock('../src/services/parent/pickupAuthorizationService',()=>({pickupAuthorizationService:{list:jest.fn()},pickupOperationId:()=> {mockOperationSequence+=1;return mockOperationSequence===1?'op-generated-12345':`op-generated-${mockOperationSequence}`;}}));
jest.mock('../src/services/custody/custodyRecordService',()=>({custodyRecordService:{operationId:()=> {mockOperationSequence+=1;return mockOperationSequence===1?'op-generated-12345':`op-generated-${mockOperationSequence}`;},parentStudent:{list:jest.fn(),detail:jest.fn(),create:jest.fn(),edit:jest.fn(),action:jest.fn()},parentCollector:{list:jest.fn(),detail:jest.fn(),create:jest.fn(),edit:jest.fn(),action:jest.fn()},principal:{list:jest.fn(),detail:jest.fn(),action:jest.fn(),verification:jest.fn(),decideVerification:jest.fn()},uploadEvidenceFile:jest.fn(),associateEvidence:jest.fn()},custodyErrorMessage:()=>'Request failed',custodyStateLabel:(state:string)=>state==='review_completed'?'Administrative review completed':state.replaceAll('_',' ')}));
jest.mock('../src/services/custody/evidenceFileService',()=>({selectEvidenceDocument:jest.fn(),stageEvidenceBounded:jest.fn(),cleanupStagedEvidence:jest.fn().mockResolvedValue(undefined),EvidenceFileError:class extends Error{}}));
jest.mock('../src/services/custody/reviewerDocumentService',()=>({reviewerDocumentService:{download:jest.fn(),page:jest.fn()}}));
import {parentService} from '../src/services/parent/parentService';
import {pickupAuthorizationService} from '../src/services/parent/pickupAuthorizationService';
import {custodyRecordService} from '../src/services/custody/custodyRecordService';
import {cleanupStagedEvidence,selectEvidenceDocument,stageEvidenceBounded} from '../src/services/custody/evidenceFileService';
import {ApiError} from '../src/services/api/apiClient';
import {reviewerDocumentService} from '../src/services/custody/reviewerDocumentService';
const {FocusContext}=jest.requireMock('@react-navigation/native');
const child=(id:string):VerifiedChild=>({studentId:id,fullName:`Child ${id}`,admissionNumber:id,email:'private@test.invalid',relationship:'guardian',enrollment:{enrollmentId:`enroll-${id}`,branch:{id:'branch-a',name:'Branch A'},schoolClass:{id:'class',name:'Class 1'},section:{id:'section',name:'A'},academicPeriod:{id:'period',name:'2026'}}} as VerifiedChild);
const row=(id='record-a'):CustodyRecord=>({id,branchId:'branch-a',studentId:'student-a',enrollmentId:'enroll-student-a',academicPeriodId:'period',classId:'class',sectionId:'section',state:'draft',revision:1,summary:'A private custody summary',createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:00:00.000Z',evidence:[]});
const detail:RecordDetail={record:row(),history:[{revision:1,action:'created',state:'draft',reason:'created',at:'2026-01-01T00:00:00.000Z'}]};
let tree:Renderer.ReactTestRenderer;
const mount=async(node:React.ReactElement)=>act(async()=>{tree=Renderer.create(<FocusContext.Provider value>{node}</FocusContext.Provider>);});
const buttons=()=>tree.root.findAllByType(Button),press=async(title:string)=>act(async()=>{const b=buttons().find(x=>x.props.title===title);expect(b).toBeDefined();await b!.props.onPress?.();});
const change=async(label:string,value:string)=>act(async()=>tree.root.findAllByType(TextInput).find(x=>x.props.accessibilityLabel===label)!.props.onChangeText(value));
beforeEach(()=>{jest.clearAllMocks();mockOperationSequence=0;mockAuth={user:{id:'parent-a',role:'parent',branchId:'branch-a'},accessToken:'token-a',logout:jest.fn().mockResolvedValue(undefined)};jest.mocked(parentService.children).mockResolvedValue({items:[child('student-a'),child('student-b')]});jest.mocked(pickupAuthorizationService.list).mockResolvedValue({items:[{authorizationId:'proposal-a',pickupPersonId:'person-a',studentId:'student-a',state:'pending',revision:1,personRevision:1,person:{fullName:'Collector A',relationship:'guardian'},validFromDate:'2026-01-01',validUntilDate:'2026-12-31',eligibility:{operationallyEligible:false,identityVerification:'unverified',custodyState:'unknown',policyState:'unconfigured',policyRevision:null,blockedReasons:[]},capabilities:{canEditDraft:false,canSubmit:false,canWithdraw:false,canResubmit:false},policyBindingCurrent:false,reviewRoutingState:'unconfigured'}],nextOffset:null});jest.mocked(custodyRecordService.parentStudent.list).mockResolvedValue({items:[row()],nextCursor:null});jest.mocked(custodyRecordService.parentStudent.create).mockResolvedValue(row());jest.mocked(custodyRecordService.parentStudent.detail).mockResolvedValue(detail);jest.mocked(custodyRecordService.parentCollector.list).mockResolvedValue({items:[],nextCursor:null});jest.mocked(custodyRecordService.parentCollector.create).mockResolvedValue({...row(),pickupPersonId:'person-a',pickupAuthorizationId:'proposal-a',submissionCycle:1});jest.mocked(custodyRecordService.principal.list).mockResolvedValue({items:[row()],nextCursor:null});jest.mocked(custodyRecordService.principal.detail).mockResolvedValue(detail);jest.mocked(custodyRecordService.principal.verification).mockResolvedValue({recordId:"record-a",recordRevision:1,status:null,actions:[],history:[]});jest.mocked(custodyRecordService.principal.decideVerification).mockResolvedValue({id:"verification-a",recordId:"record-a",branchId:"branch-a",studentId:"student-a",enrollmentId:"enroll-student-a",recordRevision:1,revision:1,action:"decision",outcome:"verified",policyRevision:1,reason:"Synthetic justification",reviewerId:"principal-a",evidence:[],at:"2026-01-01T00:00:00.000Z",validUntil:"2026-01-31T00:00:00.000Z"});jest.mocked(custodyRecordService.uploadEvidenceFile).mockResolvedValue({evidenceId:'evidence-private',domain:'custody',purpose:'verification',status:'quarantined',contentType:'application/pdf',byteLength:120,revision:1,createdAt:'now',updatedAt:'now'});jest.mocked(custodyRecordService.associateEvidence).mockResolvedValue(row());jest.mocked(selectEvidenceDocument).mockResolvedValue({selectionId:'selection-a',uri:'content://provider/private',contentType:'application/pdf',reportedSize:120,displayType:'PDF',dispose:jest.fn().mockResolvedValue(undefined)});jest.mocked(stageEvidenceBounded).mockResolvedValue({path:'/private/cache/evidence.tmp',byteLength:120,sha256:'synthetic-sha256'});});
afterEach(async()=>{if(tree)await act(async()=>tree.unmount());});
test('Parent custody screen loads only verified child and enrollment, then saves an owned draft',async()=>{await mount(<ParentScreen/>);expect(custodyRecordService.parentStudent.list).toHaveBeenCalledWith('token-a','student-a','enroll-student-a',undefined);await change('Record summary','Family custody note');await press('Save draft');expect(custodyRecordService.parentStudent.create).toHaveBeenCalledWith('token-a','student-a','enroll-student-a','Family custody note','op-generated-12345');});
test('Parent child switch replaces prior record list and uses the newly verified enrollment',async()=>{await mount(<ParentScreen/>);await act(async()=>tree.root.findAllByType(WorkspaceTabs).find(x=>x.props.accessibilityLabel==='Verified children')!.props.onSelect('Child student-b · Class 1 A'));expect(custodyRecordService.parentStudent.list).toHaveBeenLastCalledWith('token-a','student-b','enroll-student-b',undefined);});
test('Parent collector records require an existing proposal and use its canonical ID',async()=>{await mount(<ParentCollectorScreen/>);expect(pickupAuthorizationService.list).toHaveBeenCalledWith('token-a','student-a');await press('Open collector records');expect(custodyRecordService.parentCollector.list).toHaveBeenCalledWith('token-a','proposal-a',undefined);});
test('Parent student evidence upload and association use the selected child and separate operation IDs',async()=>{await mount(<ParentScreen/>);const open=buttons().find(x=>x.props.title==='Open record');await act(async()=>open!.props.onPress?.());await press('Select protected evidence');expect(JSON.stringify(tree.toJSON())).toContain('Selected ');expect(JSON.stringify(tree.toJSON())).toContain('PDF');expect(JSON.stringify(tree.toJSON())).not.toContain('content://provider/private');expect(JSON.stringify(tree.toJSON())).toContain('A document does not verify custody or allow release');await press('Upload protected evidence');expect(custodyRecordService.uploadEvidenceFile).toHaveBeenCalledWith('token-a','student','student-a','record-a','application/pdf',{path:'/private/cache/evidence.tmp',byteLength:120,sha256:'synthetic-sha256'},'op-generated-12345',expect.objectContaining({signal:expect.anything(),onProgress:expect.any(Function)}));expect(JSON.stringify(tree.toJSON())).toContain('Document is being checked');expect(JSON.stringify(tree.toJSON())).toContain('not attached');await press('Associate uploaded evidence');expect(custodyRecordService.associateEvidence).toHaveBeenCalledWith('token-a','student','student-a','record-a','evidence-private',1,'op-generated-2');expect(custodyRecordService.uploadEvidenceFile).toHaveBeenCalledTimes(1);expect(JSON.stringify(tree.toJSON())).toContain('attached to this record');});
test('collector evidence remains attached to the existing canonical pickup proposal',async()=>{const collector={...row(),pickupPersonId:'person-a',pickupAuthorizationId:'proposal-a',submissionCycle:1};jest.mocked(custodyRecordService.parentCollector.list).mockResolvedValueOnce({items:[collector],nextCursor:null});jest.mocked(custodyRecordService.parentCollector.detail).mockResolvedValueOnce({record:collector,history:detail.history});await mount(<ParentCollectorScreen/>);await press('Open collector records');await act(async()=>buttons().find(x=>x.props.title==='Open record')!.props.onPress?.());await press('Select protected evidence');await press('Upload protected evidence');expect(custodyRecordService.uploadEvidenceFile).toHaveBeenCalledWith('token-a','collector','proposal-a',collector.id,'application/pdf',{path:'/private/cache/evidence.tmp',byteLength:120,sha256:'synthetic-sha256'},'op-generated-12345',expect.anything());await press('Associate uploaded evidence');expect(custodyRecordService.associateEvidence).toHaveBeenCalledWith('token-a','collector','proposal-a',collector.id,'evidence-private',1,'op-generated-2');expect(custodyRecordService.uploadEvidenceFile).toHaveBeenCalledTimes(1);});
test('association conflict refreshes revision and retries the same evidence without reupload',async()=>{await mount(<ParentScreen/>);await act(async()=>buttons().find(x=>x.props.title==='Open record')!.props.onPress?.());await press('Select protected evidence');await press('Upload protected evidence');jest.mocked(custodyRecordService.parentStudent.detail).mockResolvedValueOnce({...detail,record:{...detail.record,revision:2}});jest.mocked(custodyRecordService.associateEvidence).mockRejectedValueOnce(new (jest.requireActual('../src/services/api/apiClient').ApiError)(409,'conflict'));await press('Associate uploaded evidence');expect(custodyRecordService.parentStudent.detail).toHaveBeenCalledWith('token-a','student-a','record-a');expect(JSON.stringify(tree.toJSON())).toContain('Request failed');await press('Associate uploaded evidence');expect(custodyRecordService.associateEvidence).toHaveBeenNthCalledWith(2,'token-a','student','student-a','record-a','evidence-private',2,'op-generated-3');expect(custodyRecordService.uploadEvidenceFile).toHaveBeenCalledTimes(1);});
test('upload retry reuses its key only while the native content digest is unchanged',async()=>{await mount(<ParentScreen/>);await act(async()=>buttons().find(x=>x.props.title==='Open record')!.props.onPress?.());await press('Select protected evidence');jest.mocked(custodyRecordService.uploadEvidenceFile).mockRejectedValue(new Error('offline'));await press('Upload protected evidence');await press('Upload protected evidence');expect(jest.mocked(custodyRecordService.uploadEvidenceFile).mock.calls[0][6]).toBe(jest.mocked(custodyRecordService.uploadEvidenceFile).mock.calls[1][6]);expect(custodyRecordService.uploadEvidenceFile).toHaveBeenCalledTimes(2);jest.mocked(stageEvidenceBounded).mockResolvedValueOnce({path:'/private/cache/evidence.tmp',byteLength:120,sha256:'digest-a'}).mockResolvedValueOnce({path:'/private/cache/evidence.tmp',byteLength:120,sha256:'digest-b'});await press('Upload protected evidence');await press('Upload protected evidence');expect(custodyRecordService.uploadEvidenceFile).toHaveBeenCalledTimes(4);expect(jest.mocked(custodyRecordService.uploadEvidenceFile).mock.calls[2][6]).not.toBe(jest.mocked(custodyRecordService.uploadEvidenceFile).mock.calls[3][6]);});
test('user-canceled upload aborts native transfer, cleans staged bytes and keeps the same retry identity',async()=>{await mount(<ParentScreen/>);await act(async()=>buttons().find(x=>x.props.title==='Open record')!.props.onPress?.());await press('Select protected evidence');jest.mocked(custodyRecordService.uploadEvidenceFile).mockImplementationOnce((_token,_kind,_scope,_record,_content,_staged,_operation,options)=>new Promise((_resolve,reject)=>options?.signal?.addEventListener('abort',()=>reject(new Error('aborted')),{once:true})));await press('Upload protected evidence');const firstCall=jest.mocked(custodyRecordService.uploadEvidenceFile).mock.calls[0];const operationId=firstCall[6];const options=firstCall[7];expect(options?.signal?.aborted).toBe(false);await press('Cancel upload');expect(options?.signal?.aborted).toBe(true);expect(cleanupStagedEvidence).toHaveBeenCalledWith({path:'/private/cache/evidence.tmp',byteLength:120,sha256:'synthetic-sha256'});expect(JSON.stringify(tree.toJSON())).toContain('Upload canceled');expect(buttons().some(x=>x.props.title==='Upload protected evidence')).toBe(true);jest.mocked(custodyRecordService.uploadEvidenceFile).mockResolvedValueOnce({evidenceId:'retry-evidence',domain:'custody',purpose:'verification',status:'quarantined',contentType:'application/pdf',byteLength:120,revision:1,createdAt:'now',updatedAt:'now'});await press('Upload protected evidence');expect(jest.mocked(custodyRecordService.uploadEvidenceFile).mock.calls[1][6]).toBe(operationId);});test('switching verified child during an open picker discards its stale selection',async()=>{await mount(<ParentScreen/>);await act(async()=>buttons().find(x=>x.props.title==='Open record')!.props.onPress?.());let finishPick!:(file:Awaited<ReturnType<typeof selectEvidenceDocument>>)=>void;jest.mocked(selectEvidenceDocument).mockReturnValueOnce(new Promise(resolve=>{finishPick=resolve;}));await press('Select protected evidence');await act(async()=>tree.root.findAllByType(WorkspaceTabs).find(x=>x.props.accessibilityLabel==='Verified children')!.props.onSelect('Child student-b · Class 1 A'));const staleFile={selectionId:'old-selection',uri:'content://provider/old',contentType:'application/pdf' as const,reportedSize:10,displayType:'PDF' as const,dispose:jest.fn().mockResolvedValue(undefined)};await act(async()=>finishPick(staleFile));expect(staleFile.dispose).toHaveBeenCalled();expect(JSON.stringify(tree.toJSON())).not.toContain('Selected ');expect(custodyRecordService.uploadEvidenceFile).not.toHaveBeenCalled();});
test('changing child during upload aborts transfer, cleans staged bytes and ignores stale success',async()=>{await mount(<ParentScreen/>);await act(async()=>buttons().find(x=>x.props.title==='Open record')!.props.onPress?.());await press('Select protected evidence');let completeUpload!:(data:{evidenceId:string;domain:'custody';purpose:'verification';status:'quarantined';contentType:'application/pdf';byteLength:number;revision:number;createdAt:string;updatedAt:string})=>void;jest.mocked(custodyRecordService.uploadEvidenceFile).mockReturnValueOnce(new Promise(resolve=>{completeUpload=resolve;}));await press('Upload protected evidence');await press('Upload protected evidence');expect(custodyRecordService.uploadEvidenceFile).toHaveBeenCalledTimes(1);expect(stageEvidenceBounded).toHaveBeenCalledTimes(1);const options=jest.mocked(custodyRecordService.uploadEvidenceFile).mock.calls[0][7];expect(options).toBeDefined();expect(options?.signal?.aborted).toBe(false);await act(async()=>tree.root.findAllByType(WorkspaceTabs).find(x=>x.props.accessibilityLabel==='Verified children')!.props.onSelect('Child student-b · Class 1 A'));expect(options?.signal?.aborted).toBe(true);await act(async()=>completeUpload({evidenceId:'stale-evidence',domain:'custody',purpose:'verification',status:'quarantined',contentType:'application/pdf',byteLength:120,revision:1,createdAt:'now',updatedAt:'now'}));expect(cleanupStagedEvidence).toHaveBeenCalledWith({path:'/private/cache/evidence.tmp',byteLength:120,sha256:'synthetic-sha256'});expect(JSON.stringify(tree.toJSON())).not.toContain('stale-evidence');});
test('upload session denial clears file state and invokes the existing logout lifecycle',async()=>{await mount(<ParentScreen/>);await act(async()=>buttons().find(x=>x.props.title==='Open record')!.props.onPress?.());await press('Select protected evidence');jest.mocked(custodyRecordService.uploadEvidenceFile).mockRejectedValueOnce(new ApiError(401,'session expired'));await press('Upload protected evidence');expect(mockAuth.logout).toHaveBeenCalledTimes(1);expect(JSON.stringify(tree.toJSON())).not.toContain('Selected ');expect(JSON.stringify(tree.toJSON())).not.toContain('protected');});
test('Parent edits the existing draft with its current revision',async()=>{jest.mocked(custodyRecordService.parentStudent.edit).mockResolvedValueOnce({...row(),summary:'Updated private note',revision:2});await mount(<ParentScreen/>);await act(async()=>buttons().find(x=>x.props.title==='Open record')!.props.onPress?.());await change('Record summary','Updated private note');await press('Save draft changes');expect(custodyRecordService.parentStudent.edit).toHaveBeenCalledWith('token-a','student-a','record-a',1,'Updated private note','op-generated-12345');});
test('Parent resubmits a changes-requested record with its latest expected revision',async()=>{jest.mocked(custodyRecordService.parentStudent.action).mockResolvedValueOnce({...row(),state:'submitted',revision:5});jest.mocked(custodyRecordService.parentStudent.detail).mockResolvedValueOnce({...detail,record:{...detail.record,state:'changes_requested',revision:4}});await mount(<ParentScreen/>);await act(async()=>buttons().find(x=>x.props.title==='Open record')!.props.onPress?.());await press('Resubmit for administrative review');expect(custodyRecordService.parentStudent.action).toHaveBeenCalledWith('token-a','student-a','record-a','submit',4,'op-generated-12345');});
test('Parent withdrawal uses the current submitted-record revision',async()=>{jest.mocked(custodyRecordService.parentStudent.action).mockResolvedValueOnce({...row(),state:'withdrawn',revision:4});jest.mocked(custodyRecordService.parentStudent.detail).mockResolvedValueOnce({...detail,record:{...detail.record,state:'submitted',revision:3}});await mount(<ParentScreen/>);await act(async()=>buttons().find(x=>x.props.title==='Open record')!.props.onPress?.());await press('Withdraw request');expect(custodyRecordService.parentStudent.action).toHaveBeenCalledWith('token-a','student-a','record-a','withdraw',3,'op-generated-12345');});
test('Principal completion uses typed review action and never implies custody or release approval',async()=>{mockAuth={user:{id:'principal-a',role:'principal',branchId:'branch-a'},accessToken:'principal-token',logout:jest.fn().mockResolvedValue(undefined)};await mount(<PrincipalScreen route={{params:{kind:'student',scopeId:'student-a',enrollmentId:'enroll-a'}}}/>);await act(async()=>buttons().find(x=>x.props.title==='Open record')!.props.onPress?.());await change('Administrative review reason','Record details reviewed');await press('Complete administrative review');expect(custodyRecordService.principal.action).toHaveBeenCalledWith('principal-token','student','record-a','complete_review',1,'Record details reviewed','op-generated-12345');expect(JSON.stringify(tree.toJSON())).toContain('This is not verification or release approval.');expect(JSON.stringify(tree.toJSON())).not.toContain('Approved for pickup');});
test('Principal 403 concealment clears scoped private record data',async()=>{mockAuth={user:{id:'principal-a',role:'principal',branchId:'branch-a'},accessToken:'principal-token',logout:jest.fn().mockResolvedValue(undefined)};jest.mocked(custodyRecordService.principal.list).mockRejectedValueOnce(new ApiError(403,'forbidden'));await mount(<PrincipalScreen route={{params:{kind:'student',scopeId:'student-a',enrollmentId:'enroll-a'}}}/>);expect(JSON.stringify(tree.toJSON())).not.toContain('A private custody summary');expect(JSON.stringify(tree.toJSON())).toContain('Request failed');});test('Principal review uses the provided Student/enrollment scope and does not execute an action on read',async()=>{mockAuth={user:{id:'principal-a',role:'principal',branchId:'branch-a'},accessToken:'principal-token',logout:jest.fn().mockResolvedValue(undefined)};await mount(<PrincipalScreen route={{params:{kind:'student',scopeId:'student-a',enrollmentId:'enroll-a'}}}/>);expect(custodyRecordService.principal.list).toHaveBeenCalledWith('principal-token','student','student-a','enroll-a',undefined);expect(JSON.stringify(tree.toJSON())).toContain('Scoped administrative records');expect(custodyRecordService.principal.action).not.toHaveBeenCalled();});

test('Principal formal custody verification requires a server action and explicit human confirmation',async()=>{
  mockAuth={user:{id:'principal-a',role:'principal',branchId:'branch-a'},accessToken:'principal-token',logout:jest.fn().mockResolvedValue(undefined)};
  jest.mocked(custodyRecordService.principal.verification).mockResolvedValueOnce({recordId:'record-a',recordRevision:1,status:null,actions:['decision'],history:[]});
  const alert=jest.spyOn(Alert,'alert').mockImplementation((_title,_message,alertButtons)=>{alertButtons?.find(item=>item.text==='Confirm')?.onPress?.();});
  await mount(<PrincipalScreen route={{params:{kind:'student',scopeId:'student-a',enrollmentId:'enroll-a'}}}/>);
  await act(async()=>buttons().find(x=>x.props.title==='Open record')!.props.onPress?.());
  expect(JSON.stringify(tree.toJSON())).toContain('Formal Student custody verification');
  expect(buttons().some(x=>x.props.title==='Record verification decision')).toBe(true);
  await change('Custody verification justification','Synthetic explicit justification');
  await press('Record verification decision');
  await act(async()=>new Promise(resolve=>setTimeout(resolve,0)));
  expect(custodyRecordService.principal.decideVerification).toHaveBeenCalledWith('principal-token','student','record-a',1,'decision','Synthetic explicit justification','not_verified','op-generated-12345');
  expect(JSON.stringify(tree.toJSON())).toContain('does not authorize student release');
  expect(JSON.stringify(tree.toJSON())).not.toContain('Approved for pickup');
  alert.mockRestore();
});

test('Principal collector identity decision uses server capability, confirmation and non-operational wording',async()=>{
  mockAuth={user:{id:'principal-a',role:'principal',branchId:'branch-a'},accessToken:'principal-token',logout:jest.fn().mockResolvedValue(undefined)};
  jest.mocked(custodyRecordService.principal.verification).mockResolvedValueOnce({recordId:'record-a',recordRevision:1,identityRevision:4,status:null,actions:['decision'],history:[]});
  const alert=jest.spyOn(Alert,'alert').mockImplementation((_title,_message,alertButtons)=>{alertButtons?.find(item=>item.text==='Confirm')?.onPress?.();});
  await mount(<PrincipalScreen route={{params:{kind:'collector',scopeId:'proposal-a'}}}/>);
  await act(async()=>buttons().find(x=>x.props.title==='Open record')!.props.onPress?.());
  expect(custodyRecordService.principal.verification).toHaveBeenCalledWith('principal-token','collector','record-a');
  expect(JSON.stringify(tree.toJSON())).toContain('Formal collector identity verification');
  expect(JSON.stringify(tree.toJSON())).toContain('Identity revision');
  expect(JSON.stringify(tree.toJSON())).toContain('"4"');
  expect(buttons().some(x=>x.props.title==='Record identity decision')).toBe(true);
  await change('Collector identity verification justification','Synthetic identity review');
  await press('Identity verified');
  await press('Record identity decision');
  await act(async()=>new Promise(resolve=>setTimeout(resolve,0)));
  expect(custodyRecordService.principal.decideVerification).toHaveBeenCalledWith('principal-token','collector','record-a',1,'decision','Synthetic identity review','verified','op-generated-12345');
  expect(JSON.stringify(tree.toJSON())).toContain('does not establish legal custody, guarantee supporting-document authenticity');
  expect(JSON.stringify(tree.toJSON())).not.toContain('Approved for pickup');
  alert.mockRestore();
});

const documentRow=()=>({...row(),evidence:[{evidenceId:'evidence-a',revision:1,contentType:'application/pdf' as const,byteLength:200,attachedAt:'2026-01-01T00:00:00.000Z'}]});
const principalScreen=()=>{mockAuth={user:{id:'principal-a',role:'principal',branchId:'branch-a'},accessToken:'principal-token',logout:jest.fn().mockResolvedValue(undefined)};return <PrincipalScreen route={{params:{kind:'student',scopeId:'student-a',enrollmentId:'enroll-a'}}}/>;};

test('Principal sees attached supporting documents and a private in-app PDF preview',async()=>{
  const document={path:'/private/cache/school-review-documents/school-review-test.tmp',contentType:'application/pdf' as const,byteLength:200,dispose:jest.fn().mockResolvedValue(undefined)};
  jest.mocked(custodyRecordService.principal.detail).mockResolvedValue({record:documentRow(),history:detail.history});
  jest.mocked(reviewerDocumentService.download).mockResolvedValue(document);
  jest.mocked(reviewerDocumentService.page).mockResolvedValue({image:'synthetic-image',pageCount:2});
  await mount(principalScreen()); await press('Open record');
  expect(JSON.stringify(tree.toJSON())).toContain('Supporting documents');
  await press('View document');
  expect(reviewerDocumentService.download).toHaveBeenCalledWith('principal-token','student','record-a','evidence-a',expect.anything(),expect.any(Function));
  expect(JSON.stringify(tree.toJSON())).toContain('PDF page 1');
  await press('Next page'); expect(reviewerDocumentService.page).toHaveBeenLastCalledWith(document,1);
  await press('Close document'); expect(document.dispose).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(tree.toJSON())).not.toContain('synthetic-image');
  expect(JSON.stringify(tree.toJSON())).not.toContain('Approved for pickup');
});

test('Principal document denial clears protected record detail and triggers session lifecycle on 401',async()=>{
  jest.mocked(custodyRecordService.principal.detail).mockResolvedValue({record:documentRow(),history:detail.history});
  jest.mocked(reviewerDocumentService.download).mockRejectedValue(new ApiError(401,'expired'));
  await mount(principalScreen()); await press('Open record'); await press('View document');
  expect(mockAuth.logout).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(tree.toJSON())).not.toContain('A private custody summary');
});

test('Principal focus change aborts a pending private download and discards late bytes',async()=>{
  const document={path:'/private/cache/school-review-documents/school-review-stale.tmp',contentType:'image/png' as const,byteLength:200,dispose:jest.fn().mockResolvedValue(undefined)};
  let resolveDownload!:(file:typeof document)=>void;
  jest.mocked(custodyRecordService.principal.detail).mockResolvedValue({record:documentRow(),history:detail.history});
  jest.mocked(reviewerDocumentService.download).mockReturnValue(new Promise(resolve=>{resolveDownload=resolve;}));
  const screen=principalScreen(); await mount(screen); await press('Open record');
  act(()=>{buttons().find(x=>x.props.title==='View document')!.props.onPress?.();});
  const signal=jest.mocked(reviewerDocumentService.download).mock.calls[0][4];
  await act(async()=>tree.update(<FocusContext.Provider value={false}>{screen}</FocusContext.Provider>));
  expect(signal?.aborted).toBe(true);
  await act(async()=>resolveDownload(document));
  expect(document.dispose).toHaveBeenCalled();
  expect(JSON.stringify(tree.toJSON())).not.toContain('school-review-stale.tmp');
});

test('Principal document outage keeps review detail available without presenting a viewer',async()=>{
  jest.mocked(custodyRecordService.principal.detail).mockResolvedValue({record:documentRow(),history:detail.history});
  jest.mocked(reviewerDocumentService.download).mockRejectedValue(new ApiError(503,'unavailable'));
  await mount(principalScreen()); await press('Open record'); await press('View document');
  expect(JSON.stringify(tree.toJSON())).toContain('A private custody summary');
  expect(JSON.stringify(tree.toJSON())).toContain('Request failed');
  expect(JSON.stringify(tree.toJSON())).not.toContain('Supporting document image');
  expect(custodyRecordService.principal.action).not.toHaveBeenCalled();
});

test('Principal record switch aborts a pending download and disposes late private bytes',async()=>{
  const document={path:'/private/cache/school-review-documents/school-review-old.tmp',contentType:'image/jpeg' as const,byteLength:200,dispose:jest.fn().mockResolvedValue(undefined)};
  let resolveDownload!:(file:typeof document)=>void;
  jest.mocked(custodyRecordService.principal.detail).mockResolvedValue({record:documentRow(),history:detail.history});
  jest.mocked(reviewerDocumentService.download).mockReturnValue(new Promise(resolve=>{resolveDownload=resolve;}));
  await mount(principalScreen()); await press('Open record');
  act(()=>{buttons().find(x=>x.props.title==='View document')!.props.onPress?.();});
  const signal=jest.mocked(reviewerDocumentService.download).mock.calls[0][4];
  await press('Back to scoped records');
  expect(signal?.aborted).toBe(true);
  await act(async()=>resolveDownload(document));
  expect(document.dispose).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(tree.toJSON())).not.toContain('school-review-old.tmp');
});

test('Parent custody notification deep link selects its current verified child and re-reads the exact record',async()=>{
 const linked={...row('record-linked'),studentId:'student-b',enrollmentId:'enroll-student-b'};
 jest.mocked(custodyRecordService.parentStudent.list).mockResolvedValue({items:[linked],nextCursor:null});
 jest.mocked(custodyRecordService.parentStudent.detail).mockResolvedValue({record:linked,history:detail.history});
 await mount(<ParentScreen route={{params:{recordId:'record-linked',scopeId:'student-b',enrollmentId:'enroll-student-b'}}}/>);
 await act(async()=>new Promise(resolve=>setTimeout(resolve,0)));
 expect(custodyRecordService.parentStudent.list).toHaveBeenCalledWith('token-a','student-b','enroll-student-b',undefined);
 expect(custodyRecordService.parentStudent.detail).toHaveBeenCalledWith('token-a','student-b','record-linked');
});

test('Parent collector notification deep link rechecks the existing proposal and exact record',async()=>{
 const linked:CollectorRecord={...row('collector-linked'),studentId:'student-b',enrollmentId:'enroll-student-b',pickupPersonId:'person-b',pickupAuthorizationId:'proposal-b',submissionCycle:2};
 jest.mocked(pickupAuthorizationService.list).mockResolvedValue({items:[{authorizationId:'proposal-b',pickupPersonId:'person-b',studentId:'student-b',state:'pending',revision:1,personRevision:1,person:{fullName:'Collector B',relationship:'guardian'},validFromDate:'2026-01-01',validUntilDate:'2026-12-31',eligibility:{operationallyEligible:false,identityVerification:'unverified',custodyState:'unknown',policyState:'unconfigured',policyRevision:null,blockedReasons:[]},capabilities:{canEditDraft:false,canSubmit:false,canWithdraw:false,canResubmit:false},policyBindingCurrent:false,reviewRoutingState:'unconfigured'}],nextOffset:null});
 jest.mocked(custodyRecordService.parentCollector.list).mockResolvedValue({items:[linked],nextCursor:null});
 jest.mocked(custodyRecordService.parentCollector.detail).mockResolvedValue({record:linked,history:detail.history});
 await mount(<ParentCollectorScreen route={{params:{recordId:'collector-linked',scopeId:'proposal-b',enrollmentId:'enroll-student-b'}}}/>);
 await act(async()=>new Promise(resolve=>setTimeout(resolve,0)));
 expect(pickupAuthorizationService.list).toHaveBeenCalledWith('token-a','student-b');
 expect(custodyRecordService.parentCollector.list).toHaveBeenCalledWith('token-a','proposal-b',undefined);
 expect(custodyRecordService.parentCollector.detail).toHaveBeenCalledWith('token-a','proposal-b','collector-linked');
});

test('Principal notification deep link opens through scoped detail and verification reads',async()=>{
 mockAuth={user:{id:'principal-a',role:'principal',branchId:'branch-a'},accessToken:'principal-token',logout:jest.fn().mockResolvedValue(undefined)};
 await mount(<PrincipalScreen route={{params:{kind:'student',scopeId:'student-a',enrollmentId:'enroll-a',recordId:'record-a'}}}/>);
 await act(async()=>new Promise(resolve=>setTimeout(resolve,0)));
 expect(custodyRecordService.principal.detail).toHaveBeenCalledWith('principal-token','student','record-a');
 expect(custodyRecordService.principal.verification).toHaveBeenCalledWith('principal-token','student','record-a');
});
