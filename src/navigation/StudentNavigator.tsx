import React, { useMemo } from 'react';
import {
  createNativeStackNavigator,
  type NativeStackScreenProps,
} from '@react-navigation/native-stack';
import StudentLiveLessonsScreen from '../screens/liveLessons/StudentLiveLessonsScreen';
import LiveLessonRoomScreen from '../screens/liveLessons/LiveLessonRoomScreen';
import StudentWorkspaceScreen from '../screens/student/StudentWorkspaceScreen';
import NotificationInboxScreen from '../screens/notifications/NotificationInboxScreen';
import ChatWorkspaceScreen from '../screens/chat/ChatWorkspaceScreen';
import StudentQuizAttemptScreen from '../screens/student/StudentQuizAttemptScreen';
import StudentHomeworkScreen from '../screens/student/StudentHomeworkScreen';
import StudentCatchUpScreen, {StudentCatchUpDetailScreen} from '../screens/student/StudentCatchUpScreen';
import StudentLearningResourcesScreen from '../screens/student/StudentLearningResourcesScreen';
import HelpdeskTicketsScreen from '../screens/helpdesk/HelpdeskTicketsScreen';
import StudentStudyToolsScreen from '../screens/student/StudentStudyToolsScreen';
import StudentServicesScreen from '../screens/student/StudentServicesScreen';
import type {AssignedRead} from '../services/student/workspaceService';
import LanguageSettingsScreen from '../components/settings/LanguageSettingsScreen';
import {settingsHeaderButton} from '../components/settings/SettingsHeaderButton';
import {useLocalization} from '../context/LocalizationContext';
import {translateLabel} from '../localization/catalog';
export type StudentStackParamList = {
  StudentWorkspace: undefined;
  AppSettings: undefined;
  StudentNotifications: undefined;
  StudentChat: { conversationId?: string } | undefined;
  StudentLiveLessons: undefined;
  StudentLiveRoom: { sessionId: string };
  StudentQuizAttempt: { quiz: AssignedRead };
  StudentHomework: { homework: AssignedRead };
  StudentCatchUps: undefined;
  StudentCatchUpDetail: { catchUpId: string };
  StudentLearningResources: undefined;
  StudentHelpdesk: undefined;
  StudentStudyTools: undefined;
  StudentServices: undefined;
};
const Stack = createNativeStackNavigator<StudentStackParamList>();
function StudentLiveRoom({
  route,
}: NativeStackScreenProps<StudentStackParamList, 'StudentLiveRoom'>) {
  const target = useMemo(
    () => ({ kind: 'student' as const, sessionId: route.params.sessionId }),
    [route.params.sessionId],
  );
  return <LiveLessonRoomScreen target={target} />;
}
export default function StudentNavigator() {
  const {t, language} = useLocalization();
  return (
    <Stack.Navigator initialRouteName="StudentWorkspace" screenOptions={({navigation, route}) => ({headerRight: () => route.name === 'AppSettings' ? null : settingsHeaderButton({onPress: () => navigation.navigate('AppSettings'), label: t('settings')})})}>
      <Stack.Screen
        name="StudentChat"
        component={ChatWorkspaceScreen}
        options={{ title: t('messages') }}
      />
      <Stack.Screen
        name="StudentNotifications"
        component={NotificationInboxScreen}
        options={{ title: t('notifications') }}
      />
      <Stack.Screen
        name="StudentWorkspace"
        component={StudentWorkspaceScreen}
        options={{ title: t('studentWorkspace') }}
      />
      <Stack.Screen
        name="StudentLiveLessons"
        component={StudentLiveLessonsScreen}
        options={{ title: translateLabel(language, "Live lessons") }}
      />
      <Stack.Screen
        name="StudentLiveRoom"
        component={StudentLiveRoom}
        getId={({ params }) => params.sessionId}
        options={{ title: translateLabel(language, "Live lesson") }}
      />
      <Stack.Screen
        name="StudentQuizAttempt"
        component={StudentQuizAttemptScreen}
        options={{ title: translateLabel(language, "Quiz attempt") }}
      />
      <Stack.Screen name="StudentHomework" component={StudentHomeworkScreen} options={{title:translateLabel(language, "Homework")}} />
      <Stack.Screen name="StudentCatchUps" component={StudentCatchUpScreen} options={{title:translateLabel(language, "Catch-up activities")}} />
      <Stack.Screen name="StudentCatchUpDetail" component={StudentCatchUpDetailScreen} options={{title:translateLabel(language, "Catch-up activity")}} />
      <Stack.Screen name="StudentLearningResources" component={StudentLearningResourcesScreen} options={{title:translateLabel(language, "Learning resources")}} />
      <Stack.Screen name="StudentHelpdesk" component={HelpdeskTicketsScreen} options={{title:translateLabel(language, "Helpdesk & Lost and Found")}} />
      <Stack.Screen name="StudentStudyTools" component={StudentStudyToolsScreen} options={{title:translateLabel(language, "Study tools")}} />
      <Stack.Screen name="StudentServices" component={StudentServicesScreen} options={{title:translateLabel(language, "Library, clubs and services")}} />
      <Stack.Screen name="AppSettings" component={LanguageSettingsScreen} options={{title:t('settings')}} />
    </Stack.Navigator>
  );
}
