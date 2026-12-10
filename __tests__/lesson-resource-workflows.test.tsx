import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {TextInput} from 'react-native';
import TeacherLessonResourcesScreen from '../src/screens/teacher/TeacherLessonResourcesScreen';
import ApprovedLessonFiles from '../src/screens/student/ApprovedLessonFiles';
import {lessonResourceService} from '../src/services/student/lessonResourceService';
import {selectEvidenceDocument,stageEvidenceBounded,cleanupStagedEvidence} from '../src/services/custody/evidenceFileService';
import {apiClient,ApiError} from '../src/services/api/apiClient';
let mockUser:{id:string;role:string;branchId?:string}={id:'teacher',role:'teacher'},mockToken='token';
jest.mock('../src/context/AuthContext',()=>({useAuth:()=>({user:mockUser,accessToken:mockToken})}));
jest.mock('../src/services/student/lessonResourceService',()=>({resourceOperationId:()=>`synthetic_op_${Math.random()}`,lessonResourceService:{teacher:jest.fn(),prepare:jest.fn(),mutate:jest.fn(),list:jest.fn(),bookmark:jest.fn(),contentPath:(row:{id:string;publishedRevision:number},mode:string)=>`/student/lesson-resources/${row.id}/${row.publishedRevision}/content?mode=${mode}`}}));
jest.mock('../src/services/custody/evidenceFileService',()=>({selectEvidenceDocument:jest.fn(),stageEvidenceBounded:jest.fn(),cleanupStagedEvidence:jest.fn()}));
const service=jest.mocked(lessonResourceService),select=jest.mocked(selectEvidenceDocument),upload=jest.spyOn(apiClient,'requestFile');
const draft:any={id:'resource',lessonPlanId:'lesson',lessonPlanRevision:1,subjectId:'subject',title:'Synthetic file',licenseRef:'rights',usage:'view_only',status:'draft',revision:1,publishedRevision:null,contentType:null,byteLength:null,offlineEligible:false,offlineReason:'unconfigured'};
let items:any[],tree:Renderer.ReactTestRenderer;const dispose=jest.fn();
async function mount(element=<TeacherLessonResourcesScreen route={{params:{lessonPlanId:'lesson'}}as any} navigation={{}as any}/>){await act(async()=>{tree=Renderer.create(element)});}
async function press(label:string){const button=tree.root.findAll(node=>node.props.accessibilityLabel===label&&typeof node.props.onPress==='function')[0];expect(button).toBeDefined();await act(async()=>button.props.onPress());}
const text=()=>JSON.stringify(tree.toJSON());
beforeEach(()=>{jest.clearAllMocks();items=[{...draft}];mockUser={id:'teacher',role:'teacher'};mockToken='token';service.teacher.mockImplementation(async()=>({items,allowedActions:['read','prepare','upload','associate','publish','withdraw'],licenseOptions:[{reference:'rights',downloadAllowed:true}],offlineSupported:false}));service.prepare.mockImplementation(async()=>items[0]);service.mutate.mockImplementation(async(_token,_id,body)=>{items=[{...items[0],revision:items[0].revision+1,...(body.action==='associate'?{contentType:'application/pdf',byteLength:100}:body.action==='publish'?{status:'published',publishedRevision:3}:{status:'withdrawn'})}];return items[0];});select.mockResolvedValue({selectionId:'file',uri:'private://file',contentType:'application/pdf',reportedSize:100,displayType:'PDF',dispose});jest.mocked(stageEvidenceBounded).mockResolvedValue({path:'private/cache/file',sha256:'digest',byteLength:100});upload.mockResolvedValue({success:true,data:{evidenceId:'a'.repeat(32),status:'available'}});service.list.mockResolvedValue({items:[{...draft,status:'published',publishedRevision:3,available:true,downloadEligible:false,bookmarked:false}],nextCursor:null});});
afterEach(async()=>{await act(async()=>tree?.unmount());jest.useRealTimers();});
test('Teacher draft creation derives lesson context and sends explicit license and usage only',async()=>{
 await mount();const inputs=tree.root.findAllByType(TextInput);await act(async()=>inputs[0].props.onChangeText('Approved chapter'));await press('Use license rights');await press('Prepare resource draft');
 expect(service.prepare).toHaveBeenCalledWith('token','lesson',{title:'Approved chapter',licenseRef:'rights',usage:'view_only',operationId:expect.any(String)});
});
test('Teacher uploads privately, associates the returned available evidence, then explicitly publishes',async()=>{
 await mount();await press('Select, upload and associate file');expect(upload).toHaveBeenCalledWith('/teacher/lesson-resources/resource/evidence',expect.objectContaining({token:'token',contentType:'application/pdf',path:'private/cache/file'}));
 expect(service.mutate).toHaveBeenCalledWith('token','resource',expect.objectContaining({action:'associate',evidenceId:'a'.repeat(32),expectedRevision:1}));
 expect(cleanupStagedEvidence).toHaveBeenCalled();expect(dispose).toHaveBeenCalled();await press('Publish approved file');expect(service.mutate).toHaveBeenLastCalledWith('token','resource',expect.objectContaining({action:'publish',expectedRevision:2}));expect(text()).toContain('published');
});
test('file-selection cancellation never reports successful persistence',async()=>{
 select.mockResolvedValue(null);await mount();await press('Select, upload and associate file');expect(upload).not.toHaveBeenCalled();expect(service.mutate).not.toHaveBeenCalled();expect(text()).toContain('No file selected');expect(text()).not.toContain('Saved by the school server');
});
test('503 upload preserves the server draft and does not associate evidence',async()=>{
 upload.mockRejectedValueOnce(new ApiError(503,'unavailable'));await mount();await press('Select, upload and associate file');expect(service.mutate).not.toHaveBeenCalled();expect(text()).toContain('Protected storage is unavailable');expect(cleanupStagedEvidence).toHaveBeenCalled();
});
test('uncertain association retry reuses both upload and association operation identities',async()=>{
 service.mutate.mockRejectedValueOnce(new Error('network'));await mount();await press('Select, upload and associate file');const fileOp=upload.mock.calls[0][1].idempotencyKey;const associationOp=service.mutate.mock.calls[0][2].operationId;
 await press('Select, upload and associate file');expect(upload.mock.calls[1][1].idempotencyKey).toBe(fileOp);expect(service.mutate.mock.calls[1][2].operationId).toBe(associationOp);
});
test('Student file browser respects server download eligibility and never exposes offline save',async()=>{
 jest.useFakeTimers();await mount(<ApprovedLessonFiles token="student-token"/>);await act(async()=>jest.advanceTimersByTime(251));expect(service.list).toHaveBeenCalledWith('student-token',expect.objectContaining({limit:25}));expect(text()).toContain('View approved file');expect(text()).not.toContain('Download for temporary viewing');expect(text()).toContain('Offline unavailable');
});
test('late Teacher responses cannot populate another account session',async()=>{
 let resolve!:(value:any)=>void;service.teacher.mockReturnValueOnce(new Promise(done=>{resolve=done;}));await mount();mockUser={id:'other-teacher',role:'teacher'};mockToken='other-token';service.teacher.mockResolvedValueOnce({items:[],allowedActions:[],licenseOptions:[],offlineSupported:false});await act(async()=>tree.update(<TeacherLessonResourcesScreen route={{params:{lessonPlanId:'lesson'}}as any} navigation={{}as any}/>));await act(async()=>resolve({items:[{...draft,title:'PRIVATE OLD FILE'}],allowedActions:[],licenseOptions:[],offlineSupported:false}));expect(text()).not.toContain('PRIVATE OLD FILE');
});
test('Branch changes discard an in-flight Teacher resource response',async()=>{
 let resolve!:(value:any)=>void;mockUser={id:'teacher',role:'teacher',branchId:'branch-a'};service.teacher.mockReturnValueOnce(new Promise(done=>{resolve=done;}));await mount();
 mockUser={...mockUser,branchId:'branch-b'};service.teacher.mockResolvedValueOnce({items:[],allowedActions:[],licenseOptions:[],offlineSupported:false});
 await act(async()=>tree.update(<TeacherLessonResourcesScreen route={{params:{lessonPlanId:'lesson'}}as any} navigation={{}as any}/>));
 await act(async()=>resolve({items:[{...draft,title:'PRIVATE OLD BRANCH FILE'}],allowedActions:[],licenseOptions:[],offlineSupported:false}));expect(text()).not.toContain('PRIVATE OLD BRANCH FILE');
});
test('Teacher resource continuation appends the next authorized page',async()=>{
 service.teacher.mockResolvedValueOnce({items:[draft],nextCursor:'cursor',allowedActions:['read'],licenseOptions:[],offlineSupported:false});
 service.teacher.mockResolvedValueOnce({items:[{...draft,id:'older',title:'Older authorized file'}],nextCursor:null,allowedActions:['read'],licenseOptions:[],offlineSupported:false});
 await mount();await press('More lesson resources');expect(service.teacher).toHaveBeenLastCalledWith('token','lesson','cursor');expect(text()).toContain('Older authorized file');expect(text()).toContain('Synthetic file');
});
