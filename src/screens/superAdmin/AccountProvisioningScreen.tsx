import React, {useCallback, useRef, useState} from 'react';
import {ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import type {SuperAdminStackParamList} from '../../navigation/SuperAdminNavigator';
import {useAuth} from '../../context/AuthContext';
import {hasPermission, PERMISSIONS} from '../../constants/permissions';
import {adminService} from '../../services/admin/adminService';
import {Button, DashboardShell, ScreenHeading, SectionCard} from '../../components/hiraDashboard';
import {LocalizedText} from '../../components/localization/LocalizedText';
import {LocalizedTextInput} from '../../components/localization/LocalizedTextInput';
import {colors, spacing, typography} from '../../theme/hiraDashboard';

type Props = Pick<NativeStackScreenProps<SuperAdminStackParamList, 'AccountProvisioning'>, 'route'>;
type Branch = {id: string; name: string; code: string};
const empty = {fullName: '', email: '', password: ''};
const bytes = (value: string) => Array.from(value).reduce((total, char) => {
  const code = char.codePointAt(0)!;
  return total + (code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4);
}, 0);

export default function AccountProvisioningScreen({route}: Props) {
  const role = route.params.role;
  const {user, accessToken} = useAuth();
  const allowed = user?.role === 'super_admin' && hasPermission(user.role, role === 'parent'
    ? PERMISSIONS.PARENT_ACCOUNTS_PROVISION : PERMISSIONS.FINANCE_ACCOUNTS_PROVISION);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState('');
  const [form, setForm] = useState(empty);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const generation = useRef(0);
  const submitting = useRef(false);

  const load = useCallback(async () => {
    const current = ++generation.current;
    setBranches([]); setBranchId(''); setForm(empty); setError(''); setMessage(''); setBusy(false);
    submitting.current = false;
    if (!allowed || !accessToken) {setLoading(false); return;}
    setLoading(true);
    try {
      const response = await adminService.getProvisioningBranches(accessToken, role);
      if (current === generation.current) setBranches(response.data);
    } catch (failure) {
      if (current === generation.current) setError(failure instanceof Error ? failure.message : 'Unable to load provisioning branches.');
    } finally { if (current === generation.current) setLoading(false); }
  }, [accessToken, allowed, role]);
  useFocusEffect(useCallback(() => {
    load().catch(() => undefined);
    return () => {generation.current++;};
  }, [load]));

  const valid = form.fullName.trim().length >= 2 && form.fullName.trim().length <= 100 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()) && form.email.trim().length <= 254 &&
    form.password.length >= 12 && bytes(form.password) <= 72 && branches.some(branch => branch.id === branchId);
  const submit = async () => {
    if (!allowed || !accessToken || submitting.current) return;
    if (!valid) {setError('Enter a valid name, email, password and approved Branch.'); return;}
    const current = generation.current;
    submitting.current = true; setBusy(true); setError(''); setMessage('');
    try {
      const result = await adminService.provisionAccount(accessToken, role, {
        fullName: form.fullName.trim(), email: form.email.trim().toLowerCase(), password: form.password, branchId,
      });
      if (current !== generation.current) return;
      if (!result.success || result.data.role !== role || result.data.branchId !== branchId || !result.data.id)
        throw new Error('The server did not confirm the account.');
      setForm(empty);
      setMessage(role === 'parent' ? 'Parent login created. Child access requires separate verification.' : 'Finance login created for the selected Branch.');
    } catch (failure) {
      if (current === generation.current) setError(failure instanceof Error ? failure.message : 'Unable to create account.');
    } finally {
      if (current === generation.current) {submitting.current = false; setBusy(false);}
    }
  };
  const title = role === 'parent' ? 'Create Parent' : 'Create Finance';
  return <DashboardShell><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
    <ScreenHeading title={title} subtitle={role === 'parent' ? 'Create a login. Child access requires separate verification.' : 'Create a Finance login for an approved Branch.'} />
    {!allowed ? <LocalizedText accessibilityRole="alert">Account provisioning is unavailable.</LocalizedText> : <>
      {loading ? <ActivityIndicator accessibilityLabel="Loading active branches" color={colors.primary} /> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {message ? <LocalizedText accessibilityLiveRegion="polite" style={styles.success}>{message}</LocalizedText> : null}
      <SectionCard title="Account details" localizeTitle>
        <LocalizedTextInput accessibilityLabel="Full name" value={form.fullName} editable={!busy} onChangeText={fullName => setForm(value => ({...value, fullName}))} style={styles.input} localizeLabels />
        <LocalizedTextInput accessibilityLabel="Email" value={form.email} editable={!busy} onChangeText={email => setForm(value => ({...value, email}))} autoCapitalize="none" keyboardType="email-address" style={styles.input} localizeLabels />
        <LocalizedTextInput accessibilityLabel="Temporary password" placeholder="Password (minimum 12 characters)" value={form.password} editable={!busy} onChangeText={password => setForm(value => ({...value, password}))} secureTextEntry style={styles.input} localizeLabels />
      </SectionCard>
      <SectionCard title="Active Branch" localizeTitle>
        {!loading && !branches.length ? <LocalizedText>No approved Branches are available.</LocalizedText> : null}
        {branches.map(branch => <TouchableOpacity key={branch.id} accessibilityRole="radio" accessibilityState={{checked: branchId === branch.id, disabled: busy}} disabled={busy} onPress={() => setBranchId(branch.id)} style={[styles.branch, branchId === branch.id && styles.selected]}>
          <Text style={styles.copy}>{branch.name} · {branch.code}</Text>
        </TouchableOpacity>)}
      </SectionCard>
      <Button title={title} disabled={busy || loading || !branches.length} onPress={() => {submit().catch(() => undefined);}} localizeTitle />
    </>}
  </ScrollView></DashboardShell>;
}

const styles = StyleSheet.create({
  content: {padding: spacing.lg, gap: spacing.md},
  input: {minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: spacing.md, color: colors.ink},
  branch: {padding: spacing.md, borderRadius: 10, borderWidth: 1, borderColor: colors.border},
  selected: {borderColor: colors.primary, backgroundColor: colors.soft},
  copy: {...typography.body, color: colors.ink},
  error: {...typography.body, color: colors.danger.text},
  success: {...typography.body, color: colors.paid.text},
});
