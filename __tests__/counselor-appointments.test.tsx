import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { Text, TextInput } from 'react-native';
import { ApiError } from '../src/services/api/apiClient';
import CounselorAppointmentsScreen from '../src/screens/counselor/CounselorAppointmentsScreen';
import CounselorNavigator from '../src/navigation/CounselorNavigator';
import { Button } from '../src/components/hiraDashboard';
import { counselorAppointmentService, type CounselorAppointment } from '../src/services/counselor/appointmentService';

let mockUser: { role: string } | null;
let mockToken: string | null;
const mockNavigate = jest.fn();
const mockLogout = jest.fn();
jest.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: mockUser, accessToken: mockToken, logout: mockLogout }) }));
jest.mock('@react-navigation/native-stack', () => ({ createNativeStackNavigator: () => ({ Navigator: 'StackNavigator', Screen: 'StackScreen' }) }));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
  useRoute: () => ({ params: undefined }),
  useFocusEffect: (effect: () => void | (() => void)) => { const { useEffect } = jest.requireActual('react'); useEffect(effect, [effect]); },
}));
jest.mock('../src/services/counselor/appointmentService', () => ({
  counselorOperationId: () => 'stable-counselor-operation-0001',
  counselorAppointmentService: { list: jest.fn(), get: jest.fn(), offer: jest.fn(), act: jest.fn() },
}));
const api = jest.mocked(counselorAppointmentService);
const completed: CounselorAppointment = { appointmentId: 'appointment-1', title: 'Counselor meeting', date: '2026-12-01', startTime: '10:00', endTime: '10:30', status: 'completed', revision: 3, staffRole: 'counselor', studentName: 'Synthetic Student', parentReason: 'Synthetic purpose', privateFollowUp: null, history: [] };
const response = (items: CounselorAppointment[] = [completed]) => ({ items, timezone: 'Asia/Karachi', today: '2026-12-10', time: '12:00' });
let trees: Renderer.ReactTestRenderer[] = [];
const text = (tree: Renderer.ReactTestRenderer) => tree.root.findAllByType(Text).map(node => React.Children.toArray(node.props.children).join('')).join(' ');
async function mount(component: React.ReactElement = <CounselorAppointmentsScreen />) { let tree!: Renderer.ReactTestRenderer; await act(async () => { tree = Renderer.create(component); }); trees.push(tree); return tree; }
async function press(tree: Renderer.ReactTestRenderer, title: string) { await act(async () => { const button = tree.root.findAllByType(Button).find(node => node.props.title === title); expect(button).toBeDefined(); await button!.props.onPress(); }); }
beforeEach(() => { jest.clearAllMocks(); mockUser = { role: 'counselor' }; mockToken = 'counselor-token'; api.list.mockReset().mockResolvedValue(response()); api.offer.mockReset().mockResolvedValue(completed); api.act.mockReset().mockResolvedValue(completed); });
afterEach(async () => { await act(async () => { trees.splice(0).forEach(tree => tree.unmount()); }); });

test('Counselor route is registered and own appointment status/history are shown without release claims', async () => {
  const tree = await mount(<CounselorNavigator />);
  expect(JSON.stringify(tree.toJSON())).toContain('CounselorAppointments');
  const screen = await mount();
  expect(api.list).toHaveBeenCalledWith('counselor-token');
  expect(text(screen)).toContain('completed');
  expect(text(screen)).toContain('does not authorize any operational action');
  expect(text(screen)).not.toMatch(/safe to release|approved for pickup|physical release/i);
  expect(screen.root.findAllByType(TextInput).find(input => input.props.accessibilityLabel === 'Private follow-up for Counselor meeting')).toBeDefined();
});

test('private follow-up is absent for a confirmed meeting and visible only after completed status', async () => {
  api.list.mockResolvedValueOnce(response([{ ...completed, status: 'confirmed', revision: 2, privateFollowUp: null }]));
  const tree = await mount();
  expect(text(tree)).not.toContain('Save private follow-up');
  expect(tree.root.findAllByType(TextInput).some(input => String(input.props.accessibilityLabel).startsWith('Private follow-up'))).toBe(false);
  expect(api.list).toHaveBeenCalledTimes(1);
});

test('server operation carries current revision and stable operation identity; duplicate taps are locked', async () => {
  let resolve!: (value: typeof completed) => void;
  api.act.mockReturnValueOnce(new Promise(value => { resolve = value; }));
  const tree = await mount();
  // Completed-only action is private follow-up; repeated taps during its pending request cannot duplicate it.
  const note = tree.root.findAllByType(TextInput).find(input => input.props.accessibilityLabel === 'Private follow-up for Counselor meeting')!;
  await act(async () => note.props.onChangeText('Private synthetic note'));
  await act(async () => { const button = tree.root.findAllByType(Button).find(node => node.props.title === 'Save private follow-up')!; button.props.onPress(); button.props.onPress(); });
  expect(api.act).toHaveBeenCalledTimes(1);
  expect(api.act).toHaveBeenCalledWith('counselor-token', 'appointment-1', 'private-follow-up', { revision: 3, privateFollowUp: 'Private synthetic note', clientOperationId: 'stable-counselor-operation-0001' });
  await act(async () => resolve(completed));
});

test('wrong role does not read Counselor records and a 409 refreshes current scope', async () => {
  mockUser = { role: 'teacher' };
  const denied = await mount();
  expect(api.list).not.toHaveBeenCalled();
  expect(text(denied)).toContain('No availability or current assigned appointments are available');
  mockUser = { role: 'counselor' };
  api.list.mockResolvedValue(response());
  const scoped = await mount();
  const note = scoped.root.findAllByType(TextInput).find(input => input.props.accessibilityLabel === 'Private follow-up for Counselor meeting')!;
  await act(async () => note.props.onChangeText('Retry note'));
  api.act.mockRejectedValueOnce(new ApiError(409, 'private conflict'));
  await press(scoped, 'Save private follow-up');
  expect(api.act).toHaveBeenCalledTimes(1);
  expect(api.list).toHaveBeenCalledTimes(2);
  expect(text(scoped)).not.toContain('private conflict');
  expect(text(scoped)).toContain('The appointment changed. Current records have been refreshed.');
});

test('missing token keeps Counselor data unavailable', async () => {
  mockToken = null;
  const tree = await mount();
  expect(api.list).not.toHaveBeenCalled();
  expect(text(tree)).toContain('No availability or current assigned appointments are available');
});
