import { apiClient } from '../src/services/api/apiClient';
import { parentAppointmentService } from '../src/services/parent/appointmentService';

jest.mock('../src/services/api/apiClient', () => ({ apiClient: { request: jest.fn() } }));
const request = jest.mocked(apiClient.request);
beforeEach(() => request.mockReset().mockResolvedValue({ success: true, data: {} }));

test('Parent appointment transport uses canonical child-scoped authenticated routes and exact lifecycle payloads', async () => {
  await parentAppointmentService.list('session-token', 'student/one');
  await parentAppointmentService.book('session-token', 'student/one', 'slot/one', {
    revision: 4,
    clientOperationId: 'book_operation_12345',
    reason: 'Discuss learning progress',
  });
  await parentAppointmentService.cancel('session-token', 'student/one', 'slot/one', {
    revision: 5,
    clientOperationId: 'cancel_operation_12345',
  });
  expect(request.mock.calls).toEqual([
    ['/parent/me/children/student%2Fone/appointments', { token: 'session-token' }],
    ['/parent/me/children/student%2Fone/appointments/slot%2Fone/book', {
      token: 'session-token',
      method: 'POST',
      body: { revision: 4, clientOperationId: 'book_operation_12345', reason: 'Discuss learning progress' },
    }],
    ['/parent/me/children/student%2Fone/appointments/slot%2Fone/cancel', {
      token: 'session-token',
      method: 'POST',
      body: { revision: 5, clientOperationId: 'cancel_operation_12345' },
    }],
  ]);
});
