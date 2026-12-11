import React from 'react';
import { NavigationContainer } from '@react-navigation/native';

import { AuthProvider, useAuth } from '../context/AuthContext';
import { USER_ROLES } from '../constants/roles';

import AuthNavigator from './AuthNavigator';
import SuperAdminNavigator from './SuperAdminNavigator';
import PrincipalNavigator from './PrincipalNavigator';
import TeacherNavigator from './TeacherNavigator';
import StudentNavigator from './StudentNavigator';
import ParentNavigator from './ParentNavigator';
import FinanceNavigator from './FinanceNavigator';
import CounselorNavigator from './CounselorNavigator';
import GateFoundationScreen from '../screens/gate/GateFoundationScreen';
import DeveloperPreview from '../devPreview/DeveloperPreview';
const RoleNavigator = () => {
  const { user } = useAuth();

  if (!user) {
    return <AuthNavigator />;
  }

  switch (user.role) {
    case USER_ROLES.SUPER_ADMIN:
      return <SuperAdminNavigator />;
    case USER_ROLES.PRINCIPAL:
      return <PrincipalNavigator />;
    case USER_ROLES.TEACHER:
      return <TeacherNavigator />;
    case USER_ROLES.COUNSELOR:
      return <CounselorNavigator />;
    case USER_ROLES.STUDENT:
      return <StudentNavigator />;
    case USER_ROLES.PARENT:
      return <ParentNavigator />;
    case USER_ROLES.FINANCE:
      return <FinanceNavigator />;
    case USER_ROLES.GATE_STAFF:
      return <GateFoundationScreen />;

    default:
      return <AuthNavigator />;
  }
};

const AppNavigator = () => {
  return (
    <AuthProvider>
      <NavigationContainer>
        {__DEV__ ? (
          <DeveloperPreview>
            <RoleNavigator />
          </DeveloperPreview>
        ) : (
          <RoleNavigator />
        )}
      </NavigationContainer>
    </AuthProvider>
  );
};

export default AppNavigator;
