import { apiClient } from '../src/services/api/apiClient';
import { studentServices } from '../src/services/student/studentServices';
import { staffStudentServices } from '../src/services/admin/studentServices';

const request = jest.spyOn(apiClient, 'request');
beforeEach(() => {
  jest.clearAllMocks();
  request.mockResolvedValue({
    success: true,
    data: { items: [], reservations: [], loans: [] },
  });
});

test('Student library APIs use the authenticated service contract and bounded search', async () => {
  await studentServices.library('session-token', 'science reader');
  expect(request).toHaveBeenCalledWith(
    '/student/services/library?q=science%20reader',
    { token: 'session-token', method: 'GET' },
  );
  await studentServices.reserve('session-token', 'book-id');
  expect(request).toHaveBeenLastCalledWith(
    '/student/services/library/reservations',
    { token: 'session-token', method: 'POST', body: { bookId: 'book-id' } },
  );
});

test('Student actions preserve exact revision fences and activity consent remains a server status', async () => {
  const record = { id: 'reservation-id', revision: 4 } as Parameters<
    typeof studentServices.cancelReservation
  >[1];
  await studentServices.cancelReservation('session-token', record);
  expect(request).toHaveBeenCalledWith(
    '/student/services/library/reservations/reservation-id/cancel',
    { token: 'session-token', method: 'POST', body: { expectedRevision: 4 } },
  );
  await studentServices.register('session-token', 'activity-id');
  expect(request).toHaveBeenLastCalledWith(
    '/student/services/activities/activity-id/registrations',
    { token: 'session-token', method: 'POST', body: {} },
  );
});

test('Principal catalog maintenance and circulation actions carry current revisions', async () => {
  const book = { id: 'book-id', revision: 5 } as Parameters<
    typeof staffStudentServices.updateBook
  >[1];
  await staffStudentServices.updateBook('principal-token', book, {
    totalCopies: 3,
  });
  expect(request).toHaveBeenCalledWith(
    '/principal/student-services/library/books/book-id',
    {
      token: 'principal-token',
      method: 'PATCH',
      body: { totalCopies: 3, expectedRevision: 5 },
    },
  );
  await staffStudentServices.manageReservation(
    'principal-token',
    'reservation-id',
    'issue',
    2,
    '2027-01-20T15:00:00.000Z',
  );
  expect(request).toHaveBeenLastCalledWith(
    '/principal/student-services/library/reservations/reservation-id/issue',
    {
      token: 'principal-token',
      method: 'POST',
      body: { expectedRevision: 2, dueAt: '2027-01-20T15:00:00.000Z' },
    },
  );
});
