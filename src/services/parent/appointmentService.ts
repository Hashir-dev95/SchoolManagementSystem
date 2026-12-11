import { apiClient } from '../api/apiClient';

export type ParentAppointment = {
  appointmentId: string;
  teacherName: string;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  status: 'available' | 'confirmed' | 'cancelled' | 'completed' | 'no_show' | 'no_show_corrected';
  staffName: string;
  staffRole: 'teacher' | 'principal' | 'counselor';
  revision: number;
  parentReason: string | null;
  canCancel: boolean;
  canReschedule: boolean;
  history: { action: string; date: string; startTime: string; endTime: string; createdAt: string }[];
};
export type ParentAppointmentPage = {
  items: ParentAppointment[];
  student: { studentId: string; enrollmentId: string; className: string; sectionName: string };
  timezone: string;
  today: string;
  availabilityThrough: string;
};
const path = (studentId: string) => `/parent/me/children/${encodeURIComponent(studentId)}/appointments`;
const read = async <T>(token: string, url: string) => (await apiClient.request<{ success: boolean; data: T }>(url, { token })).data;
const write = async <T>(token: string, url: string, body: unknown) => (await apiClient.request<{ success: boolean; data: T }>(url, { token, method: 'POST', body })).data;
export const parentAppointmentOperationId = () => `ptm_${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
export const parentAppointmentService = {
  list: (token: string, studentId: string) => read<ParentAppointmentPage>(token, path(studentId)),
  book: (token: string, studentId: string, appointmentId: string, body: { revision: number; clientOperationId: string; reason: string }) => write<ParentAppointment>(token, `${path(studentId)}/${encodeURIComponent(appointmentId)}/book`, body),
  cancel: (token: string, studentId: string, appointmentId: string, body: { revision: number; clientOperationId: string }) => write<ParentAppointment>(token, `${path(studentId)}/${encodeURIComponent(appointmentId)}/cancel`, body),
  reschedule: (token: string, studentId: string, appointmentId: string, body: { revision: number; replacementAppointmentId: string; clientOperationId: string }) => write<ParentAppointment>(token, `${path(studentId)}/${encodeURIComponent(appointmentId)}/reschedule`, body),
};
