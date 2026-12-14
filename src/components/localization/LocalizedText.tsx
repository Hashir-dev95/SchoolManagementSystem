import React from 'react';
import {Text, type TextProps} from 'react-native';
import {useLocalization} from '../../context/LocalizationContext';
import {translateLabel} from '../../localization/catalog';

/** Translates only a complete, catalogued static label supplied by a screen. */
export function LocalizedText({children, ...props}: TextProps) {
  const {language} = useLocalization();
  const value = typeof children === 'string' ? translateLabel(language, children) : children;
  return <Text {...props}>{value}</Text>;
}
