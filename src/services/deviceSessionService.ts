import {apiClient} from './api/apiClient';

export interface DeviceSession {
  sessionId: string;
  label: 'School app session';
  createdAt: string;
  current: boolean;
  revoked: boolean;
  revokedAt: string | null;
}

export interface DeviceSessionList {
  items: DeviceSession[];
  total: number;
  currentSessionPolicy: 'sign_out_only';
}

export const deviceSessionService = {
  list: async (token: string) => (await apiClient.request<{
    success: boolean;
    data: DeviceSessionList;
  }>('/account/device-sessions', {token})).data,
  revoke: async (token: string, sessionId: string) => (await apiClient.request<{
    success: boolean;
    data: DeviceSession;
  }>(`/account/device-sessions/${encodeURIComponent(sessionId)}/revoke`, {
    token,
    method: 'POST',
    body: {},
  })).data,
};
