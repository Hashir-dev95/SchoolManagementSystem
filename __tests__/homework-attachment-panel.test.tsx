import React from 'react';
import Renderer,{act}from'react-test-renderer';
import HomeworkAttachmentPanel from '../src/screens/student/HomeworkAttachmentPanel';
import{apiClient,ApiError}from'../src/services/api/apiClient';
import{selectEvidenceDocument,stageEvidenceBounded,cleanupStagedEvidence}from'../src/services/custody/evidenceFileService';
jest.mock('../src/services/custody/evidenceFileService',()=>({selectEvidenceDocument:jest.fn(),stageEvidenceBounded:jest.fn(),cleanupStagedEvidence:jest.fn()}));
const dispose=jest.fn(),available=jest.fn();let tree:Renderer.ReactTestRenderer;
const select=jest.mocked(selectEvidenceDocument),stage=jest.mocked(stageEvidenceBounded),upload=jest.spyOn(apiClient,'requestFile');
beforeEach(()=>{jest.clearAllMocks();select.mockResolvedValue({selectionId:'synthetic',uri:'private://file',contentType:'application/pdf',reportedSize:100,displayType:'PDF',dispose});stage.mockResolvedValue({path:'private/cache/temp',byteLength:100,sha256:'digest'});upload.mockResolvedValue({success:true,data:{evidenceId:'a'.repeat(32),status:'available'}})});
afterEach(async()=>{await act(async()=>tree?.unmount())});
async function mount(){await act(async()=>{tree=Renderer.create(<HomeworkAttachmentPanel token="token" homeworkId="work" onAvailable={available}/>)});}
async function press(){const button=tree.root.findAll(n=>n.props.accessibilityLabel==='Select and upload attachment'&&typeof n.props.onPress==='function')[0];await act(async()=>{await button.props.onPress();await Promise.resolve()});}
test('cancelled file selection produces no upload or association',async()=>{select.mockResolvedValue(null);await mount();await press();expect(upload).not.toHaveBeenCalled();expect(available).not.toHaveBeenCalled()});
test('scanned upload uses raw authenticated file transport and removes temporary bytes',async()=>{await mount();await press();expect(upload).toHaveBeenCalledWith('/student/evidence/homework/work/attachments',expect.objectContaining({token:'token',path:'private/cache/temp',contentType:'application/pdf',idempotencyKey:expect.any(String)}));expect(available).toHaveBeenCalledWith('a'.repeat(32));expect(cleanupStagedEvidence).toHaveBeenCalled();expect(dispose).toHaveBeenCalled()});
test('unavailable infrastructure does not produce fake success or association',async()=>{upload.mockRejectedValue(new ApiError(503,'unavailable'));await mount();await press();expect(available).not.toHaveBeenCalled();expect(JSON.stringify(tree.toJSON())).toContain('You can still submit text');expect(cleanupStagedEvidence).toHaveBeenCalled()});
test('quarantined content is never associated',async()=>{upload.mockResolvedValue({success:true,data:{evidenceId:'a'.repeat(32),status:'quarantined'}});await mount();await press();expect(available).not.toHaveBeenCalled();expect(JSON.stringify(tree.toJSON())).toContain('Scanning must complete')});
test('uncertain upload retry preserves operation identity for the same content digest',async()=>{upload.mockRejectedValueOnce(new Error('network'));await mount();await press();const first=upload.mock.calls[0][1].idempotencyKey;await press();expect(upload.mock.calls[1][1].idempotencyKey).toBe(first)});
