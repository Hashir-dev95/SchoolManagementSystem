import { apiClient } from '../api/apiClient';

export type CounselorAppointment = {
  appointmentId: string; title: string; date: string; startTime: string; endTime: string;
  status: 'available' | 'confirmed' | 'cancelled' | 'completed' | 'no_show' | 'no_show_corrected';
  revision: number; staffRole: 'counselor'; studentName: string | null; parentReason: string | null;
  privateFollowUp: string | null; history: {action: string; date: string; startTime: string; endTime: string; createdAt: string}[];
};
export type CounselorAppointmentPage = {items: CounselorAppointment[]; timezone: string; today: string; time: string};
const root = '/counselor/appointments';
const read = async <T>(token: string, path: string) => (await apiClient.request<{success: boolean; data: T}>(path, {token})).data;
const write = async <T>(token: string, path: string, body: unknown) => (await apiClient.request<{success: boolean; data: T}>(path, {token, method: 'POST', body})).data;
export const counselorOperationId = () => `counselor_${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
export const counselorAppointmentService = {
  list: (token: string) => read<CounselorAppointmentPage>(token, root),
  get: (token: string, id: string) => read<{items: CounselorAppointment[]}>(token, `${root}/${encodeURIComponent(id)}`),
  offer: (token: string, body: {title: string; date: string; startTime: string; endTime: string; clientOperationId: string}) => write<CounselorAppointment>(token, `${root}/slots`, body),
  act: (token: string, id: string, action: 'cancel' | 'reschedule' | 'complete' | 'no-show' | 'correct-no-show' | 'private-follow-up', body: Record<string, unknown>) => write<CounselorAppointment>(token, `${root}/${encodeURIComponent(id)}/${action}`, body),
};
