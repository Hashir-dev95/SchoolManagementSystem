import { apiClient } from '../api/apiClient';

export type LibraryBook = Readonly<{
  id: string;
  title: string;
  author: string;
  description: string;
  totalCopies: number;
  availableCopies: number;
  isAvailable: boolean;
  revision: number;
}>;
export type LibraryRecord = Readonly<{
  id: string;
  bookId: string;
  status: string;
  revision: number;
  dueAt: string | null;
  history: ReadonlyArray<{ action: string; at: string; note: string }>;
  book: { title: string; author: string };
}>;
export type SchoolActivity = Readonly<{
  id: string;
  title: string;
  description: string;
  startsAt: string;
  registrationClosesAt: string;
  capacity: number;
  availableSeats: number;
  isOpen: boolean;
  revision: number;
  registrationStatus: string | null;
}>;
export type ActivityRegistration = Readonly<{
  id: string;
  activityId: string;
  status: string;
  revision: number;
  history: ReadonlyArray<{ action: string; at: string; note: string }>;
  activity: { title: string; startsAt: string };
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
export const studentServices = {
  library: (token: string, q = '') =>
    call<{
      items: LibraryBook[];
      nextCursor: string | null;
      enrollmentId: string;
    }>(
      token,
      `/student/services/library${q ? `?q=${encodeURIComponent(q)}` : ''}`,
    ),
  libraryRecords: (token: string) =>
    call<{ reservations: LibraryRecord[]; loans: LibraryRecord[] }>(
      token,
      '/student/services/library/records',
    ),
  reserve: (token: string, bookId: string) =>
    call<LibraryRecord>(
      token,
      '/student/services/library/reservations',
      'POST',
      { bookId },
    ),
  cancelReservation: (token: string, row: LibraryRecord) =>
    call<LibraryRecord>(
      token,
      `/student/services/library/reservations/${encodeURIComponent(
        row.id,
      )}/cancel`,
      'POST',
      { expectedRevision: row.revision },
    ),
  activities: (token: string, q = '') =>
    call<{ items: SchoolActivity[]; nextCursor: string | null }>(
      token,
      `/student/services/activities${q ? `?q=${encodeURIComponent(q)}` : ''}`,
    ),
  registrations: (token: string) =>
    call<{ items: ActivityRegistration[] }>(
      token,
      '/student/services/activities/registrations',
    ),
  register: (token: string, id: string) =>
    call(
      token,
      `/student/services/activities/${encodeURIComponent(id)}/registrations`,
      'POST',
      {},
    ),
  withdraw: (token: string, row: ActivityRegistration) =>
    call(
      token,
      `/student/services/activities/registrations/${encodeURIComponent(
        row.id,
      )}/withdraw`,
      'POST',
      { expectedRevision: row.revision },
    ),
};
