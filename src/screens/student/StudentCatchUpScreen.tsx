import React,{useCallback,useEffect,useRef,useState}from'react';
import{StyleSheet,Text,TextInput,View}from'react-native';


import type{NativeStackScreenProps}from'@react-navigation/native-stack';
import{useNavigation}from'@react-navigation/native';
import type{NativeStackNavigationProp}from'@react-navigation/native-stack';
import{useAuth}from'../../context/AuthContext';
import{ApiError}from'../../services/api/apiClient';
import{studentCatchUpService,type CatchUpActivity,type CatchUpPage}from'../../services/student/catchUpService';
import type{StudentStackParamList}from'../../navigation/StudentNavigator';
import{Button,DashboardShell,DashboardStateCard,SectionCard}from'../../components/hiraDashboard';
import{colors,spacing,typography}from'../../theme/hiraDashboard';

type DetailProps=NativeStackScreenProps<StudentStackParamList,'StudentCatchUpDetail'>;
export default function StudentCatchUpScreen(){
 const{user,accessToken}=useAuth();if(!user||!accessToken||user.role!=='student')return null;
 return <CatchUpList key={`${user.id}:${accessToken}`} token={accessToken}/>;
}
function CatchUpList({token}:{token:string}){
 const navigation=useNavigation<NativeStackNavigationProp<StudentStackParamList>>(),[items,setItems]=useState<CatchUpActivity[]>([]),[cursor,setCursor]=useState<string|null>(null),[loading,setLoading]=useState(true),[loadingMore,setLoadingMore]=useState(false),[error,setError]=useState<string|null>(null),[attempt,setAttempt]=useState(0),seq=useRef(0),active=useRef(true);
 useEffect(()=>{active.current=true;return()=>{active.current=false;seq.current+=1}},[]);
 const load=useCallback(async(reset:boolean)=>{const n=++seq.current;if(reset){setLoading(true);setItems([]);setCursor(null)}else setLoadingMore(true);setError(null);try{const page:CatchUpPage=await studentCatchUpService.list(token,50,reset?undefined:cursor??undefined);if(!active.current||n!==seq.current)return;setItems(v=>reset?[...page.items]:[...v,...page.items]);setCursor(page.nextCursor)}catch(failure){if(active.current&&n===seq.current)setError(failure instanceof ApiError&&failure.status===401?'Session unavailable. Sign in again.':'Catch-up activities are unavailable. Please retry.')}finally{if(active.current&&n===seq.current){setLoading(false);setLoadingMore(false)}}},[token,cursor]);
 const loadRef=useRef(load);loadRef.current=load;
 useEffect(()=>{loadRef.current(true).catch(()=>undefined)},[attempt,token]);
 return <DashboardShell><Text style={styles.note}>Catch-up activities support learning after an eligible absence. They never change attendance.</Text><DashboardStateCard loading={loading} error={error} onRetry={async()=>setAttempt(v=>v+1)}/>{!loading&&!error&&!items.length?<Text style={styles.text}>No catch-up activities are available.</Text>:items.map(item=><SectionCard key={item.catchUpId} title={`${item.academic.subjectId} · ${item.absence.occurrenceDate}`}><Text style={styles.text}>Status: {item.status.replaceAll('_',' ')}</Text><Text style={styles.note}>Original attendance: {item.absence.originalStatus}. Attendance remains separate.</Text><Button title="Open activity" onPress={()=>navigation.navigate('StudentCatchUpDetail',{catchUpId:item.catchUpId})}/></SectionCard>)}{cursor?<Button title={loadingMore?'Loading…':'Load more activities'} disabled={loadingMore} onPress={()=>{load(false).catch(()=>undefined)}}/>:null}</DashboardShell>;
}

export function StudentCatchUpDetailScreen({route}:DetailProps){
 const{user,accessToken}=useAuth();if(!user||!accessToken||user.role!=='student')return null;
 return <CatchUpDetail key={`${user.id}:${accessToken}:${route.params?.catchUpId}`} token={accessToken} id={route.params?.catchUpId??''}/>;
}
function CatchUpDetail({token,id}:{token:string;id:string}){
 const[activity,setActivity]=useState<CatchUpActivity|null>(null),[draft,setDraft]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null),[notice,setNotice]=useState<string|null>(null),[attempt,setAttempt]=useState(0);const active=useRef(true),seq=useRef(0),busyRef=useRef(false),pending=useRef<{content:string;id:string}|null>(null);
 useEffect(()=>{active.current=true;return()=>{active.current=false;seq.current+=1}},[]);
 useEffect(()=>{const n=++seq.current;setLoading(true);setError(null);studentCatchUpService.detail(token,id).then(value=>{if(active.current&&n===seq.current)setActivity(value)}).catch(failure=>{if(active.current&&n===seq.current)setError(failure instanceof ApiError&&failure.status===404?'This activity is no longer available.':'Could not load this activity. Please retry.')}).finally(()=>{if(active.current&&n===seq.current)setLoading(false)})},[token,id,attempt]);
 const submit=async()=>{if(!activity||busyRef.current||!draft.trim())return;busyRef.current=true;setBusy(true);const content=draft.trim();if(!pending.current||pending.current.content!==content)pending.current={content,id:`catchup_${Date.now()}_${Math.random().toString(36).slice(2,12)}`};try{const result=await studentCatchUpService.submitEvidence(token,id,content,pending.current.id);if(active.current){setActivity(result);pending.current=null;setDraft('');setNotice('Your work was submitted for Teacher review. Attendance is unchanged.')}}catch(failure){if(active.current){setError(failure instanceof ApiError&&failure.status===409?'The activity changed or no longer accepts work. Refresh and review its current status.':'Submission was not confirmed. Your text is retained; retry the same text to repeat safely.');if(failure instanceof ApiError&&failure.status===409)setAttempt(v=>v+1)}}finally{busyRef.current=false;if(active.current)setBusy(false)}};
 const accepts=activity&&['pending','in_progress','extended'].includes(activity.status);
 return <DashboardShell keyboardShouldPersistTaps="handled"><DashboardStateCard loading={loading} error={error} onRetry={async()=>setAttempt(v=>v+1)}/>{activity?<><SectionCard title="Catch-up activity" localizeTitle><Text style={styles.text}>Status: {activity.status.replaceAll('_',' ')}</Text><Text style={styles.text}>Due {activity.dueAt} · assigned {activity.assignedAt}</Text><Text style={styles.note}>Original {activity.absence.originalStatus}; current source {activity.absence.effectiveStatus}. Attendance remains unchanged.</Text>{activity.lesson?activity.lesson.topics.map(topic=><Text key={topic.topicId} style={styles.text}>{topic.title}</Text>):<Text style={styles.note}>Lesson material is not available for this activity.</Text>}{!['stale','cancelled'].includes(activity.status)?activity.resources.map(resource=><Text key={resource.resourceId} style={styles.text}>{resource.label}: {resource.value}</Text>):<Text style={styles.note}>This activity is no longer current; its materials are unavailable.</Text>}{activity.progress.linkedWork.map(work=><View key={`${work.workType}:${work.workId}`}><Text style={styles.note}>{work.workType} · {work.state.replaceAll('_',' ')}</Text>{work.releasedReview?<Text style={styles.text}>Released Teacher feedback: {work.releasedReview.feedback}</Text>:null}</View>)}</SectionCard>
 {activity.evidence.length?<SectionCard title="Submitted work"><Text style={styles.text}>Revision {activity.evidence.at(-1)?.revision} · {activity.evidence.at(-1)?.submittedAt}</Text><Text style={styles.text}>{activity.evidence.at(-1)?.content}</Text></SectionCard>:null}{accepts?<SectionCard title="Submit catch-up work"><TextInput accessibilityLabel="Catch-up work" multiline value={draft} onChangeText={setDraft} maxLength={12000} style={styles.input}/><Button title={busy?'Submitting…':'Submit for Teacher review'} disabled={busy||!draft.trim()} onPress={()=>{submit().catch(()=>undefined)}}/></SectionCard>:null}{notice?<Text accessibilityRole="alert" style={styles.note}>{notice}</Text>:null}</>:null}</DashboardShell>;
}
const styles=StyleSheet.create({text:{...typography.body,color:colors.ink,marginBottom:spacing.sm},note:{...typography.small,color:colors.muted,marginBottom:spacing.md},input:{minHeight:120,borderColor:colors.border,borderWidth:1,borderRadius:12,padding:12,color:colors.ink,textAlignVertical:'top',marginVertical:spacing.md}});
