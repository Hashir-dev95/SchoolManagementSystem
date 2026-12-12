import React from 'react';
import {Pressable, StyleSheet, Text} from 'react-native';
import {useNavigation, useRoute, type NavigationProp} from '@react-navigation/native';
import {colors} from '../../theme/hiraDashboard';
import {useLocalization} from '../../context/LocalizationContext';

type SettingsRoute = {AppSettings: undefined};

export function SettingsHeaderButton() {
  const navigation = useNavigation<NavigationProp<SettingsRoute>>();
  const route = useRoute();
  const {t} = useLocalization();
  if (route.name === 'AppSettings') return null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('settings')} hitSlop={8} onPress={() => navigation.navigate('AppSettings')} style={styles.button}>
      <Text allowFontScaling style={styles.glyph}>⚙</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({button: {minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center'}, glyph: {fontSize: 21, color: colors.primary}});
