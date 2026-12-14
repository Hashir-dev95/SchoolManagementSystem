import {apiClient} from '../api/apiClient';

export type AssignedSupportTaskStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';
export type AssignedSupportTaskPriority = 'low' | 'normal' | 'high' | 'urgent';
export type AssignedSupportTaskAction = 'start' | 'complete';

export interface AssignedSupportTask {
  id: string;
  title: string;
  description?: string;
  priority: AssignedSupportTaskPriority;
  status: AssignedSupportTaskStatus;
  dueDate: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  assignedBy: string | null;
  history: Array<{action: AssignedSupportTaskAction | 'cancel'; createdAt: string; actor: string | null}>;
  capabilities: {allowedActions: AssignedSupportTaskAction[]};
}

interface Envelope<T> {success: boolean; message?: string; data: T}

export const assignedSupportTaskService = {
  async list(token: string, filters: {status?: AssignedSupportTaskStatus; priority?: AssignedSupportTaskPriority; search?: string} = {}) {
    const params = new URLSearchParams();
    if (filters.status) params.set('status', filters.status);
    if (filters.priority) params.set('priority', filters.priority);
    if (filters.search) params.set('search', filters.search);
    const query = params.toString();
    const suffix = query ? `?${query}` : '';
    const response = await apiClient.request<Envelope<AssignedSupportTask[]>>(
      `/teacher/assigned-support-tasks${suffix}`, {token},
    );
    return response.data;
  },
  async detail(token: string, taskId: string) {
    const response = await apiClient.request<Envelope<AssignedSupportTask>>(
      `/teacher/assigned-support-tasks/${encodeURIComponent(taskId)}`, {token},
    );
    return response.data;
  },
  async act(token: string, taskId: string, action: AssignedSupportTaskAction) {
    const response = await apiClient.request<Envelope<AssignedSupportTask>>(
      `/teacher/assigned-support-tasks/${encodeURIComponent(taskId)}`, {
        method: 'PATCH', token, body: {action},
      },
    );
    return response.data;
  },
};
