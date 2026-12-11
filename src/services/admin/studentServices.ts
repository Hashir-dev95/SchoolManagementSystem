import { apiClient } from '../api/apiClient';
import type { LibraryBook, LibraryRecord } from '../student/studentServices';
export type StaffActivity = Readonly<{
  id: string;
  title: string;
  description: string;
  startsAt: string;
  registrationClosesAt: string;
  capacity: number;
  availableSeats: number;
  isOpen: boolean;
  revision: number;
}>;
export type StaffRegistration = Readonly<{
  id: string;
  activityId: string;
  status: string;
  revision: number;
  history: ReadonlyArray<{ action: string; at: string; note: string }>;
}>;
type Envelope<T> = { success: boolean; data: T };
const call = async <T>(
  token: string,
  path: string,
  method: 'GET' | 'POST' | 'PATCH' = 'GET',
  body?: unknown,
) =>
  (
    await apiClient.request<Envelope<T>>(path, {
      token,
      method,
      ...(body === undefined ? {} : { body }),
    })
  ).data;
export const staffStudentServices = {
  library: (token: string) =>
    call<{
      books: LibraryBook[];
      reservations: Array<
        LibraryRecord & {
          student: { name: string; admissionNumber: string } | null;
        }
      >;
    }>(token, '/principal/student-services/library'),
  createBook: (
    token: string,
    body: {
      title: string;
      author: string;
      description: string;
      totalCopies: number;
    },
  ) =>
    call<LibraryBook>(
      token,
      '/principal/student-services/library/books',
      'POST',
      body,
    ),
  updateBook: (
    token: string,
    row: LibraryBook,
    changes: { totalCopies?: number; isAvailable?: boolean },
  ) =>
    call<LibraryBook>(
      token,
      `/principal/student-services/library/books/${encodeURIComponent(row.id)}`,
      'PATCH',
      { ...changes, expectedRevision: row.revision },
    ),
  manageReservation: (
    token: string,
    id: string,
    action: 'approve' | 'reject' | 'issue' | 'return',
    expectedRevision: number,
    dueAt?: string,
  ) =>
    call(
      token,
      `/principal/student-services/library/reservations/${encodeURIComponent(
        id,
      )}/${action}`,
      'POST',
      { expectedRevision, ...(dueAt ? { dueAt } : {}) },
    ),
  activities: (token: string) =>
    call<{ activities: StaffActivity[]; registrations: StaffRegistration[] }>(
      token,
      '/principal/student-services/activities',
    ),
  createActivity: (
    token: string,
    body: {
      title: string;
      description: string;
      startsAt: string;
      registrationClosesAt: string;
      capacity: number;
    },
  ) => call(token, '/principal/student-services/activities', 'POST', body),
  updateActivity: (token: string, row: StaffActivity, isOpen: boolean) =>
    call(
      token,
      `/principal/student-services/activities/${encodeURIComponent(row.id)}`,
      'PATCH',
      { isOpen, expectedRevision: row.revision },
    ),
  review: (
    token: string,
    id: string,
    action: 'review' | 'reject',
    expectedRevision: number,
  ) =>
    call(
      token,
      `/principal/student-services/activities/registrations/${encodeURIComponent(
        id,
      )}/${action}`,
      'POST',
      { expectedRevision },
    ),
};
