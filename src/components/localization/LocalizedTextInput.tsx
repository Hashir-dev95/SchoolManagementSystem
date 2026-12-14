import React from 'react';
import {TextInput, type TextInputProps} from 'react-native';
import {useLocalization} from '../../context/LocalizationContext';
import {translateLabel} from '../../localization/catalog';

/** Keeps entered text untouched; only exact catalogued labels are translated. */
export function LocalizedTextInput(props: TextInputProps & {localizeLabels?: boolean}) {
  const {language} = useLocalization();
  const {localizeLabels = false, ...inputProps} = props;
  return <TextInput {...inputProps}
    accessibilityLabel={localizeLabels && inputProps.accessibilityLabel ? translateLabel(language, inputProps.accessibilityLabel) : inputProps.accessibilityLabel}
    placeholder={localizeLabels && inputProps.placeholder ? translateLabel(language, inputProps.placeholder) : inputProps.placeholder}
  />;
}
