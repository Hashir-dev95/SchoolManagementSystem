import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput } from 'react-native';


import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ApiError } from '../../services/api/apiClient';
import { useAuth } from '../../context/AuthContext';
import { Button, DashboardShell, ScreenHeading, SectionCard } from '../../components/hiraDashboard';
import { colors, spacing, typography } from '../../theme/hiraDashboard';
import { counselorAppointmentService, counselorOperationId, type CounselorAppointment } from '../../services/counselor/appointmentService';
import type { CounselorStackParamList } from '../../navigation/CounselorNavigator';
import {LocalizedTextInput} from '../../components/localization/LocalizedTextInput';


type Intent = { fingerprint: string; operationId: string };
const initialSlot = { title: 'Counselor appointment', date: '', startTime: '10:00', endTime: '10:30' };
const ignoreFailure = (promise: Promise<unknown>) => { promise.catch(() => undefined); };
const safeMessage = (error: unknown) => error instanceof ApiError && error.status === 401 ? 'Session unavailable. Sign in again.' : error instanceof ApiError && error.status === 403 ? 'This Counselor action is unavailable in the current scope.' : error instanceof ApiError && error.status === 404 ? 'This appointment is unavailable in the current scope.' : error instanceof ApiError && error.status === 409 ? 'The appointment changed. Current records have been refreshed.' : 'Appointment service is unavailable. Please retry.';

export default function CounselorAppointmentsScreen() {
  const { user, accessToken, logout } = useAuth();
  const navigation = useNavigation<NativeStackNavigationProp<CounselorStackParamList>>();
  const route = useRoute();
  const requestedId = (route.params as {appointmentId?: string} | undefined)?.appointmentId;
  const [items, setItems] = useState<CounselorAppointment[]>([]);
  const [slot, setSlot] = useState(initialSlot);
  const [reschedule, setReschedule] = useState<Record<string, {date: string; startTime: string; endTime: string}>>({});
  const [reason, setReason] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const generation = useRef(0);
  const lock = useRef(false);
  const intents = useRef(new Map<string, Intent>());
  const allowed = user?.role === 'counselor';
  const load = useCallback(async () => {
    const current = ++generation.current;
    if (!allowed || !accessToken) { setItems([]); setLoading(false); return; }
    setItems([]);
    setLoading(true); setError('');
    try { const response = await counselorAppointmentService.list(accessToken); if (current === generation.current) setItems(response.items); }
    catch (failure) { if (current === generation.current) { setItems([]); setError(safeMessage(failure)); if (failure instanceof ApiError && failure.status === 401) ignoreFailure(logout()); } }
    finally { if (current === generation.current) setLoading(false); }
  }, [accessToken, allowed, logout]);
  useFocusEffect(useCallback(() => { ignoreFailure(load()); return () => { generation.current++; intents.current.clear(); }; }, [load]));
  const getOperation = (key: string, payload: unknown) => {
    const fingerprint = JSON.stringify(payload);
    const current = intents.current.get(key);
    if (current?.fingerprint === fingerprint) return current.operationId;
    const value = {fingerprint, operationId: counselorOperationId()};
    intents.current.set(key, value); return value.operationId;
  };
  const act = async (row: CounselorAppointment, action: Parameters<typeof counselorAppointmentService.act>[2], payload: Record<string, unknown>) => {
    if (lock.current || !accessToken || !allowed) return;
    lock.current = true; setBusy(true); setError(''); setStatus('');
    const key = `${action}:${row.appointmentId}`;
    const body = {revision: row.revision, ...payload, clientOperationId: getOperation(key, [row.revision, payload])};
    const current = generation.current;
    try {
      await counselorAppointmentService.act(accessToken, row.appointmentId, action, body);
      intents.current.delete(key);
      if (current === generation.current) { setStatus('Appointment updated. Current server status is reloaded.'); await load(); }
    } catch (failure) {
      if (current === generation.current) { setError(safeMessage(failure)); if (failure instanceof ApiError && failure.status === 409) { await load(); setError(safeMessage(failure)); } }
    } finally { lock.current = false; setBusy(false); }
  };
  const createSlot = async () => {
    if (lock.current || !accessToken || !allowed) return;
    lock.current = true; setBusy(true); setError(''); setStatus('');
    const payload = {title: slot.title.trim(), date: slot.date, startTime: slot.startTime, endTime: slot.endTime};
    const key = 'offer'; const operationId = getOperation(key, payload); const current = generation.current;
    try { await counselorAppointmentService.offer(accessToken, {...payload, clientOperationId: operationId}); intents.current.delete(key); if (current === generation.current) { setSlot(initialSlot); setStatus('Availability published.'); await load(); } }
    catch (failure) { if (current === generation.current) { setError(safeMessage(failure)); if (failure instanceof ApiError && failure.status === 409) { await load(); setError(safeMessage(failure)); } } }
    finally { lock.current = false; setBusy(false); }
  };
  return <DashboardShell><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
    <ScreenHeading title="Counselor appointments" subtitle="Manage only your own appointment times and current assigned Student participation. Appointment status does not authorize any operational action." />
    <Button title="Notifications" variant="secondary" onPress={() => navigation.navigate('CounselorNotifications')}  localizeTitle/>
    {loading ? <ActivityIndicator accessibilityLabel="Loading appointments" color={colors.primary} /> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {status ? <Text accessibilityLiveRegion="polite" style={styles.success}>{status}</Text> : null}
    <SectionCard title="Offer availability" localizeTitle>
      <LocalizedTextInput accessibilityLabel="Appointment title" style={styles.input} value={slot.title} editable={!busy} onChangeText={title => setSlot(value => ({...value, title}))} placeholder="Appointment title" maxLength={120}  localizeLabels/>
      <TextInput accessibilityLabel="Appointment date" style={styles.input} value={slot.date} editable={!busy} onChangeText={date => setSlot(value => ({...value, date}))} placeholder="YYYY-MM-DD" />
      <TextInput accessibilityLabel="Start time" style={styles.input} value={slot.startTime} editable={!busy} onChangeText={startTime => setSlot(value => ({...value, startTime}))} placeholder="HH:mm" />
      <TextInput accessibilityLabel="End time" style={styles.input} value={slot.endTime} editable={!busy} onChangeText={endTime => setSlot(value => ({...value, endTime}))} placeholder="HH:mm" />
      <Button title={busy ? 'Saving…' : 'Offer appointment time'} disabled={busy || !slot.date.trim() || !slot.title.trim()} onPress={() => { ignoreFailure(createSlot()); }} />
    </SectionCard>
    {requestedId && !items.some(item => item.appointmentId === requestedId) ? <Text accessibilityRole="alert" style={styles.muted}>This appointment is no longer available in your current scope.</Text> : null}
    {!loading && !items.length ? <SectionCard title="No appointments"><Text style={styles.muted}>No availability or current assigned appointments are available.</Text></SectionCard> : null}
    {items.map(row => <SectionCard key={row.appointmentId} title={row.title}>
      <Text style={styles.text}>{row.date} · {row.startTime}–{row.endTime} · {row.status.replaceAll('_', ' ')}</Text>
      {row.studentName ? <Text style={styles.muted}>Current assigned Student: {row.studentName}</Text> : null}
      {row.parentReason ? <Text style={styles.muted}>Parent’s meeting reason: {row.parentReason}</Text> : null}
      {row.history.length ? <Text style={styles.muted}>History: {row.history.slice(-5).map(event => `${event.action.replaceAll('_', ' ')} · ${event.date} ${event.startTime}`).join(' | ')}</Text> : null}
      {['available', 'confirmed'].includes(row.status) ? <>
        <Button title="Cancel appointment" variant="secondary" disabled={busy} onPress={() => { ignoreFailure(act(row, 'cancel', {})); }}  localizeTitle/>
        <TextInput accessibilityLabel={`New date for ${row.title}`} style={styles.input} placeholder="New date YYYY-MM-DD" value={reschedule[row.appointmentId]?.date ?? ''} editable={!busy} onChangeText={date => setReschedule(value => ({...value, [row.appointmentId]: {...(value[row.appointmentId] ?? {startTime: row.startTime, endTime: row.endTime}), date}}))} />
        <TextInput accessibilityLabel={`New start time for ${row.title}`} style={styles.input} placeholder="New start HH:mm" value={reschedule[row.appointmentId]?.startTime ?? row.startTime} editable={!busy} onChangeText={startTime => setReschedule(value => ({...value, [row.appointmentId]: {...(value[row.appointmentId] ?? {date: row.date, endTime: row.endTime}), startTime}}))} />
        <TextInput accessibilityLabel={`New end time for ${row.title}`} style={styles.input} placeholder="New end HH:mm" value={reschedule[row.appointmentId]?.endTime ?? row.endTime} editable={!busy} onChangeText={endTime => setReschedule(value => ({...value, [row.appointmentId]: {...(value[row.appointmentId] ?? {date: row.date, startTime: row.startTime}), endTime}}))} />
        <Button title="Reschedule" variant="secondary" disabled={busy || !reschedule[row.appointmentId]?.date} onPress={() => { ignoreFailure(act(row, 'reschedule', reschedule[row.appointmentId] ?? {})); }} />
      </> : null}
      {row.status === 'confirmed' ? <>
        <Button title="Mark completed" disabled={busy} onPress={() => { ignoreFailure(act(row, 'complete', {})); }} />
        <TextInput accessibilityLabel={`No-show reason for ${row.title}`} style={styles.input} placeholder="Reason if recording a no-show" value={reason[row.appointmentId] ?? ''} editable={!busy} onChangeText={value => setReason(current => ({...current, [row.appointmentId]: value}))} />
        <Button title="Record no-show" variant="secondary" disabled={busy || (reason[row.appointmentId] ?? '').trim().length < 3} onPress={() => { ignoreFailure(act(row, 'no-show', {reason: reason[row.appointmentId]?.trim()})); }} />
      </> : null}
      {row.status === 'no_show' ? <Button title="Correct no-show" variant="secondary" disabled={busy || (reason[row.appointmentId] ?? '').trim().length < 3} onPress={() => { ignoreFailure(act(row, 'correct-no-show', {reason: reason[row.appointmentId]?.trim()})); }} /> : null}
      {row.status === 'completed' ? <>
        <Text style={styles.muted}>Private follow-up is visible only in this authorized Counselor appointment.</Text>
        <TextInput accessibilityLabel={`Private follow-up for ${row.title}`} style={[styles.input, styles.note]} multiline maxLength={2000} value={notes[row.appointmentId] ?? row.privateFollowUp ?? ''} editable={!busy} onChangeText={value => setNotes(current => ({...current, [row.appointmentId]: value}))} placeholder="Appointment-specific private follow-up" />
        <Button title="Save private follow-up" variant="secondary" disabled={busy} onPress={() => { ignoreFailure(act(row, 'private-follow-up', {privateFollowUp: notes[row.appointmentId] ?? row.privateFollowUp ?? ''})); }} />
      </> : null}
    </SectionCard>)}
  </ScrollView></DashboardShell>;
}

const styles = StyleSheet.create({ content: { padding: spacing.lg, gap: spacing.md }, input: { minHeight: 46, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: spacing.md, color: colors.ink, marginVertical: spacing.xs, fontFamily: typography.body.fontFamily }, note: { minHeight: 96, textAlignVertical: 'top', paddingTop: spacing.sm }, text: { ...typography.body, color: colors.ink }, muted: { ...typography.body, color: colors.muted }, error: { ...typography.body, color: colors.danger.text }, success: { ...typography.body, color: colors.paid.text } });
