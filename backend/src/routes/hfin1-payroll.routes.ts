import { Router, type Response } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../middleware/auth.middleware';
import { RequestContractError } from '../utils/request-validation';
import * as payroll from '../services/hfin1-payroll.service';

const router = Router();
router.use(authenticateToken, (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

const context = (req: AuthenticatedRequest) => ({
  identity: req.user,
  token: req.headers.authorization?.slice(7) ?? '',
});
const endpoint = (run: (req: AuthenticatedRequest) => Promise<unknown>, success = 200) =>
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const data = await run(req);
      res.status(success).json({ success: true, data });
    } catch (error) {
      const status = error instanceof RequestContractError ? error.status : 500;
      const message = error instanceof RequestContractError
        ? error.message
        : 'Payroll operation is unavailable. Please retry.';
      res.status(status).json({ success: false, message });
    }
  };

router.get('/capabilities', endpoint(req => payroll.hfin1Capabilities(context(req).identity, context(req).token, req.query.branchId)));
router.get('/employment-candidates', endpoint(req => payroll.listEmploymentCandidates(context(req).identity, context(req).token, req.query)));
router.get('/employments', endpoint(req => payroll.listEmployment(context(req).identity, context(req).token, req.query)));
router.get('/employments/:employmentId', endpoint(req => payroll.getEmployment(context(req).identity, context(req).token, req.params.employmentId, req.query.branchId)));
router.post('/employments', endpoint(req => payroll.prepareEmployment(context(req).identity, context(req).token, req.body), 201));
router.post('/employments/:employmentId/submit', endpoint(req => payroll.submitEmployment(context(req).identity, context(req).token, req.params.employmentId, req.body)));
router.post('/employments/:employmentId/decision', endpoint(req => payroll.decideEmployment(context(req).identity, context(req).token, req.params.employmentId, req.body)));
router.post('/employments/:employmentId/terminate', endpoint(req => payroll.terminateEmployment(context(req).identity, context(req).token, req.params.employmentId, req.body)));
router.get('/compensation-components', endpoint(req => payroll.listConfiguredCompensationComponents(context(req).identity, context(req).token)));
router.get('/employments/:employmentId/compensation', endpoint(req => payroll.listCompensation(context(req).identity, context(req).token, { ...req.query, employmentId: req.params.employmentId })));
router.post('/compensation', endpoint(req => payroll.prepareCompensation(context(req).identity, context(req).token, req.body), 201));
router.post('/compensation/:compensationId/submit', endpoint(req => payroll.submitCompensation(context(req).identity, context(req).token, req.params.compensationId, req.body)));
router.post('/compensation/:compensationId/decision', endpoint(req => payroll.decideCompensation(context(req).identity, context(req).token, req.params.compensationId, req.body)));
router.get('/payroll-runs', endpoint(req => payroll.listPayrollRuns(context(req).identity, context(req).token, req.query)));
router.get('/payroll-runs/:runId', endpoint(req => payroll.getPayrollRun(context(req).identity, context(req).token, req.params.runId, req.query.branchId)));
router.post('/payroll-runs', endpoint(req => payroll.preparePayrollRun(context(req).identity, context(req).token, req.body), 201));
router.post('/payroll-runs/:runId/validate', endpoint(req => payroll.validatePayrollRun(context(req).identity, context(req).token, req.params.runId, req.body)));
router.post('/payroll-runs/:runId/submit', endpoint(req => payroll.submitPayrollRun(context(req).identity, context(req).token, req.params.runId, req.body)));
router.post('/payroll-runs/:runId/decision', endpoint(req => payroll.decidePayrollRun(context(req).identity, context(req).token, req.params.runId, req.body)));
router.post('/payroll-runs/:runId/cancel', endpoint(req => payroll.cancelPayrollRun(context(req).identity, context(req).token, req.params.runId, req.body)));
router.get('/my/payslips', endpoint(req => payroll.listOwnPayrollPayslips(context(req).identity, context(req).token, req.query)));
router.get('/my/payslips/:payslipId', endpoint(req => payroll.getOwnPayrollPayslip(context(req).identity, context(req).token, req.params.payslipId)));

export default router;
