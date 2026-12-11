import { apiClient } from '../api/apiClient';

export type PrincipalAppointment = {
  appointmentId: string; staffName: string; staffRole: 'principal'; title: string;
  date: string; startTime: string; endTime: string;
  status: 'available' | 'confirmed' | 'cancelled' | 'completed' | 'no_show' | 'no_show_corrected';
  revision: number; studentName: string | null; parentReason: string | null;
  history: { action: string; date: string; startTime: string; endTime: string; createdAt: string }[];
};
const root = '/principal/appointments';
const read = async <T>(token: string, path: string) => (await apiClient.request<{success: boolean; data: T}>(path, {token})).data;
const write = async <T>(token: string, path: string, body: unknown) => (await apiClient.request<{success: boolean; data: T}>(path, {token, method: 'POST', body})).data;
export const principalAppointmentOperationId = () => `principal_ptm_${Date.now()}_${Math.random().toString(36).slice(2)}`;
export const principalAppointmentService = {
  list: (token: string) => read<{items: PrincipalAppointment[]; timezone: string; today: string}>(token, root),
  get: (token: string, id: string) => read<PrincipalAppointment>(token, `${root}/${encodeURIComponent(id)}`),
  offer: (token: string, body: {title: string; date: string; startTime: string; endTime: string; clientOperationId: string}) => write<PrincipalAppointment>(token, `${root}/slots`, body),
  act: (token: string, id: string, action: 'cancel' | 'reschedule' | 'complete' | 'no-show' | 'correct-no-show', body: Record<string, unknown>) => write<PrincipalAppointment>(token, `${root}/${encodeURIComponent(id)}/${action}`, body),
};
