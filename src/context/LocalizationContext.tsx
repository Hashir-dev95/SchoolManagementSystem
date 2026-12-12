import React, {createContext, useCallback, useContext, useEffect, useMemo, useState} from 'react';
import {I18nManager} from 'react-native';
import {isAppLanguage, translate, type AppLanguage, type MessageKey} from '../localization/catalog';
import {loadMobilePreferences, saveMobilePreferences} from '../services/preferences/mobilePreferences';

interface LocalizationContextValue {
  language: AppLanguage;
  loading: boolean;
  t: (key: MessageKey) => string;
  setLanguage: (language: AppLanguage) => Promise<void>;
}

const LocalizationContext = createContext<LocalizationContextValue>({language: 'en', loading: false, t: key => translate('en', key), setLanguage: async () => undefined});

export function LocalizationProvider({children}: React.PropsWithChildren) {
  const [language, setLanguageState] = useState<AppLanguage>('en');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    loadMobilePreferences().then(preferences => {
      if (!active) return;
      setLanguageState(preferences.language);
      I18nManager.allowRTL(true);
      I18nManager.forceRTL(preferences.language === 'ur');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const setLanguage = useCallback(async (next: AppLanguage) => {
    if (!isAppLanguage(next)) throw new Error('Unsupported language preference.');
    await saveMobilePreferences({language: next});
    setLanguageState(next);
    I18nManager.allowRTL(true);
    I18nManager.forceRTL(next === 'ur');
  }, []);

  const value = useMemo<LocalizationContextValue>(() => ({
    language,
    loading,
    t: key => translate(language, key),
    setLanguage,
  }), [language, loading, setLanguage]);

  return <LocalizationContext.Provider value={value}>{children}</LocalizationContext.Provider>;
}

export function useLocalization(): LocalizationContextValue {
  return useContext(LocalizationContext);
}
