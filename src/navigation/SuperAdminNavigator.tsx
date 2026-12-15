import RoomsScreen from '../screens/admin/RoomsScreen';
import React from 'react';
import TimetableAdminScreen from '../screens/admin/TimetableAdminScreen';
import AcademicSetupScreen from '../screens/admin/AcademicSetupScreen';
import TeacherAssignmentAdminScreen from '../screens/admin/TeacherAssignmentAdminScreen';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import SuperAdminDashboardScreen from '../screens/superAdmin/SuperAdminDashboardScreen';
import SuperAdminBranchDetailsScreen from '../screens/superAdmin/SuperAdminBranchDetailsScreen';
import CreatePrincipalScreen from '../screens/superAdmin/CreatePrincipalScreen';
import PrincipalDirectoryScreen from '../screens/superAdmin/PrincipalDirectoryScreen';
import CreateTeacherScreen from '../screens/superAdmin/CreateTeacherScreen';
import CreateCounselorScreen from '../screens/superAdmin/CreateCounselorScreen';
import AccountProvisioningScreen from '../screens/superAdmin/AccountProvisioningScreen';
import SuperAdminSettingsScreen from '../screens/superAdmin/SuperAdminSettingsScreen';
import VerifierManagementScreen from '../screens/superAdmin/VerifierManagementScreen';
import CustodyPolicyManagementScreen from '../screens/superAdmin/CustodyPolicyManagementScreen';
import EarlyExitPolicyManagementScreen from '../screens/superAdmin/EarlyExitPolicyManagementScreen';
import Hfin1PayrollScreen from '../screens/finance/Hfin1PayrollScreen';
import LanguageSettingsScreen from '../components/settings/LanguageSettingsScreen';
import {useLocalization} from '../context/LocalizationContext';
import {translateLabel} from '../localization/catalog';
export type SuperAdminStackParamList = {
  Rooms: undefined;
  TimetableAdmin: undefined;
  AcademicSetup: undefined;
  AssignTeacher: {teacherId?: string} | undefined;
  SuperAdminDashboard: undefined;
  SuperAdminSettings: undefined;
  AppSettings: undefined;
  CreatePrincipal: undefined;
  PrincipalDirectory: undefined;
  CreateTeacher: undefined;
  CreateCounselor: undefined;
  AccountProvisioning: {role: 'parent' | 'finance'};
  SuperAdminBranchDetails: { branchId: string };
  VerifierManagement: undefined;
  CustodyPolicyManagement: undefined;
  EarlyExitPolicyManagement: undefined;
  Hfin1Payroll: {branchId: string};
};

const Stack = createNativeStackNavigator<SuperAdminStackParamList>();

const SuperAdminNavigator = () => {
  const {t, language} = useLocalization();
  return (
    <Stack.Navigator initialRouteName="SuperAdminDashboard">
      <Stack.Screen name="Rooms" component={RoomsScreen} options={{headerShown: true, title: translateLabel(language, "Rooms"), headerStyle: {backgroundColor: '#fbf9f4'}, headerTintColor: '#23595a', headerShadowVisible: false}} />
      <Stack.Screen name="TimetableAdmin" component={TimetableAdminScreen} options={{title: translateLabel(language, "Timetable Scheduling")}} />
      <Stack.Screen name="AcademicSetup" component={AcademicSetupScreen} options={{title: translateLabel(language, "Academic Setup"), headerStyle: {backgroundColor: '#fbf9f4'}, headerTintColor: '#23595a', headerShadowVisible: false}} />
      <Stack.Screen name="CreateTeacher" component={CreateTeacherScreen}
        options={{title: translateLabel(language, "Create Teacher"), headerStyle: {backgroundColor: '#fbf9f4'},
          headerTintColor: '#23595a', headerShadowVisible: false}} />
      <Stack.Screen name="CreateCounselor" component={CreateCounselorScreen} options={{title: translateLabel(language, "Create Counselor"), headerStyle: {backgroundColor: '#fbf9f4'}, headerTintColor: '#23595a', headerShadowVisible: false}} />
      <Stack.Screen name="AccountProvisioning" component={AccountProvisioningScreen} options={{title: translateLabel(language, 'Account provisioning')}} />
      <Stack.Screen
        name="SuperAdminDashboard"
        component={SuperAdminDashboardScreen}
        options={{
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="SuperAdminSettings"
        component={SuperAdminSettingsScreen}
        options={{
          title: t('settings'),
          headerStyle: { backgroundColor: '#fbf9f4' },
          headerTintColor: '#23595a',
          headerShadowVisible: false,
          headerTitleStyle: { fontFamily: 'Nunito-Bold', fontSize: 18 },
        }}
      />
      <Stack.Screen name="VerifierManagement" component={VerifierManagementScreen}
        options={{title: translateLabel(language, "Verifier management"), headerStyle: {backgroundColor: '#fbf9f4'}, headerTintColor: '#23595a'}} />
      <Stack.Screen name="CustodyPolicyManagement" component={CustodyPolicyManagementScreen}
        options={{title: translateLabel(language, "School custody policies"), headerStyle: {backgroundColor: '#fbf9f4'}, headerTintColor: '#23595a'}} />
      <Stack.Screen name="EarlyExitPolicyManagement" component={EarlyExitPolicyManagementScreen}
        options={{title: translateLabel(language, "Early Exit policy"), headerStyle: {backgroundColor: '#fbf9f4'}, headerTintColor: '#23595a', headerShadowVisible: false}} />
      <Stack.Screen name="Hfin1Payroll" component={Hfin1PayrollScreen} options={{title: translateLabel(language, "Employment and payroll"), headerStyle: {backgroundColor: '#fbf9f4'}, headerTintColor: '#23595a'}} />
      <Stack.Screen name="AppSettings" component={LanguageSettingsScreen} options={{title: t('settings')}} />
      <Stack.Screen
        name="SuperAdminBranchDetails"
        component={SuperAdminBranchDetailsScreen}
        options={{
          title: translateLabel(language, "Branch details"),
          headerStyle: { backgroundColor: '#fbf9f4' },
          headerTintColor: '#23595a',
          headerShadowVisible: false,
          headerTitleStyle: { fontFamily: 'Nunito-Bold', fontSize: 18 },
        }}
      />
      <Stack.Screen
        name="CreatePrincipal"
        component={CreatePrincipalScreen}
        options={{
          title: translateLabel(language, "Create Principal"),
          headerStyle: { backgroundColor: '#fbf9f4' },
          headerTintColor: '#23595a',
          headerShadowVisible: false,
          headerTitleStyle: { fontFamily: 'Nunito-Bold', fontSize: 18 },
        }}
      />
      <Stack.Screen name="PrincipalDirectory" component={PrincipalDirectoryScreen}
        options={{title: translateLabel(language, "Principal directory"), headerStyle: {backgroundColor: '#fbf9f4'}, headerTintColor: '#23595a', headerShadowVisible: false}} />
      <Stack.Screen name="AssignTeacher" component={TeacherAssignmentAdminScreen} options={{headerShown:false}} />
    </Stack.Navigator>
  );
};

export default SuperAdminNavigator;
