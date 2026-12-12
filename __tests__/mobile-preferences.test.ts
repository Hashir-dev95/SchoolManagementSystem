jest.mock('react-native-blob-util', () => ({
  __esModule: true,
  default: {
    fs: {
      dirs: {DocumentDir: '/private/app/files'},
      readFile: jest.fn(),
      writeFile: jest.fn(),
    },
  },
}));

import BlobUtil from 'react-native-blob-util';
import {loadMobilePreferences, saveMobilePreferences} from '../src/services/preferences/mobilePreferences';

const readFile = BlobUtil.fs.readFile as jest.Mock;
const writeFile = BlobUtil.fs.writeFile as jest.Mock;

describe('non-sensitive mobile preferences', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('defaults safely when no preference file exists', async () => {
    readFile.mockRejectedValueOnce(new Error('ENOENT'));
    await expect(loadMobilePreferences()).resolves.toEqual({language: 'en'});
  });

  it('persists only the validated language setting in app-private files', async () => {
    writeFile.mockResolvedValueOnce(1);
    await saveMobilePreferences({language: 'ur'});
    expect(writeFile).toHaveBeenCalledWith('/private/app/files/school-app-preferences.json', '{"language":"ur"}', 'utf8');
    readFile.mockResolvedValueOnce('{"language":"ur"}');
    await expect(loadMobilePreferences()).resolves.toEqual({language: 'ur'});
  });

  it('ignores malformed or unsupported persisted values', async () => {
    readFile.mockResolvedValueOnce('{bad');
    await expect(loadMobilePreferences()).resolves.toEqual({language: 'en'});
    readFile.mockResolvedValueOnce('{"language":"ar"}');
    await expect(loadMobilePreferences()).resolves.toEqual({language: 'en'});
  });
});
