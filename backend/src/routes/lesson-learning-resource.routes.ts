import {Router,type Response} from 'express';
import {authenticateToken,type AuthenticatedRequest} from '../middleware/auth.middleware';
import {requireRole} from '../middleware/rbac.middleware';
import {RequestContractError} from '../utils/request-validation';
import {ProtectedEvidenceError} from '../services/protected-evidence.service';
import {prepareLessonResource,listTeacherLessonResources,uploadLessonResource,mutateLessonResource,listStudentLessonResources,readLessonResource,bookmarkLessonResource} from '../services/lesson-learning-resource.service';
const token=(request:AuthenticatedRequest)=>request.headers.authorization!.slice(7);
function failure(error:unknown,response:Response){response.status(error instanceof RequestContractError?error.status:error instanceof ProtectedEvidenceError?error.code==='unauthorized'||error.code==='not_found'?404:['operation_conflict','state_conflict'].includes(error.code)?409:['invalid_content','unsupported_content','invalid_request','content_mismatch'].includes(error.code)?400:503:500).json({success:false,message:'Learning resource operation is unavailable'});}
const handle=(action:(request:AuthenticatedRequest)=>Promise<unknown>,query=false)=>async(request:AuthenticatedRequest,response:Response)=>{
  try{if(!query&&Object.keys(request.query).length||request.method==='GET'&&request.body!==undefined)throw new RequestContractError(400,'Unsupported fields');response.setHeader('Cache-Control','no-store');response.json({success:true,data:await action(request)});}catch(error){failure(error,response);}
};
export const teacherLessonResourceRouter=Router();teacherLessonResourceRouter.use(authenticateToken,requireRole('teacher'));
teacherLessonResourceRouter.get('/lessons/:lessonId',handle(request=>listTeacherLessonResources(request.user,token(request),request.params.lessonId,request.query),true));
teacherLessonResourceRouter.post('/lessons/:lessonId',handle(request=>prepareLessonResource(request.user,token(request),request.params.lessonId,request.body)));
teacherLessonResourceRouter.post('/:resourceId/evidence',handle(request=>uploadLessonResource(request.user,token(request),request.params.resourceId,request.headers['content-type']??'',String(request.headers['idempotency-key']??''),request)));
teacherLessonResourceRouter.post('/:resourceId',handle(request=>mutateLessonResource(request.user,token(request),request.params.resourceId,request.body)));
export const studentLessonResourceRouter=Router();studentLessonResourceRouter.use(authenticateToken,requireRole('student'));
studentLessonResourceRouter.get('/',handle(request=>listStudentLessonResources(request.user,token(request),request.query),true));
for(const method of ['post','delete'] as const)studentLessonResourceRouter[method]('/:resourceId/:revision/bookmark',handle(request=>{
  if(request.body&&Object.keys(request.body).length)throw new RequestContractError(400,'Unsupported body');
  return bookmarkLessonResource(request.user,token(request),request.params.resourceId,request.params.revision,method==='post');
}));
studentLessonResourceRouter.get('/:resourceId/:revision/content',async(request:AuthenticatedRequest,response:Response)=>{
  try{
    if(Object.keys(request.query).some(key=>key!=='mode')||request.body!==undefined||request.query.mode!==undefined&&!['view','download'].includes(String(request.query.mode)))throw new RequestContractError(400,'Invalid content request');
    const result=await readLessonResource(request.user,token(request),request.params.resourceId,request.params.revision,request.query.mode==='download'?'download':'view');
    response.set({'Cache-Control':'no-store','Content-Type':result.contentType,'X-Content-Type-Options':'nosniff','Content-Disposition':'attachment'}).send(result.content);
  }catch(error){failure(error,response);}
});
