import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import {
  Button,
  DashboardStateCard,
  SectionCard,
} from '../../components/hiraDashboard';
import { hfin1PayrollService, type PayslipView } from '../../services/finance/hfin1PayrollService';
import { ApiError } from '../../services/api/apiClient';
import { colors, spacing, typography } from '../../theme/hiraDashboard';

const amount = (minorUnits: number) => `PKR ${(minorUnits / 100).toFixed(2)}`;
const safeMessage = (error: unknown) =>
  error instanceof ApiError && error.status === 401
    ? 'Your session is unavailable. Sign in again to view payroll statements.'
    : error instanceof ApiError && [403, 404].includes(error.status)
      ? 'Payroll statements are unavailable to this account.'
      : 'Payroll statements could not be loaded. Check the connection and retry.';

export default function Hfin1OwnerPayslipsPanel({ token }: { token: string }) {
  const [items, setItems] = useState<PayslipView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [available, setAvailable] = useState<boolean | null>(null);
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    const current = ++generation.current;
    setLoading(true);
    setError('');
    setItems([]);
    setAvailable(null);
    try {
      const capabilities = await hfin1PayrollService.capabilities(token);
      if (current !== generation.current) return;
      if (!capabilities.capabilities.includes('staff.payslip.viewOwn')) {
        setAvailable(false);
        return;
      }
      setAvailable(true);
      const page = await hfin1PayrollService.payslips(token);
      if (current === generation.current) setItems(page.items);
    } catch (failure) {
      if (current === generation.current) {
        setAvailable(false);
        setError(safeMessage(failure));
      }
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    const currentGeneration = generation;
    refresh().catch(() => undefined);
    return () => {
      currentGeneration.current++;
    };
  }, [refresh]);

  return (
    <SectionCard title="Payroll salary statements">
      <DashboardStateCard loading={loading} error={error || null} onRetry={async () => { await refresh().catch(() => undefined); }} />
      {loading ? <ActivityIndicator accessibilityLabel="Loading payroll statements" color={colors.primary} /> : null}
      {!loading && available === false && !error ? (
        <Text style={styles.body}>Payroll statements are unavailable to this account.</Text>
      ) : null}
      {!loading && available && items.length === 0 ? (
        <Text style={styles.body}>No approved payroll salary statements are available.</Text>
      ) : null}
      {!loading && available ? items.map(item => (
        <View key={`${item.periodKey}:${item.id}`} style={styles.card}>
          <Text style={styles.title}>{item.periodKey} · Salary statement</Text>
          <Text style={styles.body}>Gross {amount(item.grossMinor)} · Deductions {amount(item.deductionMinor)} · Net {amount(item.netMinor)}</Text>
          <Text style={styles.body}>Payment status: Not recorded</Text>
          <Text style={styles.muted}>Approval and statement availability do not confirm payment.</Text>
        </View>
      )) : null}
      {!loading && !error ? <Button title="Refresh payroll statements" variant="secondary" onPress={() => { refresh().catch(() => undefined); }} /> : null}
    </SectionCard>
  );
}

const styles = {
  card: { padding: spacing.md, marginVertical: spacing.xs, borderRadius: 12, backgroundColor: colors.card, gap: spacing.xs },
  title: { ...typography.h3, color: colors.ink },
  body: { ...typography.body, color: colors.ink },
  muted: { ...typography.caption, color: colors.muted },
};
