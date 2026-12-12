jest.mock('react-native-blob-util', () => ({
  __esModule: true,
  default: {
    fs: {
      dirs: {DocumentDir: '/private/app/files'},
      readFile: jest.fn().mockResolvedValue('{"language":"en"}'),
      writeFile: jest.fn().mockResolvedValue(1),
    },
  },
}));

import React from 'react';
import Renderer, {act} from 'react-test-renderer';
import {I18nManager} from 'react-native';
import {AuthProvider} from '../src/context/AuthContext';
import {LocalizationProvider} from '../src/context/LocalizationContext';
import LanguageSettingsScreen from '../src/components/settings/LanguageSettingsScreen';
import BlobUtil from 'react-native-blob-util';

const writeFile = BlobUtil.fs.writeFile as jest.Mock;
let tree: Renderer.ReactTestRenderer;
function text(): string {
  return tree.root.findAll(node => String(node.type) === 'Text').map(node => node.children.join('')).join(' ');
}

describe('localization settings screen', () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(async () => {if (tree) await act(async () => tree.unmount());});

  it('persists Urdu selection, configures RTL for the next launch, and announces restart', async () => {
    const forceRTL = jest.spyOn(I18nManager, 'forceRTL');
    await act(async () => {tree = Renderer.create(<LocalizationProvider><AuthProvider><LanguageSettingsScreen /></AuthProvider></LocalizationProvider>);});
    const option = tree.root.findAll(node => node.props.accessibilityLabel === 'اردو' && typeof node.props.onPress === 'function')[0];
    expect(option).toBeDefined();
    await act(async () => {option.props.onPress(); await Promise.resolve(); await Promise.resolve();});
    expect(writeFile).toHaveBeenCalledWith('/private/app/files/school-app-preferences.json', '{"language":"ur"}', 'utf8');
    expect(forceRTL).toHaveBeenCalledWith(true);
    expect(text()).toContain('دائیں سے بائیں');
    forceRTL.mockRestore();
  });
});
