import { apiClient } from '../src/services/api/apiClient';
import { principalAppointmentService } from '../src/services/principal/appointmentService';

jest.mock('../src/services/api/apiClient', () => ({ apiClient: { request: jest.fn() } }));
const request = jest.mocked(apiClient.request);

beforeEach(() => { request.mockReset(); request.mockResolvedValue({ success: true, data: {} } as never); });

test('Principal appointment reads and writes use authenticated canonical routes and preserve revisions and operation IDs', async () => {
  await principalAppointmentService.list('token-A');
  await principalAppointmentService.get('token-A', 'appointment/1');
  await principalAppointmentService.offer('token-A', { title: 'Parent meeting', date: '2026-12-20', startTime: '10:00', endTime: '10:30', clientOperationId: 'offer-operation-0001' });
  await principalAppointmentService.act('token-A', 'appointment/1', 'no-show', { revision: 7, clientOperationId: 'noshow-operation-0001', reason: 'Meeting did not take place' });

  expect(request).toHaveBeenNthCalledWith(1, '/principal/appointments', { token: 'token-A' });
  expect(request).toHaveBeenNthCalledWith(2, '/principal/appointments/appointment%2F1', { token: 'token-A' });
  expect(request).toHaveBeenNthCalledWith(3, '/principal/appointments/slots', expect.objectContaining({
    token: 'token-A', method: 'POST', body: { title: 'Parent meeting', date: '2026-12-20', startTime: '10:00', endTime: '10:30', clientOperationId: 'offer-operation-0001' },
  }));
  expect(request).toHaveBeenNthCalledWith(4, '/principal/appointments/appointment%2F1/no-show', {
    token: 'token-A', method: 'POST', body: { revision: 7, clientOperationId: 'noshow-operation-0001', reason: 'Meeting did not take place' },
  });
});
