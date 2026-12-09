import {Router, type Response} from 'express';
import {authenticateToken, type AuthenticatedRequest} from '../middleware/auth.middleware';
import {requireRole} from '../middleware/rbac.middleware';
import {listPublishedLearningResources, bookmarkPublishedMaterial} from '../services/student-learning-resources.service';
import {RequestContractError} from '../utils/request-validation';
import {getStudentCatchUp, getTeacherCatchUp, listStudentCatchUps, listTeacherCatchUps,
  listStudentLearningResources, mutateTeacherCatchUp, setStudentLearningBookmark,
  submitStudentCatchUpEvidence} from '../services/catch-up.service';

const token=(request:AuthenticatedRequest)=>request.headers.authorization!.slice(7);
const handle=(action:(request:AuthenticatedRequest)=>Promise<unknown>,allowQuery=false)=>async(request:AuthenticatedRequest,response:Response)=>{try{
  if(request.method==='GET'&&(request.body!==undefined||(!allowQuery&&Object.keys(request.query).length)))throw new RequestContractError(400,'Unsupported request fields');
  response.setHeader('Cache-Control','no-store');response.json({success:true,data:await action(request)});
}catch(error){response.status(error instanceof RequestContractError?error.status:500).json({success:false,
  message:error instanceof RequestContractError?error.message:'Catch-up operation failed. Please retry.'});}};
export const teacherCatchUpRouter=Router();teacherCatchUpRouter.use(authenticateToken,requireRole('teacher'));
teacherCatchUpRouter.get('/',handle(request=>listTeacherCatchUps(request.user)));
teacherCatchUpRouter.get('/:catchUpId',handle(request=>getTeacherCatchUp(request.user,request.params.catchUpId)));
teacherCatchUpRouter.post('/:catchUpId',handle(request=>mutateTeacherCatchUp(request.user,token(request),request.params.catchUpId,request.body)));
export const studentCatchUpRouter=Router();studentCatchUpRouter.use(authenticateToken,requireRole('student'));
studentCatchUpRouter.get('/published-resources',handle(request=>listPublishedLearningResources(request.user,request.query),true));
for (const method of ['post','delete'] as const) studentCatchUpRouter[method]('/published-resources/:homeworkId/:revision/:resourceId/bookmark',handle(request=>{
  if(Object.keys(request.query).length || (request.body && Object.keys(request.body).length))throw new RequestContractError(400,'Unsupported bookmark fields');
  return bookmarkPublishedMaterial(request.user,request.params.homeworkId,request.params.resourceId,request.params.revision,method==='post');
}));
studentCatchUpRouter.get('/resources',handle(request=>listStudentLearningResources(request.user,request.query),true));
studentCatchUpRouter.post('/resources/:catchUpId/:resourceId/bookmark',handle(request=>{
  const body=request.body&&typeof request.body==='object'?request.body as Record<string,unknown>:{};
  if(Object.keys(body).length)throw new RequestContractError(400,'Bookmark fields belong in the route');
  return setStudentLearningBookmark(request.user,token(request),request.params.catchUpId,request.params.resourceId,true);
}));
studentCatchUpRouter.delete('/resources/:catchUpId/:resourceId/bookmark',handle(request=>{
  if(request.body!==undefined)throw new RequestContractError(400,'Unsupported request body');
  return setStudentLearningBookmark(request.user,token(request),request.params.catchUpId,request.params.resourceId,false);
}));
studentCatchUpRouter.get('/',handle(request=>listStudentCatchUps(request.user,request.query),true));
studentCatchUpRouter.get('/:catchUpId',handle(request=>getStudentCatchUp(request.user,request.params.catchUpId)));
studentCatchUpRouter.post('/:catchUpId/evidence',handle(request=>submitStudentCatchUpEvidence(request.user,token(request),request.params.catchUpId,request.body)));
