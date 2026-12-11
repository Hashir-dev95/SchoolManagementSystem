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
export type ParentStackParamList = {
  ParentWorkspace: {gateStudentId:string;gateEnrollmentId:string;gateEventId:string}|undefined;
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
  return (
    <Stack.Navigator
      id="ParentNavigator"
      initialRouteName="ParentWorkspace"
      screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.ink,
        headerTitleStyle: {
          fontFamily: typography.bodyStrong.fontFamily,
          color: colors.ink,
        },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="ParentEarlyExitRequests" component={ParentEarlyExitRequestsScreen} options={{ title: 'Early Exit Requests' }} />
      <Stack.Screen name="ParentPickupPersons" component={ParentPickupPersonsScreen} options={{ title: 'Pickup Persons' }} />
      <Stack.Screen name="ParentCustodyRecords" component={ParentCustodyRecordsScreen} options={{title: 'Custody records'}} />
      <Stack.Screen name="ParentCollectorRecords" component={ParentCollectorRecordsScreen} options={{title: 'Collector records'}} />
      <Stack.Screen name="ParentAppointments" component={ParentAppointmentsScreen} options={{title: 'PTM appointments'}} />
      <Stack.Screen name="ParentHelpdesk" component={HelpdeskTicketsScreen} options={{title:'Helpdesk & Lost and Found'}} />
      <Stack.Screen
        name="ParentLeaveApplications"
        component={ParentLeaveApplicationsScreen}
        options={{ title: 'Leave applications' }}
      />
      <Stack.Screen
        name="ParentChat"
        component={ChatWorkspaceScreen}
        options={{ title: 'Messages' }}
      />
      <Stack.Screen
        name="ParentNotifications"
        component={NotificationInboxScreen}
        options={{ title: 'Notifications' }}
      />
      <Stack.Screen
        name="ParentWorkspace"
        component={ParentWorkspaceScreen}
        options={{ title: 'Parent workspace' }}
      />
    </Stack.Navigator>
  );
}
