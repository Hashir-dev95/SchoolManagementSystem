import React from 'react';
import Renderer, {act} from 'react-test-renderer';
import {TextInput} from 'react-native';
import PrincipalDirectoryScreen from '../src/screens/superAdmin/PrincipalDirectoryScreen';
import {adminService} from '../src/services/admin/adminService';

let mockRole = 'super_admin';
jest.mock('../src/context/AuthContext', () => ({useAuth: () => ({user: {role: mockRole}, accessToken: 'synthetic-token'})}));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual('react').useEffect(callback, [callback]),
}));

describe('Principal directory screen', () => {
  let tree: Renderer.ReactTestRenderer | undefined;
  const navigate = jest.fn();

  beforeEach(() => {
    mockRole = 'super_admin';
    jest.spyOn(adminService, 'getBranches').mockResolvedValue({success: true, message: 'Branches loaded', branches: [
      {_id: 'branch-a', name: 'North Campus', code: 'NORTH', address: '', city: '', isActive: true, createdAt: '', updatedAt: ''},
    ]});
    jest.spyOn(adminService, 'getPrincipals').mockResolvedValue({success: true, data: {
      principals: [{id: 'principal-a', fullName: 'Synthetic Principal', email: 'principal@test.invalid', branchId: 'branch-a', isActive: true, createdAt: '2026-01-01T00:00:00.000Z'}],
      nextBeforeId: null,
    }});
  });

  afterEach(async () => {
    await act(async () => { tree?.unmount(); });
    tree = undefined;
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  const mount = async () => act(async () => {
    tree = Renderer.create(<PrincipalDirectoryScreen navigation={{navigate}} />);
    await new Promise(resolve => setTimeout(resolve, 0));
  });

  test('requires a selected Branch and only renders the Branch-scoped directory response', async () => {
    await mount();
    expect(adminService.getPrincipals).not.toHaveBeenCalled();
    await act(async () => {
      tree!.root.findAll(node => node.props.accessibilityLabel === 'Select branch' && typeof node.props.onPress === 'function')[0].props.onPress();
    });
    await act(async () => {
      tree!.root.findAll(node => node.props.accessibilityLabel === 'Branch North Campus' && typeof node.props.onPress === 'function')[0].props.onPress();
      await new Promise(resolve => setTimeout(resolve, 300));
    });
    expect(adminService.getPrincipals).toHaveBeenCalledWith('synthetic-token', {
      branchId: 'branch-a', search: undefined, status: 'all', beforeId: undefined,
    });
    const output = JSON.stringify(tree!.toJSON());
    expect(output).toContain('Synthetic Principal');
    expect(output).toContain('principal@test.invalid');
    expect(output).not.toContain('password');
  }, 20000);

  test('search changes are sent through the scoped list contract', async () => {
    await mount();
    await act(async () => {
      tree!.root.findAll(node => node.props.accessibilityLabel === 'Select branch' && typeof node.props.onPress === 'function')[0].props.onPress();
      tree!.root.findAll(node => node.props.accessibilityLabel === 'Branch North Campus' && typeof node.props.onPress === 'function')[0].props.onPress();
      await new Promise(resolve => setTimeout(resolve, 300));
    });
    await act(async () => {
      tree!.root.findAllByType(TextInput).find(node => node.props.accessibilityLabel === 'Search Principals')!.props.onChangeText('principal');
    });
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 300));
    });
    expect(adminService.getPrincipals).toHaveBeenLastCalledWith('synthetic-token', {
      branchId: 'branch-a', search: 'principal', status: 'all', beforeId: undefined,
    });
  });

  test('non-Super-Admin role receives no Principal directory access', async () => {
    mockRole = 'teacher';
    await mount();
    expect(adminService.getPrincipals).not.toHaveBeenCalled();
    expect(JSON.stringify(tree!.toJSON())).toContain('Principal directory is unavailable');
  });
});
