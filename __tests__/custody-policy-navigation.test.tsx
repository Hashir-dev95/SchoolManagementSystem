import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import SuperAdminNavigator from '../src/navigation/SuperAdminNavigator';
import Dashboard from '../src/screens/superAdmin/SuperAdminDashboardScreen';
let mockRole = 'super_admin';
const mockNavigate = jest.fn();
const mockCustodyCapabilities = jest.fn();
jest.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'super-admin-a', role: mockRole },
    accessToken: 'test-token',
    logout: jest.fn(),
  }),
}));
jest.mock('../src/services/admin/adminService', () => ({
  adminService: {
    getDashboard: jest
      .fn()
      .mockResolvedValue({
        data: { branches: { total: 0, active: 0, inactive: 0, list: [] } },
      }),
    getSystemHealth: jest.fn().mockResolvedValue({ data: null }),
    getBackupStatus: jest.fn().mockResolvedValue({ data: null }),
    getUsageStatus: jest.fn().mockResolvedValue({ data: null }),
    getPendingPrivilegedRequests: jest
      .fn()
      .mockResolvedValue({ data: { requests: [] } }),
    getAutomations: jest.fn().mockResolvedValue({ data: { automations: [] } }),
    getSessions: jest.fn().mockResolvedValue({ data: { sessions: [] } }),
    reviewPrivilegedRequest: jest.fn(),
    toggleAutomationPause: jest.fn(),
    revokeSession: jest.fn(),
  },
}));
jest.mock('../src/services/admin/verifierGrantService', () => ({
  verifierGrantService: {
    capabilities: jest.fn().mockResolvedValue({ data: { branches: [] } }),
  },
}));
jest.mock('../src/services/admin/custodyPolicyService', () => ({
  custodyPolicyService: {
    capabilities: (...args: unknown[]) => mockCustodyCapabilities(...args),
  },
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));
jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: () => ({
    Navigator: 'StackNavigator',
    Screen: 'StackScreen',
  }),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
}));
jest.mock(
  '../src/screens/principal/PrincipalDashboardScreen',
  () => () => 'Principal Home',
);
jest.mock(
  '../src/screens/principal/PrincipalApprovalsScreen',
  () => () => 'Approvals',
);
jest.mock('../src/screens/principal/PrincipalInboxScreen', () => () => 'Inbox');

let trees: Renderer.ReactTestRenderer[] = [];
async function render(element: React.ReactElement) {
  let tree!: Renderer.ReactTestRenderer;
  await act(async () => {
    tree = Renderer.create(element);
  });
  trees.push(tree);
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  return tree;
}
afterEach(async () => {
  await act(async () => trees.splice(0).forEach(tree => tree.unmount()));
  jest.clearAllMocks();
  mockRole = 'super_admin';
});

test('Super Admin stack registers the policy screen with standard back navigation', async () => {
  const tree = await render(<SuperAdminNavigator />);
  const screen = tree.root.findAll(
    node =>
      String(node.type) === 'StackScreen' &&
      node.props.name === 'CustodyPolicyManagement',
  );
  expect(screen).toHaveLength(1);
  expect(screen[0].props.component).toBeDefined();
  expect(screen[0].props.options.headerShown).not.toBe(false);
});

test('Administration shows the policy destination only when server capabilities grant Branch access', async () => {
  mockCustodyCapabilities.mockResolvedValue({
    data: { branches: [{ id: 'branch-a', actions: ['read'] }] },
  });
  const tree = await render(<Dashboard />);
  const administration = () =>
    tree.root.findAll(
      node =>
        node.props.accessibilityLabel === 'Administration' &&
        typeof node.props.onPress === 'function',
    )[0];
  await act(async () => administration().props.onPress());
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  const entry = tree.root.findAll(
    node =>
      node.props.accessibilityLabel === 'School custody policies' &&
      typeof node.props.onPress === 'function',
  )[0];
  expect(entry).toBeDefined();
  await act(async () => entry.props.onPress());
  expect(mockNavigate).toHaveBeenCalledWith('CustodyPolicyManagement');

  await act(async () => tree.unmount());
  trees = [];
  mockCustodyCapabilities.mockResolvedValue({ data: { branches: [] } });
  const deniedTree = await render(<Dashboard />);
  await act(async () =>
    deniedTree.root
      .findAll(
        node =>
          node.props.accessibilityLabel === 'Administration' &&
          typeof node.props.onPress === 'function',
      )[0]
      .props.onPress(),
  );
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  expect(
    deniedTree.root.findAll(
      node =>
        node.props.accessibilityLabel === 'School custody policies' &&
        typeof node.props.onPress === 'function',
    ),
  ).toHaveLength(0);
});

test('Super Admin Home keeps branch rows in Administration and exposes the scoped Principal directory', async () => {
  const tree = await render(<Dashboard />);
  expect(JSON.stringify(tree.toJSON())).not.toContain('Assigned Branches');
  const administration = tree.root.findAll(
    node => node.props.accessibilityLabel === 'Administration' && typeof node.props.onPress === 'function',
  )[0];
  await act(async () => administration.props.onPress());
  const output = JSON.stringify(tree.toJSON());
  expect(output).toContain('Branch management');
  expect(output).toContain('Principal administration');
  const directory = tree.root.findAll(
    node => node.props.accessibilityLabel === 'Principal directory' && typeof node.props.onPress === 'function',
  )[0];
  expect(directory).toBeDefined();
  await act(async () => directory.props.onPress());
  expect(mockNavigate).toHaveBeenCalledWith('PrincipalDirectory');
});
