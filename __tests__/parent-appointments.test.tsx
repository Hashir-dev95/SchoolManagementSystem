import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { Alert, TextInput } from 'react-native';
import { ApiError } from '../src/services/api/apiClient';
import Screen from '../src/screens/parent/ParentAppointmentsScreen';
import ParentNavigator from '../src/navigation/ParentNavigator';
import { Button, WorkspaceTabs } from '../src/components/hiraDashboard';
import type { User } from '../src/types/auth';
import type { VerifiedChild } from '../src/services/parent/parentService';
import type { ParentAppointment, ParentAppointmentPage } from '../src/services/parent/appointmentService';

let mockUser: User | null, mockToken: string | null;
const mockChildren = jest.fn(), mockList = jest.fn(), mockBook = jest.fn(), mockCancel = jest.fn(), mockOperation = jest.fn();
jest.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: mockUser, accessToken: mockToken }) }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: jest.fn() }), useFocusEffect: (effect: () => void | (() => void)) => { const { useEffect } = jest.requireActual('react'); useEffect(effect, [effect]); } }));
jest.mock('@react-navigation/native-stack', () => ({ createNativeStackNavigator: () => ({ Navigator: 'StackNavigator', Screen: 'StackScreen' }) }));
jest.mock('../src/services/parent/parentService', () => ({ parentService: { children: (...args: unknown[]) => mockChildren(...args) } }));
jest.mock('../src/services/parent/appointmentService', () => ({
  parentAppointmentService: { list: (...args: unknown[]) => mockList(...args), book: (...args: unknown[]) => mockBook(...args), cancel: (...args: unknown[]) => mockCancel(...args) },
  parentAppointmentOperationId: () => mockOperation(),
}));

const child = (id: string): VerifiedChild => ({
  studentId: id, fullName: `Child ${id}`, email: `${id}@test.invalid`, admissionNumber: id, relationship: 'guardian',
  enrollment: { enrollmentId: `enrollment-${id}`, status: 'active', effectiveFrom: '2026-01-01', branch: { id: 'branch', name: 'Branch' }, schoolClass: { id: 'class', name: 'Grade 8' }, section: { id: 'section', name: 'A' }, academicPeriod: { id: 'period', name: 'Term' } },
});
const slot = (patch: Partial<ParentAppointment> = {}): ParentAppointment => ({
  appointmentId: 'slot-1', teacherName: 'Assigned Teacher', staffName: 'Assigned Teacher', staffRole: 'teacher', title: 'Learning meeting', date: '2026-12-20', startTime: '10:00', endTime: '10:30', status: 'available', revision: 1, parentReason: null, canCancel: false, canReschedule: false, history: [{ action: 'offered', date: '2026-12-20', startTime: '10:00', endTime: '10:30', createdAt: '2026-12-01T10:00:00.000Z' }], ...patch,
});
const page = (items: ParentAppointment[] = [slot()]): ParentAppointmentPage => ({ items, student: { studentId: 'A', enrollmentId: 'enrollment-A', className: 'Grade 8', sectionName: 'A' }, timezone: 'Asia/Karachi', today: '2026-12-10', availabilityThrough: '2027-03-10' });
let tree: Renderer.ReactTestRenderer;
const element = (studentId?: string) => <Screen route={{ key: 'appointments', name: 'ParentAppointments', params: studentId ? { studentId } : undefined }} />;
async function mount(studentId?: string) { await act(async () => { tree = Renderer.create(element(studentId)); }); }
const text = () => JSON.stringify(tree.toJSON());
const button = (title: string) => tree.root.findAllByType(Button).find(node => node.props.title === title)!;
const change = async (label: string, value: string) => act(async () => tree.root.findAllByType(TextInput).find(node => node.props.accessibilityLabel === label)!.props.onChangeText(value));
beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { id: 'parent-A', role: 'parent', fullName: 'Parent', email: 'parent@test.invalid', branchId: 'branch' };
  mockToken = 'token-A';
  mockChildren.mockResolvedValue({ items: [child('A'), child('B')] });
  mockList.mockImplementation(async (_token: string, studentId: string) => page(studentId === 'A' ? [slot()] : []));
  mockBook.mockResolvedValue(slot({ status: 'confirmed', parentReason: 'Discuss progress', canCancel: true }));
  mockCancel.mockResolvedValue(slot({ status: 'cancelled' }));
  mockOperation.mockReturnValue('stable-parent-operation-0001');
});
afterEach(async () => { if (tree) await act(async () => tree.unmount()); });

test('Parent books a verified-child slot only after confirmation and keeps one operation ID for an uncertain retry', async () => {
  await mount('A');
  expect(text()).toContain('Assigned Teacher');
  expect(text()).toContain('Recent history');
  expect(text()).toContain('offered');
  expect(mockList).toHaveBeenLastCalledWith('token-A', 'A');
  await change('Meeting reason', 'Discuss learning progress');
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await act(async () => button('Book appointment').props.onPress());
  const confirm = alert.mock.calls.at(-1)?.[2]?.find(action => action.text === 'Book appointment');
  expect(confirm).toBeDefined();
  mockBook.mockRejectedValueOnce(new Error('network lost'));
  await act(async () => { confirm?.onPress?.(); await Promise.resolve(); await Promise.resolve(); });
  expect(mockBook).toHaveBeenLastCalledWith('token-A', 'A', 'slot-1', expect.objectContaining({ reason: 'Discuss learning progress', clientOperationId: 'stable-parent-operation-0001' }));
  expect(text()).toContain('Appointments could not be loaded');
  mockBook.mockResolvedValueOnce(slot({ status: 'confirmed', parentReason: 'Discuss learning progress', canCancel: true }));
  await act(async () => button('Book appointment').props.onPress());
  const retry = alert.mock.calls.at(-1)?.[2]?.find(action => action.text === 'Book appointment');
  await act(async () => { retry?.onPress?.(); await Promise.resolve(); await Promise.resolve(); });
  expect(mockBook.mock.calls[1][3].clientOperationId).toBe(mockBook.mock.calls[0][3].clientOperationId);
  expect(text()).toContain('Your appointment is confirmed by the school service.');
  alert.mockRestore();
});

test('switching verified children clears the prior child appointments and ignores a late response', async () => {
  let resolveA!: (value: ParentAppointmentPage) => void;
  mockList.mockImplementation((_token: string, studentId: string) => studentId === 'A' ? new Promise(resolve => { resolveA = resolve; }) : Promise.resolve(page([slot({ appointmentId: 'slot-B', teacherName: 'Teacher B', staffName: 'Teacher B' })])));
  await mount('A');
  await act(async () => tree.root.findByType(WorkspaceTabs).props.onSelect('Child B · Grade 8 A'));
  expect(mockList).toHaveBeenLastCalledWith('token-A', 'B');
  expect(text()).toContain('Teacher B');
  await act(async () => resolveA(page([slot({ teacherName: 'STALE TEACHER A', staffName: 'STALE TEACHER A' })])));
  expect(text()).not.toContain('STALE TEACHER A');
  expect(text()).toContain('Teacher B');
});

test('Parent cancellation is explicit and the result is presented only after the server response', async () => {
  mockList.mockResolvedValue(page([slot({ status: 'confirmed', parentReason: 'Discuss progress', canCancel: true })]));
  await mount('A');
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await act(async () => button('Cancel appointment').props.onPress());
  const confirm = alert.mock.calls.at(-1)?.[2]?.find(action => action.text === 'Cancel appointment');
  await act(async () => { confirm?.onPress?.(); await Promise.resolve(); await Promise.resolve(); });
  expect(mockCancel).toHaveBeenCalledWith('token-A', 'A', 'slot-1', expect.objectContaining({ revision: 1, clientOperationId: 'stable-parent-operation-0001' }));
  expect(text()).toContain('Appointment cancelled. The available times have been refreshed.');
  alert.mockRestore();
});

test('409 booking conflict refreshes authoritative slots without claiming success', async () => {
  await mount('A');
  await change('Meeting reason', 'Discuss learning progress');
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockBook.mockRejectedValueOnce(new ApiError(409, 'private conflict detail'));
  await act(async () => button('Book appointment').props.onPress());
  const confirm = alert.mock.calls.at(-1)?.[2]?.find(action => action.text === 'Book appointment');
  await act(async () => { confirm?.onPress?.(); await Promise.resolve(); await Promise.resolve(); });
  expect(mockList).toHaveBeenCalledTimes(2);
  expect(text()).toContain('The appointment changed. Current information has been refreshed');
  expect(text()).not.toContain('Your appointment is confirmed');
  expect(text()).not.toContain('private conflict detail');
  alert.mockRestore();
});

test('account and token changes isolate late Parent appointment responses', async () => {
  let resolveOld!: (value: ParentAppointmentPage) => void;
  mockList.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }));
  await mount('A');
  mockUser = { ...mockUser!, id: 'parent-B' };
  mockToken = 'token-B';
  mockList.mockResolvedValueOnce(page([slot({ appointmentId: 'new-account-slot', teacherName: 'Current Teacher', staffName: 'Current Teacher' })]));
  await act(async () => tree.update(element('A')));
  expect(text()).toContain('Current Teacher');
  await act(async () => resolveOld(page([slot({ teacherName: 'OLD ACCOUNT TEACHER', staffName: 'OLD ACCOUNT TEACHER' })])));
  expect(text()).not.toContain('OLD ACCOUNT TEACHER');
  expect(mockList).toHaveBeenLastCalledWith('token-B', 'A');
});

test('Parent navigation registers the PTM appointments screen', async () => {
  await act(async () => { tree = Renderer.create(<ParentNavigator />); });
  expect(text()).toContain('ParentAppointments');
});
