import {apiClient} from '../src/services/api/apiClient';
import {helpdeskService} from '../src/services/helpdesk/helpdeskService';
jest.mock('../src/services/api/apiClient',()=>({apiClient:{request:jest.fn()}}));
const request=jest.mocked(apiClient.request);
beforeEach(()=>request.mockReset().mockResolvedValue({success:true,data:{_id:'ticket'},items:[]}));
test('Parent tickets bind the canonical selected child and send only user-authored fields',async()=>{
 await helpdeskService.create('token','parent',{category:'complaint',subject:'Help',description:'Need help'},'student-1');
 expect(request).toHaveBeenCalledWith('/helpdesk/parent/children/student-1/tickets',{method:'POST',token:'token',body:{category:'complaint',subject:'Help',description:'Need help'}});
});
test('Student list uses self-only endpoint and no caller-selected identity',async()=>{
 await helpdeskService.list('token','student');expect(request).toHaveBeenCalledWith('/helpdesk/student/tickets',{token:'token'});
});
test('Parent reply preserves the current expected revision',async()=>{
 await helpdeskService.reply('token','parent','ticket-1','follow-up',4,'student-1');expect(request).toHaveBeenCalledWith('/helpdesk/parent/children/student-1/tickets/ticket-1/replies',{method:'POST',token:'token',body:{message:'follow-up',expectedRevision:4}});
});
test('Lost and found claim is a separate review request',async()=>{
 await helpdeskService.claim('token','student','found-1','I can identify it');expect(request).toHaveBeenCalledWith('/helpdesk/student/lost-found/found-1/claims',{method:'POST',token:'token',body:{message:'I can identify it'}});
});
test('Staff status mutation includes expected revision and action, never client actor or Branch',async()=>{
 await helpdeskService.staffAction('token','ticket-1','resolve',7);expect(request).toHaveBeenCalledWith('/helpdesk/staff/tickets/ticket-1',{method:'PATCH',token:'token',body:{action:'resolve',expectedRevision:7}});
});
