import { apiClient } from '../src/services/api/apiClient';
import { counselorAppointmentService } from '../src/services/counselor/appointmentService';

jest.mock('react-native-blob-util', () => ({ default: { fs: { dirs: { CacheDir: '/cache' } } }, getUUID: () => 'uuid' }));
jest.mock('../src/services/api/apiConfig', () => ({ getApiBaseUrl: () => 'https://school.test/api' }));
jest.mock('../src/services/api/apiClient', () => ({ apiClient: { request: jest.fn() } }));

const request = jest.mocked(apiClient.request);
beforeEach(() => { request.mockReset(); });

test('Counselor reads, availability and lifecycle actions use canonical authenticated routes and exact payloads', async () => {
  request.mockResolvedValue({ success: true, data: { items: [], timezone: 'Asia/Karachi', today: '2026-12-10', time: '10:00' } });
  await counselorAppointmentService.list('session-token');
  expect(request).toHaveBeenLastCalledWith('/counselor/appointments', { token: 'session-token' });
  await counselorAppointmentService.get('session-token', 'appointment/one');
  expect(request).toHaveBeenLastCalledWith('/counselor/appointments/appointment%2Fone', { token: 'session-token' });
  const slot = { title: 'Availability', date: '2026-12-20', startTime: '10:00', endTime: '10:30', clientOperationId: 'stable_slot_operation_01' };
  await counselorAppointmentService.offer('session-token', slot);
  expect(request).toHaveBeenLastCalledWith('/counselor/appointments/slots', { token: 'session-token', method: 'POST', body: slot });
  const change = { revision: 7, privateFollowUp: 'Synthetic note', clientOperationId: 'stable_note_operation_01' };
  await counselorAppointmentService.act('session-token', 'appointment-1', 'private-follow-up', change);
  expect(request).toHaveBeenLastCalledWith('/counselor/appointments/appointment-1/private-follow-up', { token: 'session-token', method: 'POST', body: change });
});
