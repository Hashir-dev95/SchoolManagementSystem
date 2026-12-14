import TeacherSelfServiceScreen from '../screens/teacher/TeacherSelfServiceScreen';
import TeacherLessonResourcesScreen from '../screens/teacher/TeacherLessonResourcesScreen';
import TeacherLiveLessonScreen from '../screens/liveLessons/TeacherLiveLessonScreen';
import TeacherAttendanceReviewScreen from '../screens/teacher/TeacherAttendanceReviewScreen';
import TeacherAcademicScreen from '../screens/teacher/TeacherAcademicScreen';
import TeacherLessonScreen from '../screens/teacher/TeacherLessonScreen';
import TeacherDeliveryScreen from '../screens/teacher/TeacherDeliveryScreen';
import TeacherOccurrenceLessonsScreen from '../screens/teacher/TeacherOccurrenceLessonsScreen';
import TeacherHomeworkScreen from '../screens/teacher/TeacherHomeworkScreen';
import TeacherQuizScreen from '../screens/teacher/TeacherQuizScreen';
import type { LessonPlan } from '../services/teacher/academicService';
import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { TeacherTupleIds } from '../services/teacher/teacherService';
import TeacherWorkspaceScreen from '../screens/teacher/TeacherWorkspaceScreen';
import TeacherRosterScreen from '../screens/teacher/TeacherRosterScreen';
import TeacherTimetableScreen from '../screens/teacher/TeacherTimetableScreen';
import TeacherPeriodScreen from '../screens/teacher/TeacherPeriodScreen';
import TeacherAttendanceQueueScreen from '../screens/teacher/TeacherAttendanceQueueScreen';
import TeacherAttendanceScreen from '../screens/teacher/TeacherAttendanceScreen';
import TeacherNoticeScreen from '../screens/teacher/TeacherNoticeScreen';
import TeacherWorkScreen from '../screens/teacher/TeacherWorkScreen';
import TeacherReviewQueueScreen from '../screens/teacher/TeacherReviewQueueScreen';
import TeacherReviewScreen from '../screens/teacher/TeacherReviewScreen';
import type { ReviewTargetType } from '../services/teacher/academicReviewService';
import TeacherCatchUpQueueScreen from '../screens/teacher/TeacherCatchUpQueueScreen';
import TeacherCatchUpScreen from '../screens/teacher/TeacherCatchUpScreen';
import TeacherMarksScreen from '../screens/teacher/TeacherMarksScreen';
import TeacherNotificationsScreen from '../screens/teacher/TeacherNotificationsScreen';
import ChatWorkspaceScreen from '../screens/chat/ChatWorkspaceScreen';
import HelpdeskStaffScreen from '../screens/helpdesk/HelpdeskStaffScreen';
import TeacherStudyMaterialsScreen from '../screens/teacher/TeacherStudyMaterialsScreen';
import TeacherSupportTasksScreen from '../screens/teacher/TeacherSupportTasksScreen';
import LanguageSettingsScreen from '../components/settings/LanguageSettingsScreen';
import {settingsHeaderButton} from '../components/settings/SettingsHeaderButton';
import {useLocalization} from '../context/LocalizationContext';
import {translateLabel} from '../localization/catalog';

export type TeacherStackParamList = {
  TeacherLessonResources: {lessonPlanId:string};
  TeacherStudyMaterials: {lessonPlanId:string};
  TeacherLiveLesson: { periodId: string; date: string };
  TeacherSelfService: { appointmentId?: string } | undefined;
  TeacherAcademic: TeacherTupleIds;
  TeacherDelivery: { lessonPlanId: string };
  TeacherOccurrenceLessons: { periodId: string; date: string };
  TeacherHomework: { lessonPlanId: string };
  TeacherQuiz: { lessonPlanId: string };
  TeacherLesson: TeacherTupleIds & {
    lesson?: LessonPlan;
    occurrence?: LessonPlan['occurrence'];
  };
  TeacherWorkspace: undefined;
  AppSettings: undefined;
  TeacherAttendanceReview: { sessionId: string; studentId: string };
  TeacherNotice: { noticeId?: string };
  TeacherWork: { workId: string };
  TeacherReviewQueue: undefined;
  TeacherReview: { targetType: ReviewTargetType; evidenceId: string };
  TeacherCatchUpQueue: undefined;
  TeacherCatchUp: { catchUpId: string };
  TeacherMarks: TeacherTupleIds;
  TeacherNotifications: undefined;
  TeacherChat: { conversationId?: string } | undefined;
  TeacherRoster: TeacherTupleIds;
  TeacherTimetable: undefined;
  TeacherPeriod: { periodId: string; date: string };
  TeacherAttendanceQueue: undefined;
  TeacherAttendance: { periodId: string; date: string };
  TeacherHelpdesk: undefined;
  TeacherSupportTasks: undefined;
};
const Stack = createNativeStackNavigator<TeacherStackParamList>();

export default function TeacherNavigator() {
  const {t, language} = useLocalization();
  return (
    <Stack.Navigator id="TeacherNavigator" initialRouteName="TeacherWorkspace" screenOptions={({navigation, route}) => ({headerRight: () => route.name === 'AppSettings' ? null : settingsHeaderButton({onPress: () => navigation.navigate('AppSettings'), label: t('settings')})})}>
      <Stack.Screen name="TeacherLessonResources" component={TeacherLessonResourcesScreen} options={{title:translateLabel(language, "Lesson resources")}}/>
      <Stack.Screen name="TeacherStudyMaterials" component={TeacherStudyMaterialsScreen} options={{title:translateLabel(language, "Lesson study materials")}}/>
      <Stack.Screen name="TeacherHelpdesk" component={HelpdeskStaffScreen} options={{title:translateLabel(language, "Assigned Helpdesk")}} />
      <Stack.Screen name="TeacherSupportTasks" component={TeacherSupportTasksScreen} options={{title:translateLabel(language, "Assigned school tasks")}} />
      <Stack.Screen
        name="TeacherLiveLesson"
        component={TeacherLiveLessonScreen}
        getId={({ params }) => params.periodId + '/' + params.date}
        options={{ title: translateLabel(language, "Live lesson") }}
      />
      <Stack.Screen
        name="TeacherDelivery"
        component={TeacherDeliveryScreen}
        options={{ title: translateLabel(language, "Lesson delivery") }}
      />
      <Stack.Screen
        name="TeacherOccurrenceLessons"
        component={TeacherOccurrenceLessonsScreen}
        options={{ title: translateLabel(language, "Occurrence lessons") }}
      />
      <Stack.Screen
        name="TeacherHomework"
        component={TeacherHomeworkScreen}
        options={{ title: translateLabel(language, "Homework") }}
      />
      <Stack.Screen
        name="TeacherQuiz"
        component={TeacherQuizScreen}
        options={{ title: translateLabel(language, "Quiz") }}
      />
      <Stack.Screen
        name="TeacherAcademic"
        component={TeacherAcademicScreen}
        options={{ title: translateLabel(language, "Class academics") }}
      />
      <Stack.Screen
        name="TeacherLesson"
        component={TeacherLessonScreen}
        options={{ title: translateLabel(language, "Lesson Plan") }}
      />
      <Stack.Screen
        name="TeacherWorkspace"
        component={TeacherWorkspaceScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="TeacherRoster"
        component={TeacherRosterScreen}
        options={{ title: translateLabel(language, "Assigned roster") }}
      />
      <Stack.Screen
        name="TeacherTimetable"
        component={TeacherTimetableScreen}
        options={{ title: translateLabel(language, "Timetable") }}
      />
      <Stack.Screen
        name="TeacherPeriod"
        component={TeacherPeriodScreen}
        options={{ title: translateLabel(language, "Period detail") }}
      />
      <Stack.Screen
        name="TeacherAttendanceQueue"
        component={TeacherAttendanceQueueScreen}
        options={{ title: translateLabel(language, "Attendance pending") }}
      />
      <Stack.Screen
        name="TeacherAttendance"
        component={TeacherAttendanceScreen}
        options={{ title: translateLabel(language, "Period attendance") }}
      />
      <Stack.Screen
        name="TeacherAttendanceReview"
        component={TeacherAttendanceReviewScreen}
        options={{ title: translateLabel(language, "Attendance review") }}
      />
      <Stack.Screen
        name="TeacherNotice"
        component={TeacherNoticeScreen}
        options={{ title: translateLabel(language, "Notice") }}
      />
      <Stack.Screen
        name="TeacherWork"
        component={TeacherWorkScreen}
        options={{ title: translateLabel(language, "Assigned work") }}
      />
      <Stack.Screen
        name="TeacherReviewQueue"
        component={TeacherReviewQueueScreen}
        options={{ title: translateLabel(language, "Submissions & review") }}
      />
      <Stack.Screen
        name="TeacherReview"
        component={TeacherReviewScreen}
        options={{ title: translateLabel(language, "Review learner evidence") }}
      />
      <Stack.Screen
        name="TeacherCatchUpQueue"
        component={TeacherCatchUpQueueScreen}
        options={{ title: translateLabel(language, "Catch-up") }}
      />
      <Stack.Screen
        name="TeacherCatchUp"
        component={TeacherCatchUpScreen}
        options={{ title: translateLabel(language, "Catch-up detail") }}
      />
      <Stack.Screen
        name="TeacherMarks"
        component={TeacherMarksScreen}
        options={{ title: translateLabel(language, "Assessments & marks") }}
      />
      <Stack.Screen
        name="TeacherNotifications"
        component={TeacherNotificationsScreen}
        options={{ title: t('notifications') }}
      />
      <Stack.Screen
        name="TeacherChat"
        component={ChatWorkspaceScreen}
        options={{ title: t('messages') }}
      />
      <Stack.Screen name="AppSettings" component={LanguageSettingsScreen} options={{title: t('settings')}} />
      <Stack.Screen
        name="TeacherSelfService"
        component={TeacherSelfServiceScreen}
        options={{ title: translateLabel(language, "Staff Self-Service") }}
      />
    </Stack.Navigator>
  );
}
