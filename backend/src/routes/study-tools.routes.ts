import {Router,type Response} from 'express';
import {authenticateToken,type AuthenticatedRequest} from '../middleware/auth.middleware';
import {requireRole} from '../middleware/rbac.middleware';
import {RequestContractError} from '../utils/request-validation';
import {ApprovalAccessError} from '../services/approval-authority.policy';
import {createStudyMaterial,decideStudyMaterialReview,deleteStudentNote,getStudyMaterial,getTeacherStudyMaterial,listRevisionTasks,listStudyMaterialReviews,listStudentNotes,listStudyMaterials,listTeacherStudyMaterials,mutateRevisionTask,setStudyMaterialBookmark,submitStudyMaterial,updateStudyMaterial,withdrawStudyMaterial,writeStudentNote} from '../services/study-tools.service';

const token=(request:AuthenticatedRequest)=>request.headers.authorization!.slice(7);
const handle=(action:(request:AuthenticatedRequest)=>Promise<unknown>,allowQuery=false)=>async(request:AuthenticatedRequest,response:Response)=>{
  try{
    if((!allowQuery&&Object.keys(request.query).length>0)||request.method==='GET'&&request.body!==undefined)throw new RequestContractError(400,'Unsupported study-tools fields');
    response.setHeader('Cache-Control','no-store');
    response.json({success:true,data:await action(request)});
  }catch(error){
    const status=error instanceof RequestContractError||error instanceof ApprovalAccessError?error.status:500;
    response.status(status).json({success:false,message:status>=500?'Study tools are unavailable':error instanceof Error?error.message:'Invalid study-tools request'});
  }
};

export const studentStudyToolsRouter=Router();
studentStudyToolsRouter.use(authenticateToken,requireRole('student'));
studentStudyToolsRouter.get('/materials',handle(request=>listStudyMaterials(request.user,token(request),request.query as Record<string,unknown>),true));
studentStudyToolsRouter.get('/materials/:materialId/:revision',handle(request=>getStudyMaterial(request.user,token(request),request.params.materialId,request.params.revision)));
studentStudyToolsRouter.post('/materials/:materialId/:revision/bookmark',handle(request=>setStudyMaterialBookmark(request.user,token(request),request.params.materialId,request.params.revision,true)));
studentStudyToolsRouter.delete('/materials/:materialId/:revision/bookmark',handle(request=>setStudyMaterialBookmark(request.user,token(request),request.params.materialId,request.params.revision,false)));
studentStudyToolsRouter.get('/notes',handle(request=>listStudentNotes(request.user,token(request))));
studentStudyToolsRouter.post('/notes',handle(request=>writeStudentNote(request.user,token(request),request.body)));
studentStudyToolsRouter.patch('/notes/:noteId',handle(request=>writeStudentNote(request.user,token(request),request.body,request.params.noteId)));
studentStudyToolsRouter.delete('/notes/:noteId',handle(request=>deleteStudentNote(request.user,token(request),request.params.noteId)));
studentStudyToolsRouter.get('/planner',handle(request=>listRevisionTasks(request.user,token(request),request.query),true));
studentStudyToolsRouter.post('/planner',handle(request=>mutateRevisionTask(request.user,token(request),'create',undefined,request.body)));
studentStudyToolsRouter.patch('/planner/:taskId',handle(request=>mutateRevisionTask(request.user,token(request),'update',request.params.taskId,request.body)));
studentStudyToolsRouter.post('/planner/:taskId/:action',handle(request=>{
  const action=request.params.action;
  if(action!=='complete'&&action!=='reopen')throw new RequestContractError(404,'Study task is unavailable');
  return mutateRevisionTask(request.user,token(request),action,request.params.taskId,request.body);
}));
studentStudyToolsRouter.delete('/planner/:taskId',handle(request=>mutateRevisionTask(request.user,token(request),'delete',request.params.taskId,request.body)));

export const teacherStudyMaterialsRouter=Router();
teacherStudyMaterialsRouter.use(authenticateToken,requireRole('teacher'));
teacherStudyMaterialsRouter.get('/lessons/:lessonId',handle(request=>listTeacherStudyMaterials(request.user,request.params.lessonId)));
teacherStudyMaterialsRouter.get('/:materialId',handle(request=>getTeacherStudyMaterial(request.user,request.params.materialId)));
teacherStudyMaterialsRouter.post('/lessons/:lessonId',handle(request=>createStudyMaterial(request.user,token(request),request.params.lessonId,request.body)));
teacherStudyMaterialsRouter.patch('/:materialId',handle(request=>updateStudyMaterial(request.user,token(request),request.params.materialId,request.body)));
teacherStudyMaterialsRouter.post('/:materialId/submit',handle(request=>submitStudyMaterial(request.user,token(request),request.params.materialId,request.body)));
teacherStudyMaterialsRouter.post('/:materialId/withdraw',handle(request=>withdrawStudyMaterial(request.user,token(request),request.params.materialId,request.body)));

export const principalStudyMaterialReviewsRouter=Router();
principalStudyMaterialReviewsRouter.use(authenticateToken,requireRole('principal'));
principalStudyMaterialReviewsRouter.get('/',handle(request=>listStudyMaterialReviews(request.user)));
principalStudyMaterialReviewsRouter.patch('/:approvalId',handle(request=>decideStudyMaterialReview(request.user,token(request),request.params.approvalId,request.body)));
