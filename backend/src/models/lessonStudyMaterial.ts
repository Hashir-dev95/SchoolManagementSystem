import {Schema, model} from 'mongoose';

export const STUDY_MATERIAL_KINDS=['notes','flashcards'] as const;
const sectionSchema=new Schema({heading:{type:String,required:true,trim:true,maxlength:160},body:{type:String,required:true,trim:true,maxlength:8000}},{_id:false});
const cardSchema=new Schema({prompt:{type:String,required:true,trim:true,maxlength:1000},answer:{type:String,required:true,trim:true,maxlength:2000},sourceRef:{type:String,trim:true,maxlength:240}},{_id:false});
const contentSchema=new Schema({sections:{type:[sectionSchema],default:[]},cards:{type:[cardSchema],default:[]}},{_id:false});
const snapshotSchema=new Schema({revision:{type:Number,required:true},title:{type:String,required:true},sourceRef:{type:String,default:''},content:{type:contentSchema,required:true},submittedAt:{type:Date,required:true},submittedBy:{type:Schema.Types.ObjectId,ref:'User',required:true}},{_id:false});
const operationSchema=new Schema({id:{type:String,required:true},fingerprint:{type:String,required:true},action:{type:String,required:true},revision:{type:Number,required:true},actorId:{type:Schema.Types.ObjectId,ref:'User',required:true},at:{type:Date,required:true}},{_id:false});
const schema=new Schema({
 branchId:{type:Schema.Types.ObjectId,ref:'Branch',required:true,immutable:true},lessonPlanId:{type:Schema.Types.ObjectId,ref:'LessonPlan',required:true,immutable:true},lessonPlanRevision:{type:Number,required:true,immutable:true},teacherId:{type:Schema.Types.ObjectId,ref:'User',required:true,immutable:true},assignmentId:{type:Schema.Types.ObjectId,ref:'TeacherAssignment',required:true,immutable:true},classId:{type:Schema.Types.ObjectId,ref:'SchoolClass',required:true,immutable:true},sectionId:{type:Schema.Types.ObjectId,ref:'Section',required:true,immutable:true},subjectId:{type:Schema.Types.ObjectId,ref:'Subject',required:true,immutable:true},
 kind:{type:String,enum:STUDY_MATERIAL_KINDS,required:true,immutable:true},title:{type:String,required:true,trim:true,maxlength:160},sourceRef:{type:String,default:'',trim:true,maxlength:240},content:{type:contentSchema,required:true},status:{type:String,enum:['draft','pending_review','changes_requested','published','rejected','withdrawn'],default:'draft',required:true,index:true},revision:{type:Number,required:true,default:1,min:1},submittedRevision:Number,publishedRevision:Number,publishedSnapshot:{type:snapshotSchema},submissions:{type:[snapshotSchema],default:[]},approvalRequestId:{type:Schema.Types.ObjectId,ref:'ApprovalRequest'},supersedesId:{type:Schema.Types.ObjectId,ref:'LessonStudyMaterial',immutable:true},createOperationId:{type:String,required:true,immutable:true},createFingerprint:{type:String,required:true,immutable:true},operations:{type:[operationSchema],default:[]},
},{timestamps:true,strict:'throw',optimisticConcurrency:true});
schema.index({teacherId:1,createOperationId:1},{unique:true});
schema.index({branchId:1,lessonPlanId:1,teacherId:1,updatedAt:-1});
schema.index({branchId:1,status:1,updatedAt:-1});
schema.index({branchId:1,lessonPlanId:1,kind:1,publishedRevision:-1});
schema.pre('save',async function(){
 if(this.submissions.length>100||this.operations.length>500)throw new Error('Study material history limit exceeded');
 if(!this.isNew){
  const previous=await LessonStudyMaterial.collection.findOne({_id:this._id},{session:this.$session()??undefined});
  if(previous?.status==='published'&&(['title','sourceRef','content','publishedRevision','publishedSnapshot'].some(key=>this.isModified(key))))throw new Error('Published study material is immutable');
  const oldSubmissions=(previous?.submissions??[]) as unknown[];
  const nextSubmissions=this.submissions.map(value=>value);
  if(nextSubmissions.length<oldSubmissions.length||oldSubmissions.some((value,index)=>JSON.stringify(value)!==JSON.stringify(nextSubmissions[index])))throw new Error('Study material submissions are append only');
  const oldOperations=(previous?.operations??[]) as unknown[];
  const nextOperations=this.operations.map(value=>value);
  if(nextOperations.length<oldOperations.length||oldOperations.some((value,index)=>JSON.stringify(value)!==JSON.stringify(nextOperations[index])))throw new Error('Study material operation history is append only');
  if(previous?.publishedSnapshot&&JSON.stringify(previous.publishedSnapshot)!==JSON.stringify(this.publishedSnapshot))throw new Error('Published study snapshot is immutable');
  if(previous?.status==='withdrawn'&&this.status!=='withdrawn')throw new Error('Withdrawn study material cannot be restored');
  if(previous?.status==='rejected'&&this.status!=='rejected')throw new Error('Rejected study material cannot be restored');
 }
});
schema.pre(['updateOne','updateMany','findOneAndUpdate','replaceOne','findOneAndReplace','deleteOne','deleteMany','findOneAndDelete'],function(){throw new Error('Study material lifecycle requires a scoped document writer');});
export const LessonStudyMaterial=model('LessonStudyMaterial',schema);
export const ensureLessonStudyMaterialIndexes=()=>LessonStudyMaterial.createIndexes();
export type StudyMaterialContent={sections:{heading:string;body:string}[];cards:{prompt:string;answer:string;sourceRef?:string}[]};
export type StudyMaterialDocument=InstanceType<typeof LessonStudyMaterial>;
