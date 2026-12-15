import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import Hfin1PayrollScreen from '../src/screens/finance/Hfin1PayrollScreen';
import { hfin1PayrollService } from '../src/services/finance/hfin1PayrollService';

const mockAccessToken = 'hfin1-session-token';
const mockUser = { id: 'employee-a', fullName: 'Synthetic Employee', email: 'employee@test.invalid', role: 'teacher' };
jest.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: mockUser, accessToken: mockAccessToken }) }));
jest.mock('../src/components/hiraDashboard', () => {
  const ReactMock = require('react');
  return {
    Button: ({ title, ...props }: { title: string; [key: string]: unknown }) => ReactMock.createElement('Button', props, title),
    SectionCard: ({ title, children }: { title: string; children: React.ReactNode }) => ReactMock.createElement('SectionCard', { title }, children),
    DashboardStateCard: () => ReactMock.createElement('DashboardStateCard'),
  };
});
jest.mock('../src/services/finance/hfin1PayrollService', () => ({ hfin1PayrollService: {
  capabilities: jest.fn(), candidates: jest.fn(), employments: jest.fn(), runs: jest.fn(), components: jest.fn(), payslips: jest.fn(),
} }));

const service = jest.mocked(hfin1PayrollService);
let tree: Renderer.ReactTestRenderer;
const trees: Renderer.ReactTestRenderer[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  service.capabilities.mockResolvedValue({ branchId: 'branch-a', capabilities: ['staff.payslip.viewOwn'], maxAmountMinor: null });
  service.payslips.mockResolvedValue({ items: [{ id: 'slip-a', payrollItemId: 'item-a', branchId: 'branch-a', periodKey: '2026-12', currency: 'PKR', grossMinor: 10000, deductionMinor: 0, netMinor: 10000, status: 'released', paymentStatus: 'not_recorded', releasedAt: '2026-12-08T00:00:00.000Z' }], nextCursor: null });
});
afterEach(async () => { await act(async () => trees.splice(0).forEach(item => item.unmount())); });

test('employee sees only the owner payslip projection and the UI does not claim payment occurred', async () => {
  await act(async () => { tree = Renderer.create(<Hfin1PayrollScreen />); });
  trees.push(tree);
  const rendered = JSON.stringify(tree.toJSON());
  expect(service.capabilities).toHaveBeenCalledWith(mockAccessToken, undefined);
  expect(service.payslips).toHaveBeenCalledWith(mockAccessToken);
  expect(rendered).toContain('Released salary statement');
  expect(rendered).toContain('Payment status: ');
  expect(rendered).toContain('Not recorded');
  expect(rendered).not.toContain('Paid');
  expect(rendered).not.toContain('Approve payroll liabilities');
});
