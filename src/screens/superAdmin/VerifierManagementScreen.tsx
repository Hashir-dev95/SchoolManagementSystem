import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';

import {useIsFocused} from '@react-navigation/native';

import {useAuth} from '../../context/AuthContext';
import {ApiError} from '../../services/api/apiClient';
import {verifierGrantService, type EligiblePrincipal, type GrantBranch, type GrantCapabilities,
  type VerifierGrant, type VerifierGrantDetail, type VerifierScope} from '../../services/admin/verifierGrantService';
import {colors, fonts} from '../../theme/hiraTheme';
import {LocalizedText} from '../../components/localization/LocalizedText';
import {LocalizedTextInput} from '../../components/localization/LocalizedTextInput';



const categoryName = (scope: VerifierScope) => scope === 'student_custody' ? 'Student custody' : 'Collector identity';
const dateText = (value: string) => new Date(value).toLocaleDateString();
export const grantStatus = (grant: VerifierGrant, now = Date.now()) => grant.status === 'revoked' ? 'Revoked'
  : new Date(grant.validUntil).getTime() <= now ? 'Expired'
    : new Date(grant.validFrom).getTime() > now ? 'Not yet active' : 'Active';
const errorText = (error: unknown) => error instanceof ApiError
  ? error.status === 401 ? 'Your session ended. Sign in again.'
    : error.status === 403 ? 'Verifier management is not permitted for this scope.'
      : error.status === 404 ? 'This grant or Principal is unavailable.'
        : error.status === 409 ? 'This grant changed. Refresh it before trying again.'
          : error.status === 400 ? 'Check the entered information.' : 'The service is unavailable. Try again.'
  : 'The service is unavailable. Try again.';
const protectedDenial = (error: unknown) => error instanceof ApiError && [401, 403, 404].includes(error.status);

export default function VerifierManagementScreen() {
  const {user, accessToken} = useAuth();
  const focused = useIsFocused();
  const capabilityEpoch = useRef(0);
  const scopeEpoch = useRef(0);
  const busy = useRef(false);
  const [capabilities, setCapabilities] = useState<GrantCapabilities | null>(null);
  const [branchId, setBranchId] = useState('');
  const [scope, setScope] = useState<VerifierScope>('student_custody');
  const [grants, setGrants] = useState<VerifierGrant[]>([]);
  const [principals, setPrincipals] = useState<EligiblePrincipal[]>([]);
  const [moreGrants, setMoreGrants] = useState(false);
  const [morePrincipals, setMorePrincipals] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);
  const [detail, setDetail] = useState<VerifierGrantDetail | null>(null);
  const [targetId, setTargetId] = useState('');
  const [days, setDays] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [listLoading, setListLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [capRefresh, setCapRefresh] = useState(0);

  const clearProtected = () => {
    setCapabilities(null); setGrants([]); setPrincipals([]); setDetail(null);
    setMoreGrants(false); setMorePrincipals(false); setPageLoading(false); setWorking(false);
    setBranchId(''); setTargetId(''); setReason(''); setDays('');
  };

  useEffect(() => {
    const ticket = ++capabilityEpoch.current;
    scopeEpoch.current++;
    let active = true;
    clearProtected(); setError(''); setMessage('');
    if (!focused || !accessToken || user?.role !== 'super_admin') { setLoading(false); return; }
    setLoading(true);
    verifierGrantService.capabilities(accessToken).then(response => {
      if (!active || capabilityEpoch.current !== ticket) return;
      const first = response.data.branches[0];
      setCapabilities(response.data);
      if (first) { setBranchId(first.id); setScope(first.categories[0].scope); }
    }).catch(cause => {
      if (!active || capabilityEpoch.current !== ticket) return;
      clearProtected(); setError(errorText(cause));
    }).finally(() => { if (active && capabilityEpoch.current === ticket) setLoading(false); });
    return () => { active = false; };
  }, [focused, accessToken, user?.id, user?.role, capRefresh]);

  const branch = capabilities?.branches.find(item => item.id === branchId);
  const actions = branch?.categories.find(item => item.scope === scope)?.actions ?? [];
  const categoryEnabled = branch?.categories.some(item => item.scope === scope) ?? false;
  const canRead = actions.includes('read');
  const canIssue = actions.includes('issue');
  useEffect(() => {
    const ticket = ++scopeEpoch.current;
    let active = true;
    let denied = false;
    setGrants([]); setPrincipals([]); setDetail(null); setTargetId(''); setReason(''); setError('');
    setMoreGrants(false); setMorePrincipals(false); setPageLoading(false); setWorking(false);
    if (!focused || !accessToken || !branchId || !categoryEnabled) return;
    setListLoading(true);
    const requests: Promise<unknown>[] = [];
    if (canRead) requests.push(verifierGrantService.list(accessToken, branchId, scope).then(response => {
      if (active && !denied && scopeEpoch.current === ticket) { setGrants(response.data); setMoreGrants(response.data.length === 25); }
    }));
    if (canIssue) requests.push(verifierGrantService.eligiblePrincipals(accessToken, branchId, scope).then(response => {
      if (active && !denied && scopeEpoch.current === ticket) { setPrincipals(response.data); setMorePrincipals(response.data.length === 25); }
    }));
    Promise.all(requests).catch(cause => {
      if (!active || scopeEpoch.current !== ticket) return;
      if (protectedDenial(cause)) { denied = true; clearProtected(); }
      setError(errorText(cause));
    }).finally(() => { if (active && scopeEpoch.current === ticket) setListLoading(false); });
    return () => { active = false; };
  }, [focused, accessToken, user?.id, branchId, scope, refresh, capabilities, categoryEnabled, canRead, canIssue]);

  const chooseBranch = (choice: GrantBranch) => {
    if (choice.id === branchId) return;
    scopeEpoch.current++;
    setGrants([]); setPrincipals([]); setDetail(null);
    setBranchId(choice.id); setScope(choice.categories[0].scope); setMessage('');
  };
  const loadMoreGrants = async () => {
    if (!accessToken || !canRead || !moreGrants || pageLoading || !grants.length) return;
    const ticket = scopeEpoch.current;
    setPageLoading(true);
    try {
      const response = await verifierGrantService.list(accessToken, branchId, scope, grants[grants.length - 1].id);
      if (scopeEpoch.current === ticket) { setGrants(current => [...current, ...response.data]); setMoreGrants(response.data.length === 25); }
    } catch (cause) {
      if (scopeEpoch.current !== ticket) return;
      if (protectedDenial(cause)) clearProtected();
      setError(errorText(cause));
    } finally { if (scopeEpoch.current === ticket) setPageLoading(false); }
  };
  const loadMorePrincipals = async () => {
    if (!accessToken || !canIssue || !morePrincipals || pageLoading || !principals.length) return;
    const ticket = scopeEpoch.current;
    setPageLoading(true);
    try {
      const response = await verifierGrantService.eligiblePrincipals(accessToken, branchId, scope, principals[principals.length - 1].id);
      if (scopeEpoch.current === ticket) { setPrincipals(current => [...current, ...response.data]); setMorePrincipals(response.data.length === 25); }
    } catch (cause) {
      if (scopeEpoch.current !== ticket) return;
      if (protectedDenial(cause)) clearProtected();
      setError(errorText(cause));
    } finally { if (scopeEpoch.current === ticket) setPageLoading(false); }
  };
  const openDetail = async (grant: VerifierGrant) => {
    if (!accessToken || !actions.includes('read')) return;
    const ticket = scopeEpoch.current;
    setDetail(null); setDetailLoading(true); setError('');
    try {
      const response = await verifierGrantService.detail(accessToken, branchId, scope, grant.id);
      if (scopeEpoch.current === ticket) setDetail(response.data);
    } catch (cause) {
      if (scopeEpoch.current !== ticket) return;
      setDetail(null); if (protectedDenial(cause)) clearProtected();
      setError(errorText(cause));
    } finally { if (scopeEpoch.current === ticket) setDetailLoading(false); }
  };
  const runIssue = async (confirmedTicket: number) => {
    if (scopeEpoch.current !== confirmedTicket || !accessToken || busy.current || !actions.includes('issue')) return;
    const requestedDays = Number(days);
    if (!targetId || !/^[1-9]\d*$/.test(days) || requestedDays > (capabilities?.maxValidityDays ?? 0)) {
      setError('Select a Principal and enter a permitted validity period.'); return;
    }
    const ticket = scopeEpoch.current;
    busy.current = true; setWorking(true); setError(''); setMessage('');
    try {
      await verifierGrantService.issue(accessToken, {branchId, scope, targetUserId: targetId, requestedDays});
      if (scopeEpoch.current === ticket) { setTargetId(''); setDays(''); setMessage('Grant issued for administrative verification only.'); setRefresh(value => value + 1); }
    } catch (cause) {
      if (scopeEpoch.current !== ticket) return;
      if (protectedDenial(cause)) clearProtected();
      setError(errorText(cause));
    } finally { busy.current = false; if (scopeEpoch.current === ticket) setWorking(false); }
  };
  const confirmIssue = () => {
    const selected = principals.find(item => item.id === targetId);
    const requestedDays = Number(days);
    if (!selected || !/^[1-9]\d*$/.test(days) || requestedDays > (capabilities?.maxValidityDays ?? 0)) {
      setError('Select a Principal and enter a permitted validity period.'); return;
    }
    const ticket = scopeEpoch.current;
    Alert.alert('Issue verifier grant', `${selected.name} • ${branch?.name} • ${categoryName(scope)} • ${requestedDays} day(s). This does not authorize student release.`,
      [{text: 'Cancel', style: 'cancel'}, {text: 'Issue grant', onPress: () => runIssue(ticket)}]);
  };
  const runRevoke = async (confirmedTicket: number) => {
    if (scopeEpoch.current !== confirmedTicket || !accessToken || !detail || busy.current || !actions.includes('revoke')) return;
    if (reason.trim().length < 10 || reason.length > 500) { setError('Enter a reason of 10 to 500 characters.'); return; }
    const ticket = scopeEpoch.current;
    const grantId = detail.id; const expectedRevision = detail.revision;
    busy.current = true; setWorking(true); setError(''); setMessage('');
    try {
      await verifierGrantService.revoke(accessToken, grantId, {branchId, scope, expectedRevision, reason: reason.trim()});
      if (scopeEpoch.current === ticket) { setDetail(null); setReason(''); setMessage('Grant revoked.'); setRefresh(value => value + 1); }
    } catch (cause) {
      if (scopeEpoch.current !== ticket) return;
      if (protectedDenial(cause)) clearProtected();
      if (cause instanceof ApiError && cause.status === 409) {
        setDetail(null); setMessage(errorText(cause)); setRefresh(value => value + 1);
      } else setError(errorText(cause));
    } finally { busy.current = false; if (scopeEpoch.current === ticket) setWorking(false); }
  };
  const confirmRevoke = () => {
    if (!detail || reason.trim().length < 10 || reason.length > 500) { setError('Enter a reason of 10 to 500 characters.'); return; }
    const ticket = scopeEpoch.current;
    Alert.alert('Revoke verifier grant', 'This ends the administrative grant. Continue?',
      [{text: 'Cancel', style: 'cancel'}, {text: 'Revoke grant', style: 'destructive', onPress: () => runRevoke(ticket)}]);
  };

  return <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      <LocalizedText style={styles.title}>Verifier management</LocalizedText>
      <Text style={styles.subtitle}>Manage administrative verification grants. A grant never authorizes pickup or student release.</Text>
      {loading ? <ActivityIndicator accessibilityLabel="Loading verifier management" /> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {message ? <Text accessibilityRole="alert" style={styles.success}>{message}</Text> : null}
      {!loading && !capabilities ? <Pressable accessibilityRole="button" onPress={() => setCapRefresh(value => value + 1)}><Text style={styles.action}>Verifier management is unavailable. Tap to retry.</Text></Pressable> : null}
      {capabilities && !capabilities.branches.length ? <Text>No authorized Branches are available.</Text> : null}
      {capabilities && branch ? <>
        <LocalizedText style={styles.label}>Authorized Branch</LocalizedText>
        <View style={styles.row}>{capabilities.branches.map(item => <Pressable key={item.id} accessibilityRole="button"
          accessibilityLabel={`Select ${item.name}`} accessibilityState={{selected: item.id === branchId}}
          style={[styles.choice, item.id === branchId && styles.selected]} onPress={() => chooseBranch(item)}><Text>{item.name}</Text></Pressable>)}</View>
        <Text style={styles.label}>Verification category</Text>
        <View style={styles.row}>{branch.categories.map(item => <Pressable key={item.scope} accessibilityRole="button"
          accessibilityLabel={categoryName(item.scope)} accessibilityState={{selected: item.scope === scope}}
          style={[styles.choice, item.scope === scope && styles.selected]} onPress={() => { scopeEpoch.current++; setGrants([]); setPrincipals([]); setDetail(null); setScope(item.scope); setMessage(''); }}>
          <Text>{categoryName(item.scope)}</Text></Pressable>)}</View>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh grants" style={styles.secondary} onPress={() => setRefresh(value => value + 1)}>
          <LocalizedText style={styles.action}>Refresh</LocalizedText></Pressable>
        {listLoading ? <ActivityIndicator accessibilityLabel="Loading grants" /> : null}
        {actions.includes('read') ? <View style={styles.card}>
          <Text style={styles.section}>Existing grants</Text>
          {!listLoading && !grants.length ? <Text>No grants in this category.</Text> : null}
          {grants.map(grant => <Pressable key={grant.id} accessibilityRole="button" accessibilityLabel={`Open grant for ${grant.principalName ?? 'former Principal'}`}
            style={styles.listItem} onPress={() => openDetail(grant)}>
            <Text style={styles.name}>{grant.principalName ?? 'Former Principal'}</Text>
            <Text>{grantStatus(grant)} · {dateText(grant.validFrom)} to {dateText(grant.validUntil)}</Text>
          </Pressable>)}
          {moreGrants ? <Pressable accessibilityRole="button" accessibilityLabel="Load more grants" disabled={pageLoading} onPress={loadMoreGrants}>
            <Text style={styles.action}>{pageLoading ? 'Loading…' : 'Load more grants'}</Text></Pressable> : null}
        </View> : null}
        {detailLoading ? <ActivityIndicator accessibilityLabel="Loading grant detail" /> : null}
        {detail ? <View style={styles.card}>
          <Text style={styles.section}>Grant detail</Text>
          <Text style={styles.name}>{detail.principalName ?? 'Former Principal'}</Text>
          <Text>{branch.name} · {categoryName(detail.scope)}</Text>
          <Text>Status: {grantStatus(detail)}</Text>
          <Text>Issued: {dateText(detail.validFrom)}</Text><Text>Expires: {dateText(detail.validUntil)}</Text>
          <LocalizedText style={styles.label}>History</LocalizedText>
          {detail.history.map(item => <Text key={item.revision}>{item.action === 'created' ? 'Issued' : 'Revoked'} · {dateText(item.at)} · {item.reason}</Text>)}
          {actions.includes('revoke') && detail.status === 'active' ? <>
            <LocalizedText style={styles.label}>Revocation reason</LocalizedText>
            <LocalizedTextInput accessibilityLabel="Revocation reason" value={reason} onChangeText={setReason} multiline maxLength={500}
              style={styles.input} placeholder="Explain why this grant is being revoked"  localizeLabels/>
            <Pressable accessibilityRole="button" accessibilityLabel="Revoke grant" disabled={working || reason.trim().length < 10} style={styles.danger} onPress={confirmRevoke}>
              <LocalizedText style={styles.dangerText}>Revoke grant</LocalizedText></Pressable>
          </> : null}
        </View> : null}
        {actions.includes('issue') ? <View style={styles.card}>
          <Text style={styles.section}>Issue a grant</Text>
          <Text>Select an eligible Principal in this Branch. Issuance is recorded by the server.</Text>
          {principals.length ? principals.map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`Select Principal ${item.name}`}
            accessibilityState={{selected: targetId === item.id}} style={[styles.choice, targetId === item.id && styles.selected]}
            onPress={() => setTargetId(item.id)}><Text>{item.name}</Text></Pressable>) : <Text>No eligible Principals available.</Text>}
          {morePrincipals ? <Pressable accessibilityRole="button" accessibilityLabel="Load more Principals" disabled={pageLoading} onPress={loadMorePrincipals}>
            <Text style={styles.action}>{pageLoading ? 'Loading…' : 'Load more Principals'}</Text></Pressable> : null}
          <Text style={styles.label}>Validity in days (maximum {capabilities.maxValidityDays})</Text>
          <TextInput accessibilityLabel="Validity in days" keyboardType="number-pad" value={days} onChangeText={setDays}
            style={styles.input} placeholder="1 to 90" />
          <Pressable accessibilityRole="button" accessibilityLabel="Review and issue" disabled={working || !targetId} style={styles.primary} onPress={confirmIssue}>
            <LocalizedText style={styles.primaryText}>Review and issue</LocalizedText></Pressable>
        </View> : null}
      </> : null}
    </ScrollView>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  fill: {flex: 1, backgroundColor: colors.cream}, content: {padding: 20, paddingBottom: 40, gap: 12},
  title: {fontSize: 26, fontFamily: fonts.display, color: colors.ink},
  subtitle: {color: colors.muted, lineHeight: 21}, label: {fontFamily: fonts.bodySemiBold, color: colors.ink, marginTop: 8},
  row: {flexDirection: 'row', flexWrap: 'wrap', gap: 8}, choice: {borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 12, minHeight: 44, backgroundColor: colors.white, marginTop: 6},
  selected: {borderColor: colors.primary, backgroundColor: colors.lime},
  card: {backgroundColor: colors.white, padding: 16, borderRadius: 14, gap: 10},
  section: {fontSize: 19, fontFamily: fonts.heading, color: colors.ink}, name: {fontFamily: fonts.bodySemiBold, color: colors.ink},
  listItem: {paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line, minHeight: 52},
  input: {borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 12, minHeight: 48, backgroundColor: colors.white, color: colors.ink},
  primary: {backgroundColor: colors.primary, padding: 14, borderRadius: 10, alignItems: 'center', minHeight: 48},
  primaryText: {color: colors.white, fontFamily: fonts.bodySemiBold}, secondary: {alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center'},
  action: {color: colors.primary, fontFamily: fonts.bodySemiBold}, danger: {backgroundColor: colors.dangerSoft, padding: 14, borderRadius: 10, alignItems: 'center', minHeight: 48},
  dangerText: {color: colors.danger, fontFamily: fonts.bodySemiBold}, error: {color: colors.danger}, success: {color: colors.success},
});
