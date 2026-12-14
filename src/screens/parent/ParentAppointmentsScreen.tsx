import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput } from 'react-native';


import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../services/api/apiClient';
import { parentService, type VerifiedChild } from '../../services/parent/parentService';
import { parentAppointmentOperationId, parentAppointmentService, type ParentAppointment, type ParentAppointmentPage } from '../../services/parent/appointmentService';
import { Button, DashboardShell, DashboardStateCard, SectionCard, WorkspaceTabs } from '../../components/hiraDashboard';
import { ParentPageIntro } from '../../components/parent/ParentUI';
import { colors, spacing, typography } from '../../theme/hiraDashboard';
import type { ParentStackParamList } from '../../navigation/ParentNavigator';
import type { RouteProp } from '@react-navigation/native';

const styles = StyleSheet.create({
  screen: { flex: 1 },
  input: { minHeight: 80, borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: spacing.sm, color: colors.ink, marginTop: spacing.sm },
});

const label = (child: VerifiedChild) => `${child.fullName} · ${child.enrollment.schoolClass.name} ${child.enrollment.section.name}`;
const safeError = (error: unknown) => error instanceof ApiError && error.status === 401
  ? 'Your session expired. Sign in again to continue.'
  : error instanceof ApiError && error.status === 403
  ? 'Verified child access is unavailable. Refresh the child list or contact the school.'
  : error instanceof ApiError && error.status === 404
  ? 'This appointment is no longer available in the current child scope.'
  : error instanceof ApiError && error.status === 409
  ? 'The appointment changed. Current information has been refreshed; review it before trying again.'
  : 'Appointments could not be loaded. Check your connection and retry.';

export default function ParentAppointmentsScreen({ route }: { route: RouteProp<ParentStackParamList, 'ParentAppointments'> }) {
  const { user, accessToken } = useAuth();
  if (!user || !accessToken) return null;
  return <AppointmentsWorkspace key={JSON.stringify([user.id, user.role, user.branchId, accessToken])} token={accessToken} requestedStudentId={route.params?.studentId} requestedAppointmentId={route.params?.appointmentId} />;
}

function AppointmentsWorkspace({ token, requestedStudentId, requestedAppointmentId }: { token: string; requestedStudentId?: string; requestedAppointmentId?: string }) {
  const generation = useRef(0);
  const locked = useRef(false);
  const intents = useRef(new Map<string, { fingerprint: string; operationId: string }>());
  const [children, setChildren] = useState<VerifiedChild[]>([]);
  const [selected, setSelected] = useState('');
  const [page, setPage] = useState<ParentAppointmentPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [attempt, setAttempt] = useState(0);
  const [rescheduleFor, setRescheduleFor] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  const loadChildren = useCallback(async () => {
    const current = ++generation.current;
    setLoading(true); setError(null); setPage(null); setChildren([]);
    try {
      const result = await parentService.children(token);
      if (!live.current || current !== generation.current) return;
      setChildren(result.items);
      setSelected(value => result.items.some(child => child.studentId === requestedStudentId)
        ? requestedStudentId!
        : result.items.some(child => child.studentId === value) ? value : result.items[0]?.studentId ?? '');
    } catch (failure) {
      if (live.current && current === generation.current) setError(safeError(failure));
    } finally {
      if (live.current && current === generation.current) setLoading(false);
    }
  }, [requestedStudentId, token]);
  useEffect(() => { loadChildren(); }, [loadChildren]);

  const refresh = useCallback(async () => {
    if (!selected) { setPage(null); return; }
    const current = ++generation.current;
    setLoading(true); setError(null); setPage(null);
    try {
      const value = await parentAppointmentService.list(token, selected);
      if (live.current && current === generation.current) setPage(value);
    } catch (failure) {
      if (live.current && current === generation.current) setError(safeError(failure));
    } finally {
      if (live.current && current === generation.current) setLoading(false);
    }
  }, [selected, token]);
  useEffect(() => { refresh(); }, [refresh, attempt]);

  const intent = (key: string, fingerprint: string) => {
    const previous = intents.current.get(key);
    if (previous?.fingerprint === fingerprint) return previous.operationId;
    const operationId = parentAppointmentOperationId();
    intents.current.set(key, { fingerprint, operationId });
    return operationId;
  };
  const book = (appointment: ParentAppointment) => {
    const reason = (reasons[appointment.appointmentId] ?? '').trim();
    if (reason.length < 3) { setActionError('Enter a short meeting reason before booking.'); return; }
    Alert.alert('Book a school meeting?', `${appointment.staffName || appointment.teacherName} · ${appointment.date} · ${appointment.startTime}`, [
      { text: 'Keep browsing', style: 'cancel' },
      { text: 'Book appointment', onPress: () => { runBook(appointment, reason).catch(() => undefined); } },
    ]);
  };
  const runBook = async (appointment: ParentAppointment, reason: string) => {
    if (locked.current || !selected) return;
    locked.current = true; setBusy(true); setActionError(null);
    const key = `book:${appointment.appointmentId}`;
    const fingerprint = JSON.stringify([selected, appointment.revision, reason]);
    try {
      await parentAppointmentService.book(token, selected, appointment.appointmentId, {
        revision: appointment.revision,
        clientOperationId: intent(key, fingerprint),
        reason,
      });
      intents.current.delete(key);
      if (live.current) {
        setActionError('Your appointment is confirmed by the school service.');
        setReasons(value => ({ ...value, [appointment.appointmentId]: '' }));
        setAttempt(value => value + 1);
      }
    } catch (failure) {
      if (live.current) {
        setActionError(safeError(failure));
        if (failure instanceof ApiError && failure.status === 409) setAttempt(value => value + 1);
      }
    } finally { locked.current = false; if (live.current) setBusy(false); }
  };
  const cancel = (appointment: ParentAppointment) => Alert.alert('Cancel this appointment?', 'The staff member’s time will be released. You can then select another available time.', [
    { text: 'Keep appointment', style: 'cancel' },
    { text: 'Cancel appointment', style: 'destructive', onPress: () => { runCancel(appointment).catch(() => undefined); } },
  ]);
  const runCancel = async (appointment: ParentAppointment) => {
    if (locked.current || !selected) return;
    locked.current = true; setBusy(true); setActionError(null);
    const key = `cancel:${appointment.appointmentId}`;
    const fingerprint = JSON.stringify([selected, appointment.revision]);
    try {
      await parentAppointmentService.cancel(token, selected, appointment.appointmentId, { revision: appointment.revision, clientOperationId: intent(key, fingerprint) });
      intents.current.delete(key);
      if (live.current) { setActionError('Appointment cancelled. The available times have been refreshed.'); setAttempt(value => value + 1); }
    } catch (failure) {
      if (live.current) { setActionError(safeError(failure)); if (failure instanceof ApiError && failure.status === 409) setAttempt(value => value + 1); }
    } finally { locked.current = false; if (live.current) setBusy(false); }
  };

  const reschedule = async (current: ParentAppointment, replacement: ParentAppointment) => {
    if (locked.current || !selected) return;
    locked.current = true; setBusy(true); setActionError(null);
    const key = `reschedule:${current.appointmentId}`;
    const fingerprint = JSON.stringify([selected, current.revision, replacement.appointmentId, replacement.revision]);
    try {
      await parentAppointmentService.reschedule(token, selected, current.appointmentId, {
        revision: current.revision,
        replacementAppointmentId: replacement.appointmentId,
        clientOperationId: intent(key, fingerprint),
      });
      intents.current.delete(key); setRescheduleFor(null);
      if (live.current) { setActionError('Your new appointment time is confirmed.'); setAttempt(value => value + 1); }
    } catch (failure) {
      if (live.current) { setActionError(safeError(failure)); if (failure instanceof ApiError && failure.status === 409) setAttempt(value => value + 1); }
    } finally { locked.current = false; if (live.current) setBusy(false); }
  };

  const child = children.find(value => value.studentId === selected);
  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'android' ? 'height' : 'padding'}>
      <DashboardShell keyboardShouldPersistTaps="handled">
        <ParentPageIntro eyebrow="Family services" title="PTM appointments" subtitle="Choose an available Teacher, Principal, or assigned Counselor meeting for a verified child." />
        <DashboardStateCard loading={loading && !children.length} error={error && !children.length ? error : null} onRetry={() => loadChildren()} />
        {children.length > 1 ? <WorkspaceTabs items={children.map(label)} selected={child ? label(child) : ''} accessibilityLabel="Verified children" onSelect={value => { if (busy) return; const next = children.find(item => label(item) === value); if (next) { generation.current++; setPage(null); setReasons({}); intents.current.clear(); setSelected(next.studentId); setError(null); } }} /> : null}
        {!loading && !children.length && !error ? <Text style={{ ...typography.body, color: colors.muted }}>No verified children are available for this account.</Text> : null}
        {child ? <SectionCard title={`${child.fullName} · ${child.enrollment.schoolClass.name} ${child.enrollment.section.name}`}>
          <Text style={{ ...typography.body, color: colors.muted }}>Only currently eligible staff appointments are shown for this verified child. Times use {page?.timezone ?? 'school time'}; available slots are shown through {page?.availabilityThrough ?? 'the upcoming school calendar window'}.</Text>
        </SectionCard> : null}
        <DashboardStateCard loading={loading && !!selected} error={error && !!children.length ? error : null} onRetry={async () => setAttempt(value => value + 1)} />
        {actionError ? <Text accessibilityRole="alert" style={{ ...typography.body, color: colors.primary, marginVertical: spacing.sm }}>{actionError}</Text> : null}
        {page && !loading ? <>
          {!page.items.length ? <SectionCard title="No appointment records"><Text style={{ ...typography.body, color: colors.muted }}>There are no eligible open slots or prior bookings for this child.</Text></SectionCard> : null}
          {requestedAppointmentId && !page.items.some(item => item.appointmentId === requestedAppointmentId) ? <Text accessibilityRole="alert" style={{ ...typography.body, color: colors.muted }}>This appointment is no longer available for the selected verified child.</Text> : null}
          {page.items.map(item => <SectionCard key={item.appointmentId} title={`${item.appointmentId === requestedAppointmentId ? 'Selected appointment · ' : ''}${item.title}`}>
            <Text style={{ ...typography.body, color: colors.ink }}>{item.staffName || item.teacherName} · {item.date} · {item.startTime}–{item.endTime}</Text>
            <Text style={{ ...typography.body, color: colors.muted, marginTop: spacing.xs }}>Status: {item.status.replaceAll('_', ' ')}</Text>
            {item.history.length ? <Text style={{ ...typography.caption, color: colors.muted, marginTop: spacing.xs }}>Recent history: {item.history.slice(-5).map(event => `${event.action.replaceAll('_', ' ')} · ${event.date} ${event.startTime}–${event.endTime}`).join(' | ')}</Text> : null}
            {item.status === 'available' ? <>
              <TextInput
                accessibilityLabel="Meeting reason"
                value={reasons[item.appointmentId] ?? ''}
                onChangeText={value => setReasons(current => ({ ...current, [item.appointmentId]: value }))}
                placeholder="Brief reason for the meeting"
                maxLength={500}
                multiline
                editable={!busy}
                style={styles.input}
              />
              <Button title="Book appointment" disabled={busy} onPress={() => book(item)} />
            </> : null}
            {item.parentReason ? <Text style={{ ...typography.body, color: colors.muted, marginTop: spacing.sm }}>Your meeting reason: {item.parentReason}</Text> : null}
            {item.canCancel ? <Button title="Cancel appointment" variant="secondary" disabled={busy} onPress={() => cancel(item)}  localizeTitle/> : null}
            {item.canReschedule ? <Button title={rescheduleFor === item.appointmentId ? 'Close new-time choices' : 'Choose a new time'} variant="secondary" disabled={busy} onPress={() => setRescheduleFor(value => value === item.appointmentId ? null : item.appointmentId)} /> : null}
          </SectionCard>)}
          {rescheduleFor ? <SectionCard title="Select an available replacement time">
            {page.items.filter(item => item.status === 'available').map(slot => <Button key={slot.appointmentId} title={`${slot.staffName || slot.teacherName} · ${slot.date} · ${slot.startTime}–${slot.endTime}`} variant="secondary" disabled={busy} onPress={() => {
              const current = page.items.find(item => item.appointmentId === rescheduleFor);
              if (!current) return;
              Alert.alert('Reschedule this meeting?', `Move it to ${slot.staffName || slot.teacherName} · ${slot.date} · ${slot.startTime}?`, [
                { text: 'Keep current time', style: 'cancel' },
                { text: 'Confirm new time', onPress: () => { reschedule(current, slot).catch(() => undefined); } },
              ]);
            }} />)}
            {!page.items.some(item => item.status === 'available') ? <Text style={{ ...typography.body, color: colors.muted }}>No replacement time is currently available. Your existing booking remains unchanged.</Text> : null}
          </SectionCard> : null}
        </> : null}
        <Button title="Refresh appointments" variant="secondary" disabled={busy || loading} onPress={() => setAttempt(value => value + 1)}  localizeTitle/>
      </DashboardShell>
    </KeyboardAvoidingView>
  );
}
