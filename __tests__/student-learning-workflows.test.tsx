import React from 'react';
import Renderer,{act}from'react-test-renderer';
import{TextInput}from'react-native';
import{ApiError}from'../src/services/api/apiClient';
import StudentHomeworkScreen from'../src/screens/student/StudentHomeworkScreen';
import StudentCatchUpScreen,{StudentCatchUpDetailScreen}from'../src/screens/student/StudentCatchUpScreen';
import StudentLearningResourcesScreen from'../src/screens/student/StudentLearningResourcesScreen';
import{academicEvidenceService}from'../src/services/student/academicEvidenceService';
import{studentCatchUpService}from'../src/services/student/catchUpService';
import type{StudentStackParamList}from'../src/navigation/StudentNavigator';
import type{AssignedRead}from'../src/services/student/workspaceService';
import HomeworkAttachmentPanel from '../src/screens/student/HomeworkAttachmentPanel';
import AcademicAttachmentViewer from '../src/components/AcademicAttachmentViewer';

let mockUser:any={id:'student-a',role:'student'},mockToken:string|null='token';const mockNavigate=jest.fn();
jest.mock('../src/context/AuthContext',()=>({useAuth:()=>({user:mockUser,accessToken:mockToken})}));
jest.mock('@react-navigation/native',()=>({useNavigation:()=>({navigate:mockNavigate})}));
jest.mock('../src/services/student/academicEvidenceService',()=>({academicEvidenceService:{homework:jest.fn(),submitHomework:jest.fn()}}));
jest.mock('../src/services/student/catchUpService',()=>({studentCatchUpService:{list:jest.fn(),detail:jest.fn(),submitEvidence:jest.fn(),resources:jest.fn(),bookmark:jest.fn()}}));
const homework:AssignedRead={id:'homework-1',type:'homework',title:'Fractions practice',instructions:'Answer in your own words.',publishedRevision:2,dueAt:'2026-12-20',availableFrom:null,availableUntil:null};
const evidence:any={state:'not_submitted'};
const activity:any={catchUpId:'catch-up-1',revision:1,status:'pending',academic:{classId:'class',sectionId:'section',subjectId:'math'},absence:{originalStatus:'absent',effectiveStatus:'absent',occurrenceDate:'2026-12-01',attendanceRemainsSeparate:true},lesson:{lessonDeliveryId:'delivery',revision:1,syllabusVersion:1,topicIds:['topic'],topics:[{topicId:'topic',title:'Fractions'}]},resources:[],dueAt:'2026-12-20',assignedAt:'2026-12-02',evidence:[],progress:{linkedWork:[]}};
const resource:any={catchUpId:'catch-up-1',resourceId:'resource-1',type:'chapter',label:'Fractions chapter',value:'Read pages 10–15',subjectId:'subject',occurrenceDate:'2026-12-01',catchUpStatus:'pending',bookmarked:false};
let tree:Renderer.ReactTestRenderer;
const route=(name:keyof StudentStackParamList,params:any)=>({key:'key',name,params} as any);
async function mount(element:React.ReactElement){await act(async()=>{tree=Renderer.create(element)})}
function text(){return JSON.stringify(tree.toJSON())}
async function press(label:string){const node=tree.root.findAll(x=>x.props.accessibilityLabel===label&&typeof x.props.onPress==='function')[0];expect(node).toBeDefined();await act(async()=>node.props.onPress())}
beforeEach(()=>{jest.clearAllMocks();mockUser={id:'student-a',role:'student'};mockToken='token';jest.mocked(academicEvidenceService.homework).mockResolvedValue(evidence);jest.mocked(academicEvidenceService.submitHomework).mockResolvedValue({...evidence,status:'submitted',submissionRevision:1,latest:{revision:1,content:'My answer',submittedAt:'2026-12-02',timing:'on_time'}});jest.mocked(studentCatchUpService.list).mockResolvedValue({items:[activity],total:1,nextCursor:null});jest.mocked(studentCatchUpService.detail).mockResolvedValue(activity);jest.mocked(studentCatchUpService.submitEvidence).mockResolvedValue({...activity,status:'submitted',evidence:[{revision:1,content:'Work completed',submittedAt:'2026-12-02'}]});jest.mocked(studentCatchUpService.resources).mockResolvedValue({items:[resource],nextCursor:null});jest.mocked(studentCatchUpService.bookmark).mockResolvedValue({bookmarked:true})});
afterEach(async()=>{if(tree)await act(async()=>tree.unmount())});
test('homework submission requires review and explicit confirmation, then shows server status',async()=>{await mount(<StudentHomeworkScreen route={route('StudentHomework',{homework})} navigation={{}as any}/>);const input=tree.root.findByType(TextInput);await act(async()=>input.props.onChangeText('My answer'));await press('Review submission');expect(academicEvidenceService.submitHomework).not.toHaveBeenCalled();await press('Confirm submission');expect(academicEvidenceService.submitHomework).toHaveBeenCalledWith('token','homework-1','My answer',expect.any(String),[],0);expect(text()).toContain('Submission saved by the school server.');expect(text()).toContain('Submitted')});
test('homework conflict refreshes server status while retaining the draft',async()=>{jest.mocked(academicEvidenceService.submitHomework).mockRejectedValueOnce(new ApiError(409,'conflict'));await mount(<StudentHomeworkScreen route={route('StudentHomework',{homework})} navigation={{}as any}/>);const input=tree.root.findByType(TextInput);await act(async()=>input.props.onChangeText('Keep my answer'));await press('Review submission');await press('Confirm submission');expect(academicEvidenceService.homework).toHaveBeenCalledTimes(2);expect(text()).toContain('The submission could not be accepted');expect(tree.root.findByType(TextInput).props.value).toBe('Keep my answer')});
test('uncertain homework retry reuses the operation ID for the same content',async()=>{jest.mocked(academicEvidenceService.submitHomework).mockRejectedValueOnce(new Error('network'));await mount(<StudentHomeworkScreen route={route('StudentHomework',{homework})} navigation={{}as any}/>);const input=tree.root.findByType(TextInput);await act(async()=>input.props.onChangeText('Retry this exact answer'));await press('Review submission');await press('Confirm submission');const operation=jest.mocked(academicEvidenceService.submitHomework).mock.calls[0][3];await press('Confirm submission');expect(jest.mocked(academicEvidenceService.submitHomework).mock.calls[1][3]).toBe(operation)});
test('catch-up list/detail keeps original attendance separate and submits only supported evidence',async()=>{await mount(<StudentCatchUpScreen/>);expect(text()).toContain('Catch-up activities');expect(text()).toContain('Attendance');await press('Open activity');expect(mockNavigate).toHaveBeenCalledWith('StudentCatchUpDetail',{catchUpId:'catch-up-1'});await act(async()=>tree.unmount());await mount(<StudentCatchUpDetailScreen route={route('StudentCatchUpDetail',{catchUpId:'catch-up-1'})} navigation={{}as any}/>);expect(text()).toContain('Fractions');const input=tree.root.findByType(TextInput);await act(async()=>input.props.onChangeText('Work completed'));await press('Submit for Teacher review');expect(studentCatchUpService.submitEvidence).toHaveBeenCalledWith('token','catch-up-1','Work completed',expect.any(String));expect(text()).toContain('Attendance is unchanged')});
test('learning resource search uses scoped service and bookmark does not grant access',async()=>{await mount(<StudentLearningResourcesScreen/>);expect(text()).toContain('Fractions chapter');await press('Bookmark');expect(studentCatchUpService.bookmark).toHaveBeenCalledWith('token','catch-up-1','resource-1',true);expect(text()).toContain('Resource bookmarked.');expect(studentCatchUpService.resources).toHaveBeenCalledWith('token',expect.objectContaining({limit:25}))});
test('unmount and account change isolate old homework responses',async()=>{let resolve!:(value:any)=>void;jest.mocked(academicEvidenceService.homework).mockReturnValueOnce(new Promise(r=>{resolve=r}));await mount(<StudentHomeworkScreen route={route('StudentHomework',{homework})} navigation={{}as any}/>);await act(async()=>tree.unmount());resolve({state:'not_submitted'});await act(async()=>Promise.resolve());expect(tree.toJSON()).toBeNull()});

test('file-only homework requires explicit confirmation and submits the current revision with exact evidence identity',async()=>{
 await mount(<StudentHomeworkScreen route={route('StudentHomework',{homework})} navigation={{}as any}/>);
 await act(async()=>tree.root.findByType(HomeworkAttachmentPanel).props.onAvailable('a'.repeat(32)));
 await press('Review submission');expect(academicEvidenceService.submitHomework).not.toHaveBeenCalled();
 await press('Confirm submission');expect(academicEvidenceService.submitHomework).toHaveBeenCalledWith('token','homework-1','',expect.any(String),['a'.repeat(32)],0);
});
test('historical homework receipt exposes only exact own submission attachment routes',async()=>{
 jest.mocked(academicEvidenceService.homework).mockResolvedValueOnce({submissionId:'own-submission',status:'resubmitted',submissionRevision:2,
  latest:{revision:2,content:'Current',submittedAt:'2026-12-03',timing:'on_time',attachments:[]},
  history:[{revision:1,content:'',submittedAt:'2026-12-02',timing:'on_time',attachments:[{evidenceId:'a'.repeat(32),contentType:'application/pdf',byteLength:100}]}]});
 await mount(<StudentHomeworkScreen route={route('StudentHomework',{homework})} navigation={{}as any}/>);
 expect(text()).toContain('Previous submission 1');expect(tree.root.findByType(AcademicAttachmentViewer).props.path).toBe(`/student/evidence/submissions/own-submission/attachments/${'a'.repeat(32)}/content`);
});
test('account switching cannot display the prior account homework response',async()=>{
 let resolve!:(value:any)=>void;jest.mocked(academicEvidenceService.homework).mockReturnValueOnce(new Promise(r=>{resolve=r}));
 await mount(<StudentHomeworkScreen route={route('StudentHomework',{homework})} navigation={{}as any}/>);
 mockUser={id:'student-b',role:'student'};mockToken='new-token';
 await act(async()=>tree.update(<StudentHomeworkScreen route={route('StudentHomework',{homework})} navigation={{}as any}/>));
 await act(async()=>resolve({status:'submitted',latest:{content:'PRIVATE OLD ANSWER',revision:1,timing:'on_time',submittedAt:'now'}}));
 expect(text()).not.toContain('PRIVATE OLD ANSWER');expect(academicEvidenceService.homework).toHaveBeenLastCalledWith('new-token','homework-1');
});
test('unauthorized account switch conceals route-supplied homework instructions and stale receipts',async()=>{
 await mount(<StudentHomeworkScreen route={route('StudentHomework',{homework})} navigation={{}as any}/>);
 expect(text()).toContain(homework.instructions);
 jest.mocked(academicEvidenceService.homework).mockRejectedValueOnce(new ApiError(404,'unavailable'));
 mockUser={id:'foreign-student',role:'student'};mockToken='foreign-token';
 await act(async()=>tree.update(<StudentHomeworkScreen route={route('StudentHomework',{homework})} navigation={{}as any}/>));
 expect(text()).not.toContain(homework.instructions);expect(text()).not.toContain(homework.title);
 expect(text()).not.toContain('Review submission');expect(text()).toContain('no longer available');
});
