import Renderer, {act} from 'react-test-renderer';
import {settingsHeaderButton} from '../src/components/settings/SettingsHeaderButton';

test('settings header action renders and navigates without screen route context', async () => {
  const onPress = jest.fn();
  let tree!: Renderer.ReactTestRenderer;

  await act(async () => {
    tree = Renderer.create(settingsHeaderButton({onPress, label: 'Settings'}));
  });

  const button = tree.root.find(
    node =>
      node.props.accessibilityRole === 'button' &&
      node.props.accessibilityLabel === 'Settings',
  );

  await act(async () => {
    button.props.onPress();
  });

  expect(onPress).toHaveBeenCalledTimes(1);
  await act(async () => tree.unmount());
});
