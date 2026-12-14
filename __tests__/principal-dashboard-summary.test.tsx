import React from 'react';
import Renderer, {act} from 'react-test-renderer';
import {StatCard} from '../src/components/hiraDashboard';
import PrincipalDashboardScreen from '../src/screens/principal/PrincipalDashboardScreen';

const mockDashboardData = {
  branch: {id: 'branch-a', name: 'Synthetic Branch', code: 'SYN', city: 'Test', isActive: true},
  students: {total: 24, active: 20},
  classes: {total: 4, active: 3},
  sections: {total: 8, active: 6},
  attendance: {date: '2026-12-14', timezone: 'Asia/Karachi', expected: 12, submitted: 10, unmarked: 1, inProgress: 1, needsAttention: 2},
  tasks: [],
  notices: [],
  feeSummary: {totalInvoices: 12, totalAmount: 10000, paidAmount: 7000, outstandingAmount: 3000, pendingInvoices: 2, partialInvoices: 1, paidInvoices: 9, overdueInvoices: 1},
  safetyAlerts: {total: 1, open: 1, inProgress: 0, critical: 0, high: 1, byType: {}},
  pendingParentLeaveCount: 0,
  pendingApprovals: {total: 2, byType: {}},
};

jest.mock('../src/hooks/usePrincipalDashboardData', () => ({
  usePrincipalDashboardData: () => ({data: mockDashboardData, loading: false, error: null, reload: jest.fn()}),
}));

test('Principal overview surfaces Branch enrollment, class/section, attendance, fee and approval summaries', async () => {
  let tree!: Renderer.ReactTestRenderer;
  await act(async () => {
    tree = Renderer.create(<PrincipalDashboardScreen onOpenApprovals={jest.fn()} onOpenInbox={jest.fn()} onOpenTasks={jest.fn()} onOpenSafety={jest.fn()} onOpenAttendance={jest.fn()} />);
  });
  const cards = tree.root.findAllByType(StatCard);
  expect(cards.find(card => card.props.label === 'Students')?.props.value).toBe('20/24');
  expect(cards.find(card => card.props.label === 'Classes & sections')?.props.value).toBe('3 / 6');
  expect(cards.find(card => card.props.label === 'Attendance submitted')?.props.value).toBe(10);
  expect(cards.find(card => card.props.label === 'Fee outstanding')?.props.value).toBe('3,000');
  expect(cards.find(card => card.props.label === 'Pending approvals')?.props.value).toBe(2);
  await act(async () => tree.unmount());
});
