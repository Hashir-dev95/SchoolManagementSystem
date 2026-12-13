import React from 'react';
import {Pressable, StyleSheet, Text} from 'react-native';
import {colors} from '../../theme/hiraDashboard';

export function settingsHeaderButton({onPress, label}: {onPress: () => void; label: string}) {
  return React.createElement(
    Pressable,
    {accessibilityRole: 'button', accessibilityLabel: label, hitSlop: 8, onPress, style: styles.button},
    React.createElement(Text, {allowFontScaling: true, style: styles.glyph}, '⚙'),
  );
}

const styles = StyleSheet.create({button: {minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center'}, glyph: {fontSize: 21, color: colors.primary}});
