import React from 'react';
import Renderer, {act} from 'react-test-renderer';
import AccountProvisioningScreen from '../src/screens/superAdmin/AccountProvisioningScreen';
import {adminService} from '../src/services/admin/adminService';

let mockRole = 'super_admin';
let mockToken = 'synthetic-token';
jest.mock('../src/context/AuthContext', () => ({useAuth: () => ({user: {role: mockRole}, accessToken: mockToken})}));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual('react').useEffect(callback, [callback]),
}));

describe('account provisioning', () => {
  let tree: Renderer.ReactTestRenderer;
  beforeEach(() => {mockRole = 'super_admin'; mockToken = 'synthetic-token';});
  afterEach(async () => {if (tree) await act(async () => tree.unmount()); jest.restoreAllMocks();});
  const mount = async () => {
    await act(async () => {
      tree = Renderer.create(<AccountProvisioningScreen route={{key: 'test', name: 'AccountProvisioning', params: {role: 'parent'}}} />);
      await new Promise(resolve => setTimeout(resolve, 0));
    });
  };
  test('uses authorized Branch options and submits only the chosen role and fields', async () => {
    jest.spyOn(adminService, 'getProvisioningBranches').mockResolvedValue({success: true, data: [{id: 'branch-a', name: 'North', code: 'N'}]});
    const submit = jest.spyOn(adminService, 'provisionAccount').mockResolvedValue({success: true,
      data: {id: 'user-a', role: 'parent', branchId: 'branch-a'}});
    await mount();
    expect(adminService.getProvisioningBranches).toHaveBeenCalledWith('synthetic-token', 'parent');
    const input = (label: string) => tree.root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onChangeText === 'function')[0];
    await act(async () => {
      input('Full name').props.onChangeText('Synthetic Parent');
      input('Email').props.onChangeText('parent@example.com');
      input('Temporary password').props.onChangeText('SyntheticPassword123!');
      tree.root.findAll(node => node.props.accessibilityRole === 'radio' && typeof node.props.onPress === 'function')[0].props.onPress();
    });
    await act(async () => {
      tree.root.findAll(node => node.props.title === 'Create Parent' && typeof node.props.onPress === 'function')[0].props.onPress();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith('synthetic-token', 'parent', {fullName: 'Synthetic Parent', email: 'parent@example.com', password: 'SyntheticPassword123!', branchId: 'branch-a'});
    expect(JSON.stringify(tree.toJSON())).toContain('Child access requires separate verification');
  });
  test('does not fetch for another role', async () => {
    mockRole = 'teacher';
    const load = jest.spyOn(adminService, 'getProvisioningBranches');
    await mount();
    expect(load).not.toHaveBeenCalled();
    expect(JSON.stringify(tree.toJSON())).toContain('Account provisioning is unavailable');
  });
});
