import {isAppLanguage, languageDirection, translate, translateLabel} from '../src/localization/catalog';

describe('centralized app localization', () => {
  it('provides English and Urdu common actions and language choices', () => {
    expect(translate('en', 'settings')).toBe('Settings');
    expect(translate('ur', 'settings')).toBe('ترتیبات');
    expect(translate('ur', 'signOut')).toBe('سائن آؤٹ');
  });

  it('maps Urdu to RTL and English to LTR and rejects unsupported persisted locales', () => {
    expect(languageDirection('ur')).toBe('rtl');
    expect(languageDirection('en')).toBe('ltr');
    expect(isAppLanguage('ur')).toBe(true);
    expect(isAppLanguage('ar')).toBe(false);
  });

  it('translates exact interface labels while preserving unknown record content and API values', () => {
    expect(translateLabel('ur', 'Attendance')).toBe('حاضری');
    expect(translateLabel('ur', '  Gate Staff  ')).toBe('گیٹ عملہ');
    expect(translateLabel('ur', 'entry_observed')).toBe('entry_observed');
    expect(translateLabel('ur', 'Synthetic Student Name')).toBe('Synthetic Student Name');
    expect(translateLabel('en', 'Attendance')).toBe('Attendance');
  });
});
