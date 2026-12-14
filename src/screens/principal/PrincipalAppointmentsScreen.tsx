import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput } from 'react-native';


import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../services/api/apiClient';
import { principalAppointmentOperationId, principalAppointmentService, type PrincipalAppointment } from '../../services/principal/appointmentService';
import { Button, DashboardShell, DashboardStateCard, SectionCard } from '../../components/hiraDashboard';
import { colors, spacing, typography } from '../../theme/hiraDashboard';
import {LocalizedText} from '../../components/localization/LocalizedText';
import {LocalizedTextInput} from '../../components/localization/LocalizedTextInput';



const styles = StyleSheet.create({ screen: { flex: 1 }, input: { minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: spacing.sm, color: colors.ink, marginTop: spacing.sm } });
const message = (error: unknown) => error instanceof ApiError && error.status === 401 ? 'Your session expired. Sign in again.' : error instanceof ApiError && error.status === 403 ? 'Principal appointment authority is unavailable.' : error instanceof ApiError && error.status === 404 ? 'This appointment is unavailable in the current Branch scope.' : error instanceof ApiError && error.status === 409 ? 'The appointment changed. Refresh and review the current record.' : 'Appointments are unavailable. Check your connection and retry.';

export default function PrincipalAppointmentsScreen() {
  const { user, accessToken } = useAuth();
  if (!user || user.role !== 'principal' || !accessToken) return null;
  const scopeKey = JSON.stringify([user.id, user.role, user.branchId, accessToken]);
  return <PrincipalAppointmentsWorkspace key={scopeKey} accessToken={accessToken} />;
}

function PrincipalAppointmentsWorkspace({ accessToken }: { accessToken: string }) {
  const alive = useRef(true), generation = useRef(0), locked = useRef(false);
  const retryOperations = useRef(new Map<string, string>());
  const [items, setItems] = useState<PrincipalAppointment[]>([]);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null), [actionError, setActionError] = useState<string | null>(null);
  const [title, setTitle] = useState('Parent meeting'), [date, setDate] = useState(''), [startTime, setStartTime] = useState(''), [endTime, setEndTime] = useState('');
  const [reason, setReason] = useState('');
  const reload = useCallback(async () => {
    if (!accessToken) return;
    const current = ++generation.current; setLoading(true); setError(null);
    try { const result = await principalAppointmentService.list(accessToken); if (alive.current && current === generation.current) setItems(result.items); }
    catch (failure) { if (alive.current && current === generation.current) setError(message(failure)); }
    finally { if (alive.current && current === generation.current) setLoading(false); }
  }, [accessToken]);
  useEffect(() => {
    const effectGeneration = generation.current;
    alive.current = true;
    setItems([]); setError(null); setActionError(null); retryOperations.current.clear();
    reload();
    return () => { alive.current = false; generation.current = Math.max(generation.current, effectGeneration) + 1; };
  }, [accessToken, reload]);
  const offer = async () => {
    if (locked.current) return;
    locked.current = true; setBusy(true); setActionError(null);
    const payloadKey = `offer:${title.trim()}:${date}:${startTime}:${endTime}`;
    const operationId = retryOperations.current.get(payloadKey) ?? principalAppointmentOperationId();
    retryOperations.current.set(payloadKey, operationId);
    try { await principalAppointmentService.offer(accessToken, { title, date, startTime, endTime, clientOperationId: operationId }); retryOperations.current.delete(payloadKey); setTitle('Parent meeting'); setDate(''); setStartTime(''); setEndTime(''); setActionError('Availability published.'); await reload(); }
    catch (failure) { setActionError(message(failure)); if (failure instanceof ApiError && failure.status === 409) await reload(); }
    finally { locked.current = false; setBusy(false); }
  };
  const act = async (row: PrincipalAppointment, action: 'cancel' | 'complete' | 'no-show' | 'correct-no-show') => {
    if (locked.current || action === 'no-show' && reason.trim().length < 3) { if (action === 'no-show') setActionError('Enter a short reason for recording a no-show.'); return; }
    locked.current = true; setBusy(true); setActionError(null);
    const reasonValue = action === 'no-show' || action === 'correct-no-show' ? reason.trim() : '';
    const payloadKey = `${action}:${row.appointmentId}:${row.revision}:${reasonValue}`;
    const operationId = retryOperations.current.get(payloadKey) ?? principalAppointmentOperationId();
    retryOperations.current.set(payloadKey, operationId);
    try { await principalAppointmentService.act(accessToken, row.appointmentId, action, { revision: row.revision, clientOperationId: operationId, ...(reasonValue ? {reason: reasonValue} : {}) }); retryOperations.current.delete(payloadKey); setReason(''); setActionError(action === 'no-show' ? 'No-show recorded for the appointment.' : action === 'correct-no-show' ? 'No-show correction recorded in appointment history.' : 'Appointment updated.'); await reload(); }
    catch (failure) { setActionError(message(failure)); if (failure instanceof ApiError && failure.status === 409) await reload(); }
    finally { locked.current = false; setBusy(false); }
  };
  return <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'android' ? 'height' : 'padding'}><DashboardShell>
    <LocalizedText style={{...typography.h2, color: colors.ink}}>School appointments</LocalizedText>
    <Text style={{...typography.body, color: colors.muted}}>Manage only appointments offered by your Principal account. Parent booking is reauthorized against the current verified child and enrollment.</Text>
    <SectionCard title="Offer availability" localizeTitle>
      <LocalizedTextInput accessibilityLabel="Meeting title" value={title} onChangeText={setTitle} maxLength={120} style={styles.input}  localizeLabels/>
      <TextInput accessibilityLabel="Meeting date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" style={styles.input} />
      <LocalizedTextInput accessibilityLabel="Meeting start time" value={startTime} onChangeText={setStartTime} placeholder="HH:mm" style={styles.input}  localizeLabels/>
      <LocalizedTextInput accessibilityLabel="Meeting end time" value={endTime} onChangeText={setEndTime} placeholder="HH:mm" style={styles.input}  localizeLabels/>
      <Button title="Publish availability" disabled={busy || !title.trim() || !date || !startTime || !endTime} onPress={offer} />
    </SectionCard>
    <DashboardStateCard loading={loading} error={error} onRetry={reload} />
    {actionError ? <Text accessibilityRole="alert" style={{...typography.body, color: colors.primary}}>{actionError}</Text> : null}
    {items.map(row => <SectionCard key={row.appointmentId} title={row.title}>
      <Text style={{...typography.body, color: colors.ink}}>{row.date} · {row.startTime}–{row.endTime} · {row.status.replaceAll('_', ' ')}</Text>
      {row.history.length ? <Text style={{...typography.caption, color: colors.muted, marginTop: spacing.xs}}>Recent history: {row.history.slice(-5).map(event => `${event.action.replaceAll('_', ' ')} · ${event.date} ${event.startTime}–${event.endTime}`).join(' | ')}</Text> : null}
      {row.studentName ? <Text style={{...typography.body, color: colors.muted}}>Student: {row.studentName}</Text> : null}
      {row.parentReason ? <Text style={{...typography.body, color: colors.muted}}>Meeting request: {row.parentReason}</Text> : null}
      {row.status === 'confirmed' ? <>
        <Button title="Cancel appointment" variant="secondary" disabled={busy} onPress={() => Alert.alert('Cancel appointment?', 'This changes the appointment record and does not affect attendance.', [{text: 'Keep appointment', style: 'cancel'}, {text: 'Cancel appointment', style: 'destructive', onPress: () => { act(row, 'cancel'); }}])}  localizeTitle/>
        <TextInput accessibilityLabel="No-show reason" value={reason} onChangeText={setReason} placeholder="Reason for a no-show record" maxLength={500} style={styles.input} />
        <Button title="Record no-show after meeting ends" variant="secondary" disabled={busy} onPress={() => Alert.alert('Record no-show?', 'This records an appointment outcome only.', [{text: 'Cancel', style: 'cancel'}, {text: 'Record no-show', onPress: () => { act(row, 'no-show'); }}])} />
        <Button title="Complete after meeting ends" variant="secondary" disabled={busy} onPress={() => Alert.alert('Complete appointment?', 'This records an appointment outcome only.', [{text: 'Cancel', style: 'cancel'}, {text: 'Complete', onPress: () => { act(row, 'complete'); }}])} />
      </> : null}
      {row.status === 'no_show' ? <>
        <TextInput accessibilityLabel="No-show correction reason" value={reason} onChangeText={setReason} placeholder="Reason for correcting the record" maxLength={500} style={styles.input} />
        <Button title="Record no-show correction" variant="secondary" disabled={busy} onPress={() => Alert.alert('Correct no-show record?', 'The existing history will be retained.', [{text: 'Cancel', style: 'cancel'}, {text: 'Record correction', onPress: () => { act(row, 'correct-no-show'); }}])} />
      </> : null}
      <Text style={{...typography.caption, color: colors.muted}}>Appointment status does not change attendance or authorize physical release.</Text>
    </SectionCard>)}
    <Button title="Refresh appointments" variant="secondary" disabled={busy || loading} onPress={reload}  localizeTitle/>
  </DashboardShell></KeyboardAvoidingView>;
}
