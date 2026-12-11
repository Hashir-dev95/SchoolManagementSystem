import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../context/AuthContext';
import { hasPermission, PERMISSIONS } from '../../constants/permissions';
import { counselorAppointmentAssignments, type CounselorAssignment, type CounselorOption, type CounselorStudentOption } from '../../services/principal/counselorAppointmentAssignments';
import { Button, DashboardShell, ScreenHeading, SectionCard } from '../../components/hiraDashboard';
import { colors, spacing, typography } from '../../theme/hiraDashboard';

const ignoreFailure = (promise: Promise<unknown>) => { promise.catch(() => undefined); };

export default function CounselorAppointmentAssignmentsScreen() {
  const { user, accessToken } = useAuth();
  const [counselors, setCounselors] = useState<CounselorOption[]>([]);
  const [students, setStudents] = useState<CounselorStudentOption[]>([]);
  const [items, setItems] = useState<CounselorAssignment[]>([]);
  const [counselorId, setCounselorId] = useState('');
  const [enrollmentId, setEnrollmentId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const allowed = user?.role === 'principal' && hasPermission(user.role, PERMISSIONS.PRINCIPAL_COUNSELOR_APPOINTMENT_ASSIGNMENTS_MANAGE);
  const load = useCallback(async () => {
    const current = ++generation.current;
    if (!allowed || !accessToken) { setLoading(false); setItems([]); setStudents([]); setCounselors([]); return; }
    setItems([]); setStudents([]); setCounselors([]);
    setLoading(true); setError('');
    try {
      const [options, assignments] = await Promise.all([counselorAppointmentAssignments.options(accessToken), counselorAppointmentAssignments.list(accessToken)]);
      if (current !== generation.current) return;
      setCounselors(options.counselors); setStudents(options.students); setItems(assignments.items);
      setCounselorId(value => options.counselors.some(option => option.counselorId === value) ? value : '');
      setEnrollmentId(value => options.students.some(option => option.enrollmentId === value) ? value : '');
    } catch (failure) { if (current === generation.current) { setItems([]); setError(failure instanceof Error ? failure.message : 'Unable to load current Counselor scope.'); } }
    finally { if (current === generation.current) setLoading(false); }
  }, [accessToken, allowed]);
  useFocusEffect(useCallback(() => { ignoreFailure(load()); return () => { generation.current++; }; }, [load]));
  const save = async () => {
    if (busy || !allowed || !accessToken) return;
    const selected = students.find(item => item.enrollmentId === enrollmentId);
    if (!counselors.some(item => item.counselorId === counselorId) || !selected) return;
    const current = generation.current; setBusy(true); setError('');
    try { await counselorAppointmentAssignments.assign(accessToken, counselorId, selected.studentId, selected.enrollmentId); if (current === generation.current) { setBusy(false); await load(); } }
    catch (failure) { if (current === generation.current) setError(failure instanceof Error ? failure.message : 'Unable to assign current appointment scope.'); }
    finally { if (current === generation.current) setBusy(false); }
  };
  const revoke = async (item: CounselorAssignment) => {
    if (busy || !allowed || !accessToken) return;
    const current = generation.current; setBusy(true); setError('');
    try { await counselorAppointmentAssignments.revoke(accessToken, item.assignmentId, item.revision); if (current === generation.current) { setBusy(false); await load(); } }
    catch (failure) { if (current === generation.current) setError(failure instanceof Error ? failure.message : 'Unable to revoke current scope.'); }
    finally { if (current === generation.current) setBusy(false); }
  };
  return <DashboardShell><ScrollView contentContainerStyle={styles.content}>
    <ScreenHeading title="Counselor appointment scope" subtitle="Assign a Counselor to one Student’s current enrollment for appointment participation only. This does not grant general Student-record access." />
    {loading ? <ActivityIndicator accessibilityLabel="Loading Counselor scope" color={colors.primary} /> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {!counselors.length ? <SectionCard title="No active Counselors"><Text style={styles.text}>A Super Admin must provision a Counselor account before assignment.</Text></SectionCard> : null}
    <SectionCard title="Choose a Counselor">
      {counselors.map(item => <TouchableOpacity key={item.counselorId} accessibilityRole="radio" accessibilityState={{checked: counselorId === item.counselorId}} style={[styles.option, counselorId === item.counselorId && styles.selected]} onPress={() => setCounselorId(item.counselorId)}><Text style={styles.text}>{item.fullName}</Text></TouchableOpacity>)}
    </SectionCard>
    <SectionCard title="Choose a current Student enrollment">
      {students.map(item => <TouchableOpacity key={item.enrollmentId} accessibilityRole="radio" accessibilityState={{checked: enrollmentId === item.enrollmentId}} style={[styles.option, enrollmentId === item.enrollmentId && styles.selected]} onPress={() => setEnrollmentId(item.enrollmentId)}><Text style={styles.text}>{item.studentName} · {item.className} / {item.sectionName}</Text></TouchableOpacity>)}
      {!students.length ? <Text style={styles.text}>No current enrollments are available in this Branch.</Text> : null}
    </SectionCard>
    <Button title={busy ? 'Saving…' : 'Assign appointment scope'} disabled={busy || loading || !counselorId || !enrollmentId} onPress={() => { ignoreFailure(save()); }} />
    <SectionCard title="Current and historical assignments">
      {items.map(item => {
        const counselor = counselors.find(value => value.counselorId === item.counselorId)?.fullName ?? 'Counselor unavailable';
        const student = students.find(value => value.enrollmentId === item.enrollmentId)?.studentName ?? 'Enrollment unavailable';
        return <View key={item.assignmentId} style={styles.assignment}><Text style={styles.text}>{counselor} · {student} · {item.status}</Text><Text style={styles.muted}>Revision {item.revision} · {item.history.length} history events</Text>{item.status === 'active' ? <Button title="Revoke appointment scope" variant="secondary" disabled={busy} onPress={() => { ignoreFailure(revoke(item)); }} /> : null}</View>;
      })}
      {!items.length ? <Text style={styles.text}>No Counselor appointment assignments are recorded.</Text> : null}
    </SectionCard>
  </ScrollView></DashboardShell>;
}
const styles = StyleSheet.create({ content: { padding: spacing.lg, gap: spacing.md }, option: { padding: spacing.md, marginVertical: spacing.xs, borderWidth: 1, borderColor: colors.border, borderRadius: 10 }, selected: { borderColor: colors.primary, backgroundColor: colors.soft }, assignment: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderColor: colors.border }, text: { ...typography.body, color: colors.ink }, muted: { ...typography.caption, color: colors.muted }, error: { ...typography.body, color: colors.danger.text } });
