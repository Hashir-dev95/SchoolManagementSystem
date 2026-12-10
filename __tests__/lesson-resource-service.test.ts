import {apiClient} from '../src/services/api/apiClient';
import {lessonResourceService,type LessonResource} from '../src/services/student/lessonResourceService';
const request=jest.spyOn(apiClient,'request');
beforeEach(()=>{jest.clearAllMocks();request.mockResolvedValue({success:true,data:{items:[],nextCursor:null}});});
test('resource filters preserve bounded canonical query fields',async()=>{await lessonResourceService.list('token',{limit:10,cursor:'cursor',q:'chapter',subjectId:'subject',contentType:'application/pdf',bookmarked:true});expect(request).toHaveBeenCalledWith('/student/lesson-resources?limit=10&cursor=cursor&q=chapter&subjectId=subject&contentType=application%2Fpdf&bookmarked=true',{token:'token',method:'GET'});});
test('resource bookmark and content transport bind exact publication revision',async()=>{const row={id:'resource',publishedRevision:3}as LessonResource;await lessonResourceService.bookmark('token',row,true);expect(request).toHaveBeenCalledWith('/student/lesson-resources/resource/3/bookmark',{token:'token',method:'POST'});expect(lessonResourceService.contentPath(row,'download')).toBe('/student/lesson-resources/resource/3/content?mode=download');});
