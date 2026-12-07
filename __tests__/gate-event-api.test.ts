import { apiClient } from '../src/services/api/apiClient';
import { gateEventService } from '../src/services/gate/gateEventService';
jest.mock('../src/services/api/apiClient', () => ({
  apiClient: { request: jest.fn() },
}));
const request = apiClient.request as jest.Mock;
beforeEach(() =>
  request.mockReset().mockResolvedValue({ data: { items: [] } }),
);
test('canonical role routes use the authenticated client and encode identifiers', async () => {
  await gateEventService.parent('token', 'synthetic child');
  expect(request).toHaveBeenLastCalledWith(
    '/parent/me/children/synthetic%20child/gate-events',
    { token: 'token' },
  );
  await gateEventService.principal('token');
  expect(request).toHaveBeenLastCalledWith('/principal/gate-events', {
    token: 'token',
  });
  await gateEventService.students('token', {
    gateId: 'gate',
    assignmentId: 'assignment',
    name: 'Synthetic',
  });
  expect(request).toHaveBeenLastCalledWith(
    '/gate/observations?gateId=gate&assignmentId=assignment',
    { token: 'token' },
  );
});
test('record command preserves enrollment, explicit type and operation identity without client attribution', async () => {
  const body = {
    studentId: 'student',
    enrollmentId: 'enrollment',
    type: 'entry_observed' as const,
    clientOperationId: 'operation',
  };
  await gateEventService.record(
    'token',
    { gateId: 'gate', assignmentId: 'assignment', name: 'Synthetic' },
    body,
  );
  expect(request).toHaveBeenCalledWith('/gate/observations/gate/assignment', {
    token: 'token',
    method: 'POST',
    body,
  });
  expect(body).not.toHaveProperty('operatorId');
  expect(body).not.toHaveProperty('recordedAt');
});
