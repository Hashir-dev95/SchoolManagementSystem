import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { Alert, TextInput } from 'react-native';
import Screen from '../src/screens/principal/PrincipalAppointmentsScreen';
import { Button } from '../src/components/hiraDashboard';
import type { User } from '../src/types/auth';
import type { PrincipalAppointment } from '../src/services/principal/appointmentService';
import { ApiError } from '../src/services/api/apiClient';

let mockUser: User | null, mockToken: string | null;
const mockList = jest.fn(), mockOffer = jest.fn(), mockAct = jest.fn(), mockOperation = jest.fn();
jest.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: mockUser, accessToken: mockToken }) }));
jest.mock('../src/services/principal/appointmentService', () => ({
  principalAppointmentService: { list: (...args: unknown[]) => mockList(...args), offer: (...args: unknown[]) => mockOffer(...args), act: (...args: unknown[]) => mockAct(...args) },
  principalAppointmentOperationId: () => mockOperation(),
}));

const appointment = (patch: Partial<PrincipalAppointment> = {}): PrincipalAppointment => ({
  appointmentId: 'appointment-1', staffName: 'Principal', staffRole: 'principal', title: 'Parent meeting',
  date: '2026-12-20', startTime: '10:00', endTime: '10:30', status: 'confirmed', revision: 4,
  studentName: 'Synthetic student', parentReason: 'Discuss learning', history: [{ action: 'booked', date: '2026-12-20', startTime: '10:00', endTime: '10:30', createdAt: '2026-12-01T10:00:00.000Z' }], ...patch,
});
let tree: Renderer.ReactTestRenderer;
const element = () => <Screen />;
async function mount() { await act(async () => { tree = Renderer.create(element()); }); }
const text = () => JSON.stringify(tree.toJSON());
const button = (title: string) => tree.root.findAllByType(Button).find(node => node.props.title === title)!;
const input = (label: string) => tree.root.findAllByType(TextInput).find(node => node.props.accessibilityLabel === label)!;
beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { id: 'principal-A', role: 'principal', fullName: 'Principal', email: 'principal@test.invalid', branchId: 'branch-A' };
  mockToken = 'token-A';
  mockList.mockResolvedValue({ items: [appointment()], timezone: 'Asia/Karachi', today: '2026-12-10' });
  mockOffer.mockResolvedValue(appointment({ status: 'available' }));
  mockAct.mockResolvedValue(appointment({ status: 'no_show' }));
  mockOperation.mockReturnValue('stable-principal-operation-0001');
});
afterEach(async () => { if (tree) await act(async () => tree.unmount()); });

test('Principal publishes only through the authenticated own-appointments service and reuses an operation ID after uncertain response', async () => {
  await mount();
  await act(async () => {
    input('Meeting date').props.onChangeText('2026-12-22');
    input('Meeting start time').props.onChangeText('11:00');
    input('Meeting end time').props.onChangeText('11:30');
  });
  mockOffer.mockRejectedValueOnce(new Error('network lost'));
  await act(async () => button('Publish availability').props.onPress());
  mockOffer.mockResolvedValueOnce(appointment({ status: 'available' }));
  await act(async () => button('Publish availability').props.onPress());
  expect(mockOffer).toHaveBeenNthCalledWith(1, 'token-A', expect.objectContaining({ title: 'Parent meeting', date: '2026-12-22', clientOperationId: 'stable-principal-operation-0001' }));
  expect(mockOffer.mock.calls[1][1].clientOperationId).toBe(mockOffer.mock.calls[0][1].clientOperationId);
  expect(text()).toContain('Appointment status does not change attendance or authorize physical release.');
  expect(text()).toContain('Recent history');
  expect(text()).toContain('booked');
});

test('409 no-show conflict refreshes authoritative appointments and requires explicit confirmation', async () => {
  await mount();
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await act(async () => button('Record no-show after meeting ends').props.onPress());
  expect(mockAct).not.toHaveBeenCalled();
  await act(async () => input('No-show reason').props.onChangeText('Meeting did not take place'));
  await act(async () => button('Record no-show after meeting ends').props.onPress());
  const confirm = alert.mock.calls.at(-1)?.[2]?.find(action => action.text === 'Record no-show');
  mockAct.mockRejectedValueOnce(new ApiError(409, 'private conflict detail'));
  await act(async () => { confirm?.onPress?.(); await Promise.resolve(); await Promise.resolve(); });
  expect(mockAct).toHaveBeenCalledWith('token-A', 'appointment-1', 'no-show', expect.objectContaining({ revision: 4, clientOperationId: expect.any(String), reason: 'Meeting did not take place' }));
  expect(mockList).toHaveBeenCalledTimes(2);
  expect(text()).toContain('The appointment changed. Refresh and review the current record.');
  expect(text()).not.toContain('private conflict detail');
  alert.mockRestore();
});

test('account switch clears prior Principal records and ignores a late response', async () => {
  let resolveOld!: (value: { items: PrincipalAppointment[]; timezone: string; today: string }) => void;
  mockList.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }));
  await mount();
  mockUser = { ...mockUser!, id: 'principal-B', branchId: 'branch-B' };
  mockToken = 'token-B';
  mockList.mockResolvedValueOnce({ items: [appointment({ appointmentId: 'new-branch', studentName: 'Current scope student' })], timezone: 'Asia/Karachi', today: '2026-12-10' });
  await act(async () => tree.update(element()));
  expect(text()).toContain('Current scope student');
  await act(async () => resolveOld({ items: [appointment({ studentName: 'STALE BRANCH STUDENT' })], timezone: 'Asia/Karachi', today: '2026-12-10' }));
  expect(text()).not.toContain('STALE BRANCH STUDENT');
  expect(mockList).toHaveBeenLastCalledWith('token-B');
});
