import {apiClient} from '../src/services/api/apiClient';
import {assignedSupportTaskService} from '../src/services/teacher/assignedSupportTaskService';

jest.mock('../src/services/api/apiClient', () => ({apiClient: {request: jest.fn()}}));

describe('assigned support task API contract', () => {
  beforeEach(() => jest.clearAllMocks());

  test('lists only approved filters through the authenticated Teacher route', async () => {
    jest.mocked(apiClient.request).mockResolvedValue({success: true, data: []});
    await assignedSupportTaskService.list('token', {status: 'pending', priority: 'high', search: 'room & keys'});
    expect(apiClient.request).toHaveBeenCalledWith(
      '/teacher/assigned-support-tasks?status=pending&priority=high&search=room+%26+keys', {token: 'token'},
    );
  });

  test('uses authenticated exact detail and action paths with minimal payload', async () => {
    jest.mocked(apiClient.request).mockResolvedValue({success: true, data: {}});
    await assignedSupportTaskService.detail('token', 'task/one');
    expect(apiClient.request).toHaveBeenLastCalledWith('/teacher/assigned-support-tasks/task%2Fone', {token: 'token'});
    await assignedSupportTaskService.act('token', 'task-one', 'complete');
    expect(apiClient.request).toHaveBeenLastCalledWith('/teacher/assigned-support-tasks/task-one', {
      method: 'PATCH', token: 'token', body: {action: 'complete'},
    });
  });
});
