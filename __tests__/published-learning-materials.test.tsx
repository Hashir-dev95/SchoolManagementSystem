import React from 'react';
import Renderer,{act}from'react-test-renderer';
import PublishedLearningMaterials from '../src/screens/student/PublishedLearningMaterials';
import{apiClient}from'../src/services/api/apiClient';
const request=jest.spyOn(apiClient,'request');let tree:Renderer.ReactTestRenderer;
const material={homeworkId:'homework',publishedRevision:3,resourceId:'lesson_resources',label:'Approved chapter',value:'Read chapter two',subjectId:'subject',subjectName:'Mathematics',bookmarked:false};
beforeEach(()=>{jest.useFakeTimers();jest.clearAllMocks();request.mockResolvedValue({data:{items:[material],nextCursor:null}})});
afterEach(async()=>{await act(async()=>tree?.unmount());jest.useRealTimers()});
async function mount(){await act(async()=>{tree=Renderer.create(<PublishedLearningMaterials token="student-token"/>)});await act(async()=>jest.advanceTimersByTime(251));}
async function press(label:string){const button=tree.root.findAll(n=>n.props.accessibilityLabel===label&&typeof n.props.onPress==='function')[0];expect(button).toBeDefined();await act(async()=>button.props.onPress());}
test('published material list uses authenticated paged source and canonical subject filter',async()=>{await mount();expect(JSON.stringify(tree.toJSON())).toContain('Approved chapter');expect(request).toHaveBeenCalledWith('/student/catch-ups/published-resources?limit=25&q=&bookmarked=false',{token:'student-token'});await press('Subject: Mathematics');await act(async()=>jest.advanceTimersByTime(251));expect(request).toHaveBeenLastCalledWith(expect.stringContaining('subjectId=subject'),{token:'student-token'})});
test('published bookmark binds exact source revision and resource identity',async()=>{await mount();await press('Bookmark published material');expect(request).toHaveBeenCalledWith('/student/catch-ups/published-resources/homework/3/lesson_resources/bookmark',{token:'student-token',method:'POST'})});
