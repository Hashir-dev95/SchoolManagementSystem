import { Router } from 'express';
import {
  authenticateToken,
  type AuthenticatedRequest,
} from '../middleware/auth.middleware';
import { requireRole } from '../middleware/rbac.middleware';
import { requireBranchScope } from '../middleware/branch.middleware';
import { requirePermission } from '../middleware/permission.middleware';
import { PERMISSIONS } from '../constants/permissions';
import { writeFailure } from '../utils/request-validation';
import {
  cancelOwnLibraryReservation,
  createLibraryBook,
  createSchoolActivity,
  listOwnActivityRegistrations,
  listOwnLibraryRecords,
  listStaffActivities,
  listStaffLibrary,
  listStudentActivities,
  listStudentLibrary,
  manageLibraryReservation,
  registerForActivity,
  requestLibraryReservation,
  reviewActivityRegistration,
  updateLibraryBook,
  updateSchoolActivity,
  withdrawActivityRegistration,
} from '../services/library-services.service';

const student = Router();
student.use(
  (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  },
  authenticateToken,
  requireRole('student'),
  (req, res, next) => {
    const browse =
      req.method === 'GET' &&
      (req.path === '/library' || req.path === '/activities');
    if (
      (req.method === 'GET' && req.body !== undefined) ||
      (!browse && Object.keys(req.query).length)
    ) {
      res
        .status(400)
        .json({
          success: false,
          message: 'Unsupported service request fields',
        });
      return;
    }
    if (
      req.method === 'POST' &&
      /^\/activities\/[^/]+\/registrations$/.test(req.path) &&
      req.body !== undefined &&
      Object.keys(req.body).length
    ) {
      res
        .status(400)
        .json({ success: false, message: 'Unsupported registration fields' });
      return;
    }
    next();
  },
);
const run =
  (action: (req: AuthenticatedRequest) => Promise<unknown>, status = 200) =>
  async (req: AuthenticatedRequest, res: import('express').Response) => {
    try {
      const data = await action(req);
      res
        .status(status)
        .json({ success: true, ...(status === 201 ? { data } : { data }) });
    } catch (error) {
      writeFailure(res, error);
    }
  };
student.get(
  '/library',
  run(req =>
    listStudentLibrary(req.user, req.query as Record<string, unknown>),
  ),
);
student.get(
  '/library/records',
  run(req => listOwnLibraryRecords(req.user)),
);
student.post(
  '/library/reservations',
  run(req => requestLibraryReservation(req.user, req.body), 201),
);
student.post(
  '/library/reservations/:id/cancel',
  run(req => cancelOwnLibraryReservation(req.user, req.params.id, req.body)),
);
student.get(
  '/activities',
  run(req =>
    listStudentActivities(req.user, req.query as Record<string, unknown>),
  ),
);
student.get(
  '/activities/registrations',
  run(req => listOwnActivityRegistrations(req.user)),
);
student.post(
  '/activities/:id/registrations',
  run(req => registerForActivity(req.user, req.params.id), 201),
);
student.post(
  '/activities/registrations/:id/withdraw',
  run(req => withdrawActivityRegistration(req.user, req.params.id, req.body)),
);

const staff = Router();
staff.use(
  (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  },
  authenticateToken,
  requireRole('principal'),
  requirePermission(PERMISSIONS.STUDENT_SERVICES_MANAGE),
  requireBranchScope,
  (req, res, next) => {
    if (
      Object.keys(req.query).length ||
      (req.method === 'GET' && req.body !== undefined)
    ) {
      res
        .status(400)
        .json({
          success: false,
          message: 'Unsupported service request fields',
        });
      return;
    }
    next();
  },
);
staff.get(
  '/library',
  run(req => listStaffLibrary(req.user)),
);
staff.post(
  '/library/books',
  run(req => createLibraryBook(req.user, req.body), 201),
);
staff.patch(
  '/library/books/:id',
  run(req => updateLibraryBook(req.user, req.params.id, req.body)),
);
for (const action of ['approve', 'reject', 'issue', 'return'] as const)
  staff.post(
    `/library/reservations/:id/${action}`,
    run(req =>
      manageLibraryReservation(req.user, req.params.id, req.body, action),
    ),
  );
staff.get(
  '/activities',
  run(req => listStaffActivities(req.user)),
);
staff.post(
  '/activities',
  run(req => createSchoolActivity(req.user, req.body), 201),
);
staff.patch(
  '/activities/:id',
  run(req => updateSchoolActivity(req.user, req.params.id, req.body)),
);
staff.post(
  '/activities/registrations/:id/review',
  run(req =>
    reviewActivityRegistration(req.user, req.params.id, req.body, 'review'),
  ),
);
staff.post(
  '/activities/registrations/:id/reject',
  run(req =>
    reviewActivityRegistration(req.user, req.params.id, req.body, 'reject'),
  ),
);
export const studentServicesRouter = student;
export const principalStudentServicesRouter = staff;
