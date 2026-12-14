import React from 'react';
import Renderer, {act} from 'react-test-renderer';
import {Text} from 'react-native';
import Workspace from '../src/screens/principal/PrincipalWorkspaceScreen';

const mockNavigate = jest.fn();
let mockRole = 'principal';
jest.mock('../src/context/AuthContext', () => ({useAuth: () => ({user: {id: 'principal-a', role: mockRole}, logout: jest.fn()})}));
jest.mock('../src/context/LocalizationContext', () => ({useLocalization: () => ({t: (key: string) => key})}));
jest.mock('@react-navigation/native', () => ({useNavigation: () => ({navigate: mockNavigate})}));
jest.mock('../src/screens/principal/PrincipalDashboardScreen', () => () => require('react').createElement(require('react-native').Text, null, 'Principal overview'));
jest.mock('../src/screens/principal/PrincipalApprovalsScreen', () => () => require('react').createElement(require('react-native').Text, null, 'Approval inbox'));
jest.mock('../src/screens/principal/PrincipalInboxScreen', () => () => require('react').createElement(require('react-native').Text, null, 'Principal messages'));

describe('Principal workspace navigation', () => {
  let tree: Renderer.ReactTestRenderer | undefined;

  beforeEach(() => {mockRole = 'principal'; jest.clearAllMocks();});
  afterEach(async () => {await act(async () => tree?.unmount()); tree = undefined;});

  const mount = async () => act(async () => {tree = Renderer.create(<Workspace />);});
  const openDrawer = async () => act(async () => {
    tree!.root.findAll(node => node.props.accessibilityLabel === 'Open navigation drawer')[0].props.onPress();
  });

  test('school management and academic destinations are reachable from the grouped drawer', async () => {
    await mount();
    await openDrawer();
    for (const [label, route] of [
      ['Students & Enrollment', 'StudentsEnrollment'],
      ['Teachers & Assignments', 'AssignTeacher'],
      ['Classes & Sections', 'AcademicSetup'],
    ] as const) {
      const entry = tree!.root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0];
      expect(entry).toBeDefined();
      await act(async () => entry!.props.onPress());
      expect(mockNavigate).toHaveBeenLastCalledWith(route);
      await openDrawer();
    }
  });

  test('Approvals remains a first-class workspace tab with visible inbox content', async () => {
    await mount();
    const tab = tree!.root.findAll(node => node.props.accessibilityRole === 'tab' && node.props.accessibilityLabel === 'Approvals' && typeof node.props.onPress === 'function')[0];
    expect(tab).toBeDefined();
    await act(async () => tab!.props.onPress());
    expect(tree!.root.findAllByType(Text).some(node => node.props.children === 'Approval inbox')).toBe(true);
  });
});
