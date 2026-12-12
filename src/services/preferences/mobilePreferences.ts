import BlobUtil from 'react-native-blob-util';
import {isAppLanguage, type AppLanguage} from '../../localization/catalog';

export interface MobilePreferences {
  language: AppLanguage;
}

const defaults: MobilePreferences = {language: 'en'};
const preferencePath = `${BlobUtil.fs.dirs.DocumentDir}/school-app-preferences.json`;

/** Stores only non-sensitive device preferences in Android's app-private files area. */
export async function loadMobilePreferences(): Promise<MobilePreferences> {
  try {
    const raw = await BlobUtil.fs.readFile(preferencePath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || !('language' in parsed)) {
      return defaults;
    }
    return isAppLanguage(parsed.language) ? {language: parsed.language} : defaults;
  } catch {
    return defaults;
  }
}

export async function saveMobilePreferences(preferences: MobilePreferences): Promise<void> {
  await BlobUtil.fs.writeFile(preferencePath, JSON.stringify(preferences), 'utf8');
}
