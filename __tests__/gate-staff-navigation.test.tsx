import React from 'react';
import Renderer, {act} from 'react-test-renderer';
import GateStaffNavigator from '../src/navigation/GateStaffNavigator';

jest.mock('../src/screens/gate/GateFoundationScreen', () => () => null);
jest.mock('../src/components/settings/LanguageSettingsScreen', () => () => null);

jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: () => ({Navigator: 'StackNavigator', Screen: 'StackScreen'}),
}));

test('Gate Staff navigation exposes only its observation screen and shared language settings', async () => {
  let tree!: Renderer.ReactTestRenderer;
  await act(async () => {tree = Renderer.create(<GateStaffNavigator />);});
  const names = tree.root.findAll(node => typeof node.props.name === 'string').map(node => node.props.name);
  expect(names).toEqual(['GateFoundation', 'AppSettings']);
  const settings = tree.root.find(node => node.props.name === 'AppSettings');
  expect(typeof settings.props.component).toBe('function');
  await act(async () => tree.unmount());
});
