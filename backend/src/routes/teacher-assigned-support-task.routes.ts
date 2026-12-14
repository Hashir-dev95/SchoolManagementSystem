import {Router} from 'express';
import {authenticateToken} from '../middleware/auth.middleware';
import {requireBranchScope} from '../middleware/branch.middleware';
import {requireRole} from '../middleware/rbac.middleware';
import {
  getAssignedSupportTaskController,
  getAssignedSupportTasksController,
  processAssignedSupportTaskActionController,
} from '../controllers/principal-task.controller';

const router = Router();
router.use((_req, res, next) => {res.setHeader('Cache-Control', 'no-store'); next();});
router.use(authenticateToken, requireRole('teacher'), requireBranchScope);
router.get('/', getAssignedSupportTasksController);
router.get('/:taskId', getAssignedSupportTaskController);
router.patch('/:taskId', processAssignedSupportTaskActionController);

export default router;
