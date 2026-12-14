import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity } from "react-native";


import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../context/AuthContext';
import { hasPermission, PERMISSIONS } from '../../constants/permissions';
import { adminService } from '../../services/admin/adminService';
import { Button, DashboardShell, ScreenHeading, SectionCard } from '../../components/hiraDashboard';
import { colors, spacing, typography } from '../../theme/hiraDashboard';
import {LocalizedText} from '../../components/localization/LocalizedText';
import {LocalizedTextInput} from '../../components/localization/LocalizedTextInput';



type Branch = { id: string; name: string; code: string };
const empty = { fullName: '', email: '', password: '' };
const passwordBytes = (value: string) => Array.from(value).reduce((bytes, char) => {
  const code = char.codePointAt(0)!;
  return bytes + (code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4);
}, 0);
const ignoreFailure = (promise: Promise<unknown>) => { promise.catch(() => undefined); };

export default function CreateCounselorScreen() {
  const { user, accessToken } = useAuth();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState('');
  const [form, setForm] = useState(empty);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const generation = useRef(0);
  const allowed = user?.role === 'super_admin' && hasPermission(user.role, PERMISSIONS.COUNSELORS_CREATE);
  const load = useCallback(async () => {
    const current = ++generation.current;
    if (!allowed || !accessToken) { setBranches([]); setLoading(false); return; }
    setLoading(true); setError('');
    try {
      const response = await adminService.getCounselorBranches(accessToken);
      if (current !== generation.current) return;
      setBranches(response.data);
      setBranchId(value => response.data.some(item => item.id === value) ? value : '');
    } catch (failure) { if (current === generation.current) { setBranches([]); setError(failure instanceof Error ? failure.message : 'Unable to load active branches.'); } }
    finally { if (current === generation.current) setLoading(false); }
  }, [accessToken, allowed]);
  useFocusEffect(useCallback(() => { ignoreFailure(load()); return () => { generation.current++; }; }, [load]));
  const valid = form.fullName.trim().length >= 2 && form.fullName.trim().length <= 100 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()) && form.password.length >= 12 && passwordBytes(form.password) <= 72 && branches.some(item => item.id === branchId);
  const create = async () => {
    if (busy || !allowed || !accessToken) return;
    if (!valid) { setError('Enter a valid name, email, 12-character password, and active branch.'); return; }
    const current = generation.current; setBusy(true); setError(''); setMessage('');
    try {
      const response = await adminService.createCounselor(accessToken, { fullName: form.fullName.trim(), email: form.email.trim().toLowerCase(), password: form.password, branchId });
      if (current !== generation.current) return;
      if (!response.success || response.data?.role !== 'counselor' || response.data.branchId !== branchId || !response.data.id) throw new Error('The server response did not confirm a Counselor account.');
      setForm(empty); setMessage('Counselor account created. Student service scope still requires a Principal assignment.');
    } catch (failure) { if (current === generation.current) setError(failure instanceof Error ? failure.message : 'Unable to create Counselor account.'); }
    finally { if (current === generation.current) setBusy(false); }
  };
  return <DashboardShell><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
    <ScreenHeading title="Create Counselor" subtitle="Only Super Admin can provision a Counselor login. Student appointment eligibility is assigned separately by a Principal." />
    {loading ? <ActivityIndicator accessibilityLabel="Loading active branches" color={colors.primary} /> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {message ? <Text accessibilityLiveRegion="polite" style={styles.success}>{message}</Text> : null}
    <SectionCard title="Account details" localizeTitle>
      <LocalizedTextInput accessibilityLabel="Counselor name" placeholder="Full name" value={form.fullName} editable={!busy} onChangeText={fullName => setForm(value => ({ ...value, fullName }))} style={styles.input}  localizeLabels/>
      <LocalizedTextInput accessibilityLabel="Counselor email" placeholder="Email" autoCapitalize="none" keyboardType="email-address" value={form.email} editable={!busy} onChangeText={email => setForm(value => ({ ...value, email }))} style={styles.input}  localizeLabels/>
      <LocalizedTextInput accessibilityLabel="Temporary password" placeholder="Password (minimum 12 characters)" secureTextEntry value={form.password} editable={!busy} onChangeText={password => setForm(value => ({ ...value, password }))} style={styles.input}  localizeLabels/>
    </SectionCard>
    <SectionCard title="Active branch" localizeTitle>
      {!branches.length && !loading ? <LocalizedText style={styles.muted}>No active branches are available.</LocalizedText> : null}
      {branches.map(branch => <TouchableOpacity key={branch.id} accessibilityRole="radio" accessibilityState={{ checked: branchId === branch.id }} onPress={() => setBranchId(branch.id)} style={[styles.branch, branchId === branch.id && styles.selected]}><Text style={styles.name}>{branch.name} · {branch.code}</Text></TouchableOpacity>)}
    </SectionCard>
    <Button title={busy ? 'Creating…' : 'Create Counselor account'} disabled={busy || loading || !allowed} onPress={() => { ignoreFailure(create()); }} />
  </ScrollView></DashboardShell>;
}

const styles = StyleSheet.create({ content: { padding: spacing.lg, gap: spacing.md }, input: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: spacing.md, color: colors.ink, marginVertical: spacing.xs, fontFamily: typography.body.fontFamily }, branch: { padding: spacing.md, borderRadius: 10, borderWidth: 1, borderColor: colors.border, marginVertical: spacing.xs }, selected: { borderColor: colors.primary, backgroundColor: colors.soft }, name: { ...typography.body, color: colors.ink }, muted: { ...typography.body, color: colors.muted }, error: { ...typography.body, color: colors.danger.text }, success: { ...typography.body, color: colors.paid.text } });
