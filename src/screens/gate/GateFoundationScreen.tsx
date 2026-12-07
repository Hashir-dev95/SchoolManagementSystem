import React from 'react';
import { Text, View } from 'react-native';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../../components/hiraDashboard';

export default function GateFoundationScreen() {
  const { logout } = useAuth();
  return (
    <View accessibilityLabel="Gate Staff account">
      <Text>Gate Staff</Text>
      <Text>
        Gate tasks and physical Student release are unavailable. A Gate account
        does not authorize Student release; follow your school’s approved
        procedures.
      </Text>
      <Button
        title="Sign out"
        onPress={() => logout().catch(() => undefined)}
      />
    </View>
  );
}
