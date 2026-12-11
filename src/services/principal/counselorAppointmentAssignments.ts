import { apiClient } from '../api/apiClient';

export type CounselorOption = { counselorId: string; fullName: string };
export type CounselorStudentOption = { studentId: string; studentName: string; enrollmentId: string; className: string; sectionName: string };
export type CounselorAssignment = { assignmentId: string; counselorId: string; studentId: string; enrollmentId: string; status: 'active' | 'revoked'; revision: number; history: { action: string; createdAt: string }[] };
const read = async <T>(token: string, path: string) => (await apiClient.request<{success: boolean; data: T}>(path, {token})).data;
const write = async <T>(token: string, path: string, body: unknown) => (await apiClient.request<{success: boolean; data: T}>(path, {token, method: 'POST', body})).data;
const root = '/principal/counselor-appointment-assignments';
export const counselorAppointmentAssignments = {
  options: (token: string) => read<{ counselors: CounselorOption[]; students: CounselorStudentOption[] }>(token, `${root}/options`),
  list: (token: string) => read<{items: CounselorAssignment[]}>(token, root),
  assign: (token: string, counselorId: string, studentId: string, enrollmentId: string) => write<CounselorAssignment>(token, root, {counselorId, studentId, enrollmentId}),
  revoke: (token: string, assignmentId: string, revision: number) => write<CounselorAssignment>(token, `${root}/${encodeURIComponent(assignmentId)}/revoke`, {revision}),
};
