import React from 'react';
import { Pressable, StyleSheet, Text, ViewStyle } from 'react-native';
import { colors, radius, typography } from '../../theme/hiraDashboard';
import {useLocalization} from '../../context/LocalizationContext';
import {translateLabel} from '../../localization/catalog';

type Variant = 'primary' | 'secondary' | 'danger';
type Props = {
  title: string;
  /** Opt in only for static interface labels; dynamic/user text stays verbatim. */
  localizeTitle?: boolean;
  onPress?: () => void;
  variant?: Variant;
  style?: ViewStyle;
  accessibilityHint?: string;
  disabled?: boolean;
};

/** .btn / .btn.secondary / .btn.danger */
export function Button({
  title,
  onPress,
  variant = 'primary',
  style,
  disabled,
  accessibilityHint,
  localizeTitle = false,
}: Props) {
  const {language} = useLocalization();
  const localizedTitle = localizeTitle ? translateLabel(language, title) : title;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={localizedTitle}
      accessibilityState={{ disabled: !!disabled }}
      accessibilityHint={accessibilityHint}
      hitSlop={4}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.base,
        variantStyles[variant],
        pressed && { opacity: 0.85 },
        disabled && { opacity: 0.5 },
        style,
      ]}
    >
      <Text allowFontScaling style={[styles.text, { color: textColor[variant] }]}>{localizedTitle}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.md,
    paddingVertical: 11,
    paddingHorizontal: 17,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  text: { ...typography.button },
});

const variantStyles: Record<Variant, ViewStyle> = {
  primary: { backgroundColor: colors.primary },
  secondary: {
    backgroundColor: colors.cardWarm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  danger: { backgroundColor: colors.danger.bg },
};
const textColor: Record<Variant, string> = {
  primary: colors.white,
  secondary: colors.primary,
  danger: colors.danger.text,
};
