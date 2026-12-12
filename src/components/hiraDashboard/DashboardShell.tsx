import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {colors, typography} from '../../theme/hiraDashboard';
import {useLocalization} from '../../context/LocalizationContext';

interface DashboardShellProps {
  children: React.ReactNode;
  safeArea?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  keyboardShouldPersistTaps?: 'always' | 'never' | 'handled';
}

export function DashboardShell({
  children,
  safeArea = true,
  refreshing = false,
  onRefresh,
  keyboardShouldPersistTaps = 'never',
}: DashboardShellProps) {
  const scroll = (
    <ScrollView
      style={dashboardShellStyles.scroll}
      contentContainerStyle={dashboardShellStyles.content}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}>
      {children}
    </ScrollView>
  );

  if (!safeArea) return scroll;
  return <SafeAreaView edges={['top', 'bottom', 'left', 'right']} style={dashboardShellStyles.safeArea}>{scroll}</SafeAreaView>;
}

export function DashboardStateCard({
  loading,
  error,
  onRetry,
}: {
  loading: boolean;
  error: string | null;
  onRetry: () => Promise<void>;
}) {
  const {t} = useLocalization();
  if (!loading && !error) return null;
  return (
    <View style={dashboardShellStyles.stateCard}>
      {loading ? <ActivityIndicator color={colors.primary} accessibilityRole="progressbar" accessibilityLabel="Loading" /> : <Text accessibilityRole="alert" style={dashboardShellStyles.error}>{error}</Text>}
      {loading ? <Text style={dashboardShellStyles.copy}>{t('dashboardLoading')}</Text> : (
        <Pressable accessibilityRole="button" accessibilityLabel={t('retry')} accessibilityHint="Reload the information on this screen" hitSlop={8} onPress={() => { onRetry().catch(() => undefined); }} style={dashboardShellStyles.retryButton}>
          <Text allowFontScaling style={dashboardShellStyles.retry}>{t('dashboardRetry')}</Text>
        </Pressable>
      )}
    </View>
  );
}

export const dashboardShellStyles = StyleSheet.create({
  safeArea: {flex: 1, backgroundColor: colors.background},
  scroll: {flex: 1, backgroundColor: colors.background},
  content: {padding: 18, paddingTop: 14, paddingBottom: 32},
  stateCard: {backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 17, padding: 18, marginBottom: 18, alignItems: 'center', gap: 10},
  error: {...typography.body, color: colors.ink, textAlign: 'center'},
  copy: {...typography.small, color: colors.muted},
  retryButton: {minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center'},
  retry: {...typography.button, color: colors.primary},
});
