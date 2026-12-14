import React from 'react';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import CounselorAppointmentsScreen from '../screens/counselor/CounselorAppointmentsScreen';
import NotificationInboxScreen from '../screens/notifications/NotificationInboxScreen';
import LanguageSettingsScreen from '../components/settings/LanguageSettingsScreen';
import {settingsHeaderButton} from '../components/settings/SettingsHeaderButton';
import {useLocalization} from '../context/LocalizationContext';
import {translateLabel} from '../localization/catalog';
export type CounselorStackParamList = {CounselorAppointments: {appointmentId?: string} | undefined; CounselorNotifications: undefined; AppSettings: undefined};
const Stack = createNativeStackNavigator<CounselorStackParamList>();
export default function CounselorNavigator() {
  const {t, language} = useLocalization();
  return <Stack.Navigator initialRouteName="CounselorAppointments" screenOptions={({navigation, route}) => ({headerRight: () => route.name === 'AppSettings' ? null : settingsHeaderButton({onPress: () => navigation.navigate('AppSettings'), label: t('settings')})})}>
    <Stack.Screen name="CounselorAppointments" component={CounselorAppointmentsScreen} options={{title: t('counselorWorkspace')}} />
    <Stack.Screen name="CounselorNotifications" component={NotificationInboxScreen} options={{title: translateLabel(language, "Notifications")}} />
    <Stack.Screen name="AppSettings" component={LanguageSettingsScreen} options={{title: t('settings')}} />
  </Stack.Navigator>;
}
