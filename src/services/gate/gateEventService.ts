import { apiClient } from '../api/apiClient';
export type GateObservation = {
  studentName?: string;
  id: string;
  studentId: string;
  enrollmentId: string;
  type: 'entry_observed' | 'entry_retracted';
  recordedAt: string;
  correctsEventId: string | null;
};
export type GateHistory = {
  items: GateObservation[];
  lastConfirmedEvent?: GateObservation | null;
  physicalReleaseAllowed: false;
};
export type GateAssignment = {
  gateId: string;
  assignmentId: string;
  name: string;
};
export type GateStudent = {
  studentId: string;
  enrollmentId: string;
  name: string;
};
export type GateCommand = {
  studentId: string;
  enrollmentId: string;
  type: 'entry_observed' | 'entry_retracted';
  clientOperationId: string;
  correctsEventId?: string;
  reason?: string;
};
const read = async <T>(token: string, path: string) =>
  (await apiClient.request<{ data: T }>(path, { token })).data;
export const gateEventService = {
  history: (token: string, a: GateAssignment, s: GateStudent) =>
    read<GateHistory>(
      token,
      '/gate/observations/' +
        encodeURIComponent(a.gateId) +
        '/' +
        encodeURIComponent(a.assignmentId) +
        '/students/' +
        encodeURIComponent(s.studentId) +
        '?enrollmentId=' +
        encodeURIComponent(s.enrollmentId),
    ),
  parent: (token: string, studentId: string) =>
    read<GateHistory>(
      token,
      '/parent/me/children/' + encodeURIComponent(studentId) + '/gate-events',
    ),
  principal: (token: string) =>
    read<GateHistory>(token, '/principal/gate-events'),
  assignments: (token: string) =>
    read<{ assignments: GateAssignment[] }>(token, '/gate/observations'),
  students: (token: string, a: GateAssignment) =>
    read<{ students: GateStudent[] }>(
      token,
      '/gate/observations?gateId=' +
        encodeURIComponent(a.gateId) +
        '&assignmentId=' +
        encodeURIComponent(a.assignmentId),
    ),
  record: async (token: string, a: GateAssignment, body: GateCommand) =>
    (
      await apiClient.request<{ data: GateObservation }>(
        '/gate/observations/' +
          encodeURIComponent(a.gateId) +
          '/' +
          encodeURIComponent(a.assignmentId),
        { token, method: 'POST', body },
      )
    ).data,
};
