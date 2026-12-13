import React from 'react';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import FinanceWorkspaceScreen from '../screens/finance/FinanceWorkspaceScreen';
import LanguageSettingsScreen from '../components/settings/LanguageSettingsScreen';
import {settingsHeaderButton} from '../components/settings/SettingsHeaderButton';
import {useLocalization} from '../context/LocalizationContext';
export type FinanceStackParamList = {FinanceWorkspace: undefined; AppSettings: undefined};
const Stack = createNativeStackNavigator<FinanceStackParamList>();
export default function FinanceNavigator() {
  const {t} = useLocalization();
  return <Stack.Navigator initialRouteName="FinanceWorkspace" screenOptions={({navigation, route}) => ({headerRight: () => route.name === 'AppSettings' ? null : settingsHeaderButton({onPress: () => navigation.navigate('AppSettings'), label: t('settings')})})}>
    <Stack.Screen name="FinanceWorkspace" component={FinanceWorkspaceScreen} options={{title: t('financeWorkspace')}} />
    <Stack.Screen name="AppSettings" component={LanguageSettingsScreen} options={{title: t('settings')}} />
  </Stack.Navigator>;
}
