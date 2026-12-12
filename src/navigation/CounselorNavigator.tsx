import React from 'react';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import CounselorAppointmentsScreen from '../screens/counselor/CounselorAppointmentsScreen';
import NotificationInboxScreen from '../screens/notifications/NotificationInboxScreen';
import LanguageSettingsScreen from '../components/settings/LanguageSettingsScreen';
import {SettingsHeaderButton} from '../components/settings/SettingsHeaderButton';
import {useLocalization} from '../context/LocalizationContext';
export type CounselorStackParamList = {CounselorAppointments: {appointmentId?: string} | undefined; CounselorNotifications: undefined; AppSettings: undefined};
const Stack = createNativeStackNavigator<CounselorStackParamList>();
export default function CounselorNavigator() {
  const {t} = useLocalization();
  return <Stack.Navigator initialRouteName="CounselorAppointments" screenOptions={{headerRight: SettingsHeaderButton}}>
    <Stack.Screen name="CounselorAppointments" component={CounselorAppointmentsScreen} options={{title: t('counselorWorkspace')}} />
    <Stack.Screen name="CounselorNotifications" component={NotificationInboxScreen} options={{title: 'Notifications'}} />
    <Stack.Screen name="AppSettings" component={LanguageSettingsScreen} options={{title: t('settings')}} />
  </Stack.Navigator>;
}
