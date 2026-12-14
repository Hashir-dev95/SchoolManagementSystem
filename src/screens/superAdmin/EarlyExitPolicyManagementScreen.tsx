import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";


import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../services/api/apiClient';
import {
  earlyExitPolicyService,
  type EarlyExitPolicyBranch,
  type EarlyExitPolicyDetail,
  type EarlyExitPolicyRevision,
} from '../../services/admin/earlyExitPolicyService';
import { Button, DashboardShell, DashboardStateCard, SectionCard, ScreenHeading, WorkspaceTabs } from '../../components/hiraDashboard';
import { colors, fonts } from '../../theme/hiraTheme';
import {LocalizedText} from '../../components/localization/LocalizedText';
import {LocalizedTextInput} from '../../components/localization/LocalizedTextInput';



const userMessage = (error: unknown) => error instanceof ApiError
  ? error.status === 401 ? 'Your session ended. Sign in again.'
    : error.status === 403 ? 'Early Exit policy management is not permitted for this Branch or action.'
      : error.status === 404 ? 'This policy is unavailable.'
        : error.status === 409 ? 'Policy revision changed. Refresh before continuing.'
          : error.status === 400 ? 'Check the policy reason and revision.'
            : 'Policy service unavailable. Try again.'
  : 'Policy service unavailable. Try again.';
const reasonValid = (text: string) => text.normalize('NFC').trim().length >= 10 && text.length <= 500;
const styles = StyleSheet.create({
  disclaimer: { color: colors.ink, fontFamily: fonts.body, marginBottom: 12 },
  reason: { color: colors.ink, borderColor: colors.line, borderWidth: 1, padding: 10, marginVertical: 10 },
  row: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  event: { color: colors.ink, marginVertical: 4 },
  actions: { gap: 8, marginVertical: 8 },
});

export default function EarlyExitPolicyManagementScreen() {
  const { user, accessToken, logout } = useAuth();
  const actorId = user?.id;
  const epoch = useRef(0), busy = useRef(false);
  const selectedBranchId = useRef('');
  const [branches, setBranches] = useState<EarlyExitPolicyBranch[]>([]);
  const [branchId, setBranchId] = useState('');
  const [rows, setRows] = useState<EarlyExitPolicyRevision[]>([]);
  const [detail, setDetail] = useState<EarlyExitPolicyDetail | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const clear = () => { epoch.current++; busy.current = false; selectedBranchId.current = ''; setBranches([]); setBranchId(''); setRows([]); setDetail(null); setReason(''); };
  const load = useCallback(async (preferredBranchId?: string) => {
    const ticket = ++epoch.current;
    setLoading(true); setError(''); setRows([]); setDetail(null);
    if (!accessToken || !actorId || user?.role !== 'super_admin') { setBranches([]); setBranchId(''); setLoading(false); return; }
    try {
      const capability = await earlyExitPolicyService.capabilities(accessToken);
      if (ticket !== epoch.current) return;
      setBranches(capability.data.branches);
      const preferred = preferredBranchId ?? selectedBranchId.current;
      const nextBranch = capability.data.branches.find(row => row.id === preferred)?.id ?? capability.data.branches[0]?.id ?? '';
      selectedBranchId.current = nextBranch;
      setBranchId(nextBranch);
      if (nextBranch) {
        const listing = await earlyExitPolicyService.list(accessToken, nextBranch);
        if (ticket === epoch.current) setRows(listing.data);
      }
    } catch (failure) {
      if (ticket !== epoch.current) return;
      setBranches([]); setBranchId(''); setRows([]); setDetail(null); setError(userMessage(failure));
      if (failure instanceof ApiError && failure.status === 401) logout().catch(() => undefined);
    } finally { if (ticket === epoch.current) setLoading(false); }
  }, [accessToken, actorId, logout, user?.role]);
  useFocusEffect(useCallback(() => { load().catch(() => undefined); return () => clear(); }, [load]));
  const branch = branches.find(row => row.id === branchId);
  const refresh = async () => { if (busy.current) return; await load(); };
  const open = async (row: EarlyExitPolicyRevision) => {
    if (!accessToken || !branchId) return;
    const ticket = ++epoch.current; setError('');
    try { const response = await earlyExitPolicyService.detail(accessToken, branchId, row.id); if (ticket === epoch.current) setDetail(response.data); }
    catch (failure) { if (ticket === epoch.current) { setDetail(null); setError(userMessage(failure)); if (failure instanceof ApiError && failure.status === 401) logout().catch(() => undefined); } }
  };
  const mutate = async (action: 'prepare' | 'submit' | 'withdraw' | 'approve' | 'activate') => {
    if (busy.current || !accessToken || !branch || !reasonValid(reason)) { setError('Enter a reason of 10–500 characters.'); return; }
    if (action !== 'prepare' && !detail) return;
    if (action === 'approve' && !detail?.schoolAuthorizationBindingAvailable) { setError('Trusted school authorization binding is unavailable.'); return; }
    busy.current = true; setWorking(true); setError('');
    const ticket = ++epoch.current;
    try {
      if (action === 'prepare') await earlyExitPolicyService.prepare(accessToken, { branchId, reason: reason.normalize('NFC').trim() });
      else await earlyExitPolicyService.action(accessToken, detail!.id, action, { branchId, expectedRevision: detail!.revision, reason: reason.normalize('NFC').trim() });
      setReason(''); setDetail(null); setWorking(false); busy.current = false;
      if (ticket === epoch.current) await load();
    } catch (failure) {
      if (ticket === epoch.current) { setError(userMessage(failure)); if (failure instanceof ApiError && failure.status === 401) logout().catch(() => undefined); }
    } finally { busy.current = false; setWorking(false); }
  };
  const canPrepare = !!branch?.actions.includes('prepare');
  return <DashboardShell>
    <ScreenHeading title="Early Exit Policy" subtitle="Branch-scoped administrative decision governance" />
    <Text style={styles.disclaimer}>This policy governs administrative decisions only. It does not authorize student release, Gate checkout, pickup eligibility or QR/OTP use.</Text>
    <Button title="Refresh policies" variant="secondary" disabled={working} onPress={() => refresh().catch(() => undefined)}  localizeTitle/>
    <DashboardStateCard loading={loading} error={error} onRetry={() => refresh().catch(() => undefined)} />
    {!loading && !error && !branches.length ? <LocalizedText style={{ color: colors.ink }}>No explicitly granted Early Exit policy management capability is available.</LocalizedText> : null}
    {branch ? <>
      <WorkspaceTabs items={branches.map(item => `${item.name} · ${item.code}`)} selected={`${branch.name} · ${branch.code}`} accessibilityLabel="Authorized Branches" onSelect={value => { const next = branches.find(item => `${item.name} · ${item.code}` === value); if (next) { selectedBranchId.current = next.id; setBranchId(next.id); setDetail(null); setRows([]); load(next.id).catch(() => undefined); } }} />
      <SectionCard title="Prepare policy" localizeTitle>
        <Text style={{ color: colors.ink }}>Fixed scope: Early Exit administrative decisions. Separation of duties is required. School-specific departure criteria are not configured here.</Text>
        <LocalizedTextInput accessibilityLabel="Policy lifecycle reason" value={reason} onChangeText={setReason} multiline editable={!working} placeholder="Reason for this policy action" style={styles.reason}  localizeLabels/>
        <Button title="Prepare draft" disabled={!canPrepare || working || !reasonValid(reason)} onPress={() => mutate('prepare')}  localizeTitle/>
      </SectionCard>
      <SectionCard title="Policy revisions" localizeTitle>
        {!rows.length ? <LocalizedText style={{ color: colors.ink }}>No Early Exit policy revisions.</LocalizedText> : rows.map(row => <TouchableOpacity key={row.id} accessibilityRole="button" onPress={() => open(row)} style={styles.row}><Text style={{ color: colors.ink }}>Revision {row.revision} · {row.status.replaceAll('_', ' ')}</Text><Text style={{ color: colors.ink }}>School authorization binding: {row.schoolAuthorizationBindingAvailable ? 'available' : 'unavailable'}</Text></TouchableOpacity>)}
      </SectionCard>
      {detail ? <SectionCard title={`Policy revision ${detail.revision}`}>
        <Text style={{ color: colors.ink }}>Status: {detail.status.replaceAll('_', ' ')}</Text>
        <Text style={{ color: colors.ink }}>Branch: {branch.name} · scope: administrative decisions only</Text>
        <Text style={{ color: colors.ink }}>Trusted school authorization binding: {detail.schoolAuthorizationBindingAvailable ? 'available' : 'unavailable'}</Text>
        {detail.history.map(event => <Text key={event.revision} style={styles.event}>{event.revision}. {event.action.replaceAll('_', ' ')} — {event.reason}</Text>)}
        <View style={styles.actions}>
          {detail.status === 'draft' && canPrepare ? <Button title="Submit for approval" disabled={working || !reasonValid(reason)} onPress={() => mutate('submit')}  localizeTitle/> : null}
          {['draft', 'pending_approval', 'approved', 'active'].includes(detail.status) && canPrepare ? <Button title="Withdraw policy" variant="secondary" disabled={working || !reasonValid(reason)} onPress={() => mutate('withdraw')}  localizeTitle/> : null}
          {detail.status === 'pending_approval' && branch.actions.includes('approve') ? <Button title="Approve policy revision" disabled={working || !reasonValid(reason) || !detail.schoolAuthorizationBindingAvailable} onPress={() => mutate('approve')}  localizeTitle/> : null}
          {detail.status === 'approved' && branch.actions.includes('activate') ? <Button title="Activate policy revision" disabled={working || !reasonValid(reason) || !detail.schoolAuthorizationBindingAvailable} onPress={() => mutate('activate')}  localizeTitle/> : null}
        </View>
      </SectionCard> : null}
    </> : null}
  </DashboardShell>;
}
