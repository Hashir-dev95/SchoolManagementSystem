import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import ParentWorkspaceScreen from '../screens/parent/ParentWorkspaceScreen';
import ParentLeaveApplicationsScreen from '../screens/parent/ParentLeaveApplicationsScreen';
import ParentPickupPersonsScreen from '../screens/parent/ParentPickupPersonsScreen';
import ParentEarlyExitRequestsScreen from '../screens/parent/ParentEarlyExitRequestsScreen';
import NotificationInboxScreen from '../screens/notifications/NotificationInboxScreen';
import ChatWorkspaceScreen from '../screens/chat/ChatWorkspaceScreen';
import ParentCustodyRecordsScreen from '../screens/parent/ParentCustodyRecordsScreen';
import ParentCollectorRecordsScreen from '../screens/parent/ParentCollectorRecordsScreen';
import ParentAppointmentsScreen from '../screens/parent/ParentAppointmentsScreen';
import HelpdeskTicketsScreen from '../screens/helpdesk/HelpdeskTicketsScreen';
import { colors, typography } from '../theme/hiraDashboard';
import LanguageSettingsScreen from '../components/settings/LanguageSettingsScreen';
import {settingsHeaderButton} from '../components/settings/SettingsHeaderButton';
import {useLocalization} from '../context/LocalizationContext';
import {translateLabel} from '../localization/catalog';
export type ParentStackParamList = {
  ParentWorkspace: {gateStudentId:string;gateEnrollmentId:string;gateEventId:string}|undefined;
  AppSettings: undefined;
  ParentLeaveApplications: {applicationId:string;studentId:string;enrollmentId:string}|undefined;
  ParentAppointments: { studentId?: string; appointmentId?: string } | undefined;
  ParentPickupPersons: undefined;
  ParentEarlyExitRequests: undefined;
  ParentCustodyRecords: {recordId?: string; scopeId?: string; enrollmentId?: string} | undefined;
  ParentCollectorRecords: {recordId?: string; scopeId?: string; enrollmentId?: string} | undefined;
  ParentNotifications: undefined;
  ParentChat: { conversationId?: string } | undefined;
  ParentHelpdesk: {studentId:string;enrollmentId:string};
};
const Stack = createNativeStackNavigator<ParentStackParamList>();
export default function ParentNavigator() {
  const {t, language} = useLocalization();
  return (
    <Stack.Navigator
      id="ParentNavigator"
      initialRouteName="ParentWorkspace"
      screenOptions={({navigation, route}) => ({
        headerRight: () => route.name === 'AppSettings' ? null : settingsHeaderButton({onPress: () => navigation.navigate('AppSettings'), label: t('settings')}),
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.ink,
        headerTitleStyle: {
          fontFamily: typography.bodyStrong.fontFamily,
          color: colors.ink,
        },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      })}
    >
      <Stack.Screen name="ParentEarlyExitRequests" component={ParentEarlyExitRequestsScreen} options={{ title: translateLabel(language, "Early Exit Requests") }} />
      <Stack.Screen name="ParentPickupPersons" component={ParentPickupPersonsScreen} options={{ title: translateLabel(language, "Pickup Persons") }} />
      <Stack.Screen name="ParentCustodyRecords" component={ParentCustodyRecordsScreen} options={{title: translateLabel(language, "Custody records")}} />
      <Stack.Screen name="ParentCollectorRecords" component={ParentCollectorRecordsScreen} options={{title: translateLabel(language, "Collector records")}} />
      <Stack.Screen name="ParentAppointments" component={ParentAppointmentsScreen} options={{title: translateLabel(language, "PTM appointments")}} />
      <Stack.Screen name="ParentHelpdesk" component={HelpdeskTicketsScreen} options={{title:translateLabel(language, "Helpdesk & Lost and Found")}} />
      <Stack.Screen
        name="ParentLeaveApplications"
        component={ParentLeaveApplicationsScreen}
        options={{ title: translateLabel(language, "Leave applications") }}
      />
      <Stack.Screen
        name="ParentChat"
        component={ChatWorkspaceScreen}
        options={{ title: t('messages') }}
      />
      <Stack.Screen
        name="ParentNotifications"
        component={NotificationInboxScreen}
        options={{ title: t('notifications') }}
      />
      <Stack.Screen
        name="ParentWorkspace"
        component={ParentWorkspaceScreen}
        options={{ title: t('parentWorkspace') }}
      />
      <Stack.Screen name="AppSettings" component={LanguageSettingsScreen} options={{title: t('settings')}} />
    </Stack.Navigator>
  );
}
