import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import Hfin1OwnerPayslipsPanel from '../src/screens/teacher/Hfin1OwnerPayslipsPanel';
import { hfin1PayrollService } from '../src/services/finance/hfin1PayrollService';

jest.mock('../src/services/finance/hfin1PayrollService', () => ({
  hfin1PayrollService: { capabilities: jest.fn(), payslips: jest.fn() },
}));

const capabilities = jest.mocked(hfin1PayrollService.capabilities);
const payslips = jest.mocked(hfin1PayrollService.payslips);
const text = (tree: Renderer.ReactTestRenderer) =>
  tree.root.findAllByType('Text' as never).map(node => node.props.children).flat().join(' ');
let tree: Renderer.ReactTestRenderer | undefined;

beforeEach(() => jest.clearAllMocks());
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = undefined;
});

test('shows only the authorized owner statement projection without internal identifiers', async () => {
  capabilities.mockResolvedValue({ branchId: 'secret-branch-id', capabilities: ['staff.payslip.viewOwn'], maxAmountMinor: null });
  payslips.mockResolvedValue({ items: [{ id: 'secret-slip-id', payrollItemId: 'secret-item-id', branchId: 'secret-branch-id', periodKey: '2026-11', currency: 'PKR', grossMinor: 100000, deductionMinor: 10000, netMinor: 90000, status: 'released', paymentStatus: 'not_recorded', releasedAt: '2026-12-01T00:00:00.000Z' }], nextCursor: null });
  await act(async () => { tree = Renderer.create(<Hfin1OwnerPayslipsPanel token="synthetic-token" />); });
  expect(text(tree!)).toContain('2026-11');
  expect(text(tree!)).toContain('PKR 900.00');
  expect(text(tree!)).toContain('Payment status: Not recorded');
  expect(text(tree!)).not.toContain('secret-slip-id');
  expect(text(tree!)).not.toContain('secret-item-id');
});

test('does not request owner payroll data when the server omits the capability', async () => {
  capabilities.mockResolvedValue({ branchId: 'branch', capabilities: [], maxAmountMinor: null });
  await act(async () => { tree = Renderer.create(<Hfin1OwnerPayslipsPanel token="synthetic-token" />); });
  expect(payslips).not.toHaveBeenCalled();
  expect(text(tree!)).toContain('unavailable to this account');
});
