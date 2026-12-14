import React from 'react';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import GateFoundationScreen from '../screens/gate/GateFoundationScreen';
import LanguageSettingsScreen from '../components/settings/LanguageSettingsScreen';
import {settingsHeaderButton} from '../components/settings/SettingsHeaderButton';
import {useLocalization} from '../context/LocalizationContext';
import {translateLabel} from '../localization/catalog';

export type GateStaffStackParamList = {
  GateFoundation: undefined;
  AppSettings: undefined;
};

const Stack = createNativeStackNavigator<GateStaffStackParamList>();

/** Authenticated Gate Staff only; registers observation and preference screens. */
export default function GateStaffNavigator() {
  const {t, language} = useLocalization();
  return <Stack.Navigator initialRouteName="GateFoundation" screenOptions={({navigation, route}) => ({
    headerRight: () => route.name === 'AppSettings' ? null : settingsHeaderButton({onPress: () => navigation.navigate('AppSettings'), label: t('settings')}),
  })}>
    <Stack.Screen name="GateFoundation" component={GateFoundationScreen} options={{title: translateLabel(language, "Gate Staff")}} />
    <Stack.Screen name="AppSettings" component={LanguageSettingsScreen} options={{title: t('settings')}} />
  </Stack.Navigator>;
}
