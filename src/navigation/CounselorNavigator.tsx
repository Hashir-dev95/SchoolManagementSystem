import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import CounselorAppointmentsScreen from '../screens/counselor/CounselorAppointmentsScreen';
import NotificationInboxScreen from '../screens/notifications/NotificationInboxScreen';

export type CounselorStackParamList = { CounselorAppointments: { appointmentId?: string } | undefined; CounselorNotifications: undefined };
const Stack = createNativeStackNavigator<CounselorStackParamList>();
export default function CounselorNavigator() {
  return <Stack.Navigator initialRouteName="CounselorAppointments"><Stack.Screen name="CounselorAppointments" component={CounselorAppointmentsScreen} options={{title: 'Counselor appointments'}} /><Stack.Screen name="CounselorNotifications" component={NotificationInboxScreen} options={{title: 'Notifications'}} /></Stack.Navigator>;
}
