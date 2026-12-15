import React, {useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {DashboardShell} from '../hiraDashboard/DashboardShell';
import {Button} from '../hiraDashboard/Button';
import {useAuth} from '../../context/AuthContext';
import {useLocalization} from '../../context/LocalizationContext';
import {translate, type AppLanguage} from '../../localization/catalog';
import {colors, typography} from '../../theme/hiraDashboard';
import DeviceSessionsSection from './DeviceSessionsSection';

export default function LanguageSettingsScreen() {
  const {language, loading, setLanguage, t} = useLocalization();
  const {logout} = useAuth();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  const choose = async (next: AppLanguage) => {
    if (saving || loading || next === language) return;
    setSaving(true);
    setMessage('');
    setFailed(false);
    try {
      await setLanguage(next);
      setMessage(translate(next, 'preferenceSaved'));
    } catch {
      setFailed(true);
      setMessage(t('preferenceSaveFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <DashboardShell>
      <Text accessibilityRole="header" style={styles.heading}>{t('settings')}</Text>
      <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.title}>{t('chooseLanguage')}</Text>
        <Text style={styles.copy}>{t('privatePreference')}</Text>
        {(['en', 'ur'] as const).map(option => (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityLabel={option === 'en' ? t('english') : t('urdu')}
            accessibilityState={{selected: language === option, disabled: saving || loading}}
            disabled={saving || loading}
            onPress={() => { choose(option).catch(() => undefined); }}
            style={[styles.option, language === option && styles.selected]}
          >
            <Text allowFontScaling style={styles.optionText}>{option === 'en' ? t('english') : t('urdu')}</Text>
            <Text accessibilityLabel={language === option ? 'Selected' : 'Not selected'} style={styles.selection}>{language === option ? '✓' : '○'}</Text>
          </Pressable>
        ))}
        {language === 'ur' ? <Text accessibilityRole="alert" style={styles.notice}>{t('rtlRestart')}</Text> : null}
        <Text style={styles.copy}>{t('textSizeHint')}</Text>
        <Text style={styles.copy}>{t('systemFontScale')}</Text>
        {message ? <Text accessibilityRole={failed ? 'alert' : 'text'} style={[styles.message, failed && styles.error]}>{message}</Text> : null}
      </View>
      <DeviceSessionsSection />
      <Button title={t('signOut')} variant="secondary" disabled={saving} onPress={() => { logout().catch(() => undefined); }} />
    </DashboardShell>
  );
}

const styles = StyleSheet.create({
  heading: {...typography.h2, color: colors.ink, marginBottom: 14},
  section: {backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 16, padding: 18, gap: 12, marginBottom: 16},
  title: {...typography.h3, color: colors.ink},
  copy: {...typography.body, color: colors.muted},
  option: {minHeight: 52, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  selected: {borderColor: colors.primary, backgroundColor: colors.soft},
  optionText: {...typography.bodyStrong, color: colors.ink},
  selection: {...typography.h3, color: colors.primary},
  notice: {...typography.bodyStrong, color: colors.ink},
  message: {...typography.body, color: colors.paid.text},
  error: {color: colors.danger.text},
});
