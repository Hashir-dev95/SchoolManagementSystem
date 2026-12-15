import React, {useCallback, useRef, useState} from 'react';
import {ActivityIndicator, StyleSheet, Text, TextInput, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import {useAuth} from '../../context/AuthContext';
import {Button, Card, ScreenHeading, SectionCard} from '../../components/hiraDashboard';
import {DashboardShell} from '../../components/hiraDashboard/DashboardShell';
import {AdminDialog} from '../../components/hiraDashboard/AdminForm';
import {LocalizedText} from '../../components/localization/LocalizedText';
import {assignedSupportTaskService, type AssignedSupportTask, type AssignedSupportTaskAction, type AssignedSupportTaskStatus} from '../../services/teacher/assignedSupportTaskService';
import {colors, typography} from '../../theme/hiraDashboard';
import {styles} from './teacherUi';

const statuses: Array<AssignedSupportTaskStatus | undefined> = [undefined, 'pending', 'in_progress', 'completed', 'cancelled'];
const statusLabel = (value: AssignedSupportTaskStatus | undefined) => value ? value.replace('_', ' ') : 'All';
const safeError = (error: unknown) => error instanceof Error ? error.message : 'Unable to load assigned school tasks.';

export default function TeacherSupportTasksScreen() {
  const {accessToken, user} = useAuth();
  const authorizedRole = user?.role === 'teacher';
  const scopeKey = `${user?.id ?? ''}:${user?.role ?? ''}:${accessToken ?? ''}`;
  const listEpoch = useRef(0);
  const detailEpoch = useRef(0);
  const actionInFlight = useRef(false);
  const [tasks, setTasks] = useState<AssignedSupportTask[]>([]);
  const [detail, setDetail] = useState<AssignedSupportTask | null>(null);
  const [loadedScope, setLoadedScope] = useState('');
  const [detailScope, setDetailScope] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<AssignedSupportTaskStatus | undefined>();
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmComplete, setConfirmComplete] = useState(false);
  const activeTaskId = useRef<string | null>(null);

  const loadList = useCallback(async () => {
    const request = ++listEpoch.current;
    if (!accessToken || !authorizedRole) {
      setTasks([]);
      setLoadedScope('');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await assignedSupportTaskService.list(accessToken, {
        ...(selectedStatus ? {status: selectedStatus} : {}),
        ...(appliedSearch ? {search: appliedSearch} : {}),
      });
      if (request === listEpoch.current) {
        setTasks(data);
        setLoadedScope(scopeKey);
      }
    } catch (loadError) {
      if (request === listEpoch.current) {
        setTasks([]);
        setLoadedScope(scopeKey);
        setError(safeError(loadError));
      }
    } finally {
      if (request === listEpoch.current) setLoading(false);
    }
  }, [accessToken, authorizedRole, selectedStatus, appliedSearch, scopeKey]);

  const loadDetail = useCallback(async (taskId: string) => {
    const request = ++detailEpoch.current;
    activeTaskId.current = taskId;
    if (!accessToken || !authorizedRole) return;
    setDetailLoading(true);
    setError('');
    try {
      const data = await assignedSupportTaskService.detail(accessToken, taskId);
      if (request === detailEpoch.current) {
        setDetail(data);
        setDetailScope(scopeKey);
      }
    } catch (loadError) {
      if (request === detailEpoch.current) {
        setDetail(null);
        setDetailScope(scopeKey);
        setError(safeError(loadError));
      }
    } finally {
      if (request === detailEpoch.current) setDetailLoading(false);
    }
  }, [accessToken, authorizedRole, scopeKey]);

  useFocusEffect(useCallback(() => {
    loadList().catch(() => undefined);
    return () => {listEpoch.current += 1; detailEpoch.current += 1;};
  }, [loadList]));

  const performAction = useCallback(async (action: AssignedSupportTaskAction) => {
    if (actionInFlight.current || !detail || !accessToken || !authorizedRole) return;
    actionInFlight.current = true;
    setBusy(true);
    setError('');
    const taskId = detail.id;
    try {
      const updated = await assignedSupportTaskService.act(accessToken, taskId, action);
      if (activeTaskId.current === taskId) {
        setDetail(updated);
        setDetailScope(scopeKey);
        await loadList();
      }
    } catch (actionError) {
      setError(safeError(actionError));
      // A conflict refreshes authoritative state; the action is never replayed.
      if (activeTaskId.current === taskId) {
        await Promise.all([loadDetail(taskId), loadList()]);
      }
    } finally {
      actionInFlight.current = false;
      setBusy(false);
      setConfirmComplete(false);
    }
  }, [detail, accessToken, authorizedRole, scopeKey, loadDetail, loadList]);

  if (!authorizedRole) return <DashboardShell><Text accessibilityRole="alert" style={supportStyles.error}>Assigned school tasks are unavailable for this account.</Text></DashboardShell>;
  const selected = detail && detailScope === scopeKey ? detail : null;
  const visibleTasks = loadedScope === scopeKey ? tasks : [];
  const openDetail = (taskId: string) => {setDetail(null);setDetailScope('');loadDetail(taskId).catch(() => undefined);};
  const goBackToList = () => {activeTaskId.current = null;detailEpoch.current += 1;setDetail(null);setDetailScope('');setError('');};

  return (
    <DashboardShell refreshing={loading} onRefresh={loadList}>
      {selected ? (
        <>
          <Button title="Back to assigned tasks" variant="secondary" onPress={goBackToList} />
          <ScreenHeading title="Assigned school task" subtitle={selected.status.replace('_', ' ')} />
          <SectionCard title={selected.title}>
            {selected.description ? <Text style={styles.body}>{selected.description}</Text> : null}
            <Text style={styles.muted}>Priority: {selected.priority}</Text>
            <Text style={styles.muted}>Assigned by: {selected.assignedBy ?? 'Unavailable'}</Text>
            {selected.dueDate ? <Text style={styles.muted}>Due: {new Date(selected.dueDate).toLocaleDateString()}</Text> : null}
            {selected.completedAt ? <Text style={styles.muted}>Completed: {new Date(selected.completedAt).toLocaleString()}</Text> : null}
            {selected.capabilities.allowedActions.includes('start') ? <Button title="Start task" disabled={busy} onPress={() => performAction('start')} /> : null}
            {selected.capabilities.allowedActions.includes('complete') ? <Button title="Mark complete" disabled={busy} onPress={() => setConfirmComplete(true)} /> : null}
            {busy ? <ActivityIndicator accessibilityLabel="Saving task status" color={colors.primary} /> : null}
          </SectionCard>
          <SectionCard title="Task history">
            {selected.history.length ? selected.history.map((event, index) => <Text key={`${event.createdAt}:${index}`} style={styles.muted}>{event.action.replace('_', ' ')} · {event.actor ?? 'Staff account'} · {new Date(event.createdAt).toLocaleString()}</Text>) : <LocalizedText style={styles.muted}>No task history yet.</LocalizedText>}
          </SectionCard>
          <AdminDialog visible={confirmComplete} title="Mark this task complete?" confirmTitle="Complete task" onClose={() => setConfirmComplete(false)} onConfirm={() => performAction('complete')}>
            <Text style={styles.body}>This records completion in the task history. It does not change unrelated school operations.</Text>
          </AdminDialog>
        </>
      ) : (
        <>
          <ScreenHeading title="Assigned school tasks" subtitle="Support tasks assigned to your current account" />
          <SectionCard title="Find tasks">
            <TextInput accessibilityLabel="Search assigned task titles" value={search} onChangeText={setSearch} maxLength={150} placeholder="Search task title" style={styles.search} />
            <Button title="Search" variant="secondary" onPress={() => setAppliedSearch(search.trim())} />
            <View style={supportStyles.filters}>{statuses.map(status => <Button key={status ?? 'all'} title={statusLabel(status)} variant={selectedStatus === status ? 'primary' : 'secondary'} onPress={() => setSelectedStatus(status)} />)}</View>
          </SectionCard>
          <SectionCard title="Your assigned tasks">
            {loading ? <ActivityIndicator accessibilityLabel="Loading assigned tasks" color={colors.primary} /> : null}
            {error ? <View><Text accessibilityRole="alert" style={supportStyles.error}>{error}</Text><Button title="Retry" onPress={loadList} /></View> : null}
            {!loading && !error && visibleTasks.length === 0 ? <LocalizedText style={styles.muted}>No assigned school tasks match these filters.</LocalizedText> : null}
            {visibleTasks.map(task => <Card key={task.id}><Text style={styles.muted}>Status: {statusLabel(task.status)} · Priority: {task.priority}</Text><Text style={styles.body}>{task.title}</Text>{task.dueDate ? <Text style={styles.muted}>Due {new Date(task.dueDate).toLocaleDateString()}</Text> : null}<Button title={`Open task: ${task.title}`} variant="secondary" onPress={() => openDetail(task.id)} /></Card>)}
          </SectionCard>
        </>
      )}
      {detailLoading && !selected ? <ActivityIndicator accessibilityLabel="Loading task detail" color={colors.primary} /> : null}
      {error && selected ? <Text accessibilityRole="alert" style={supportStyles.error}>{error}</Text> : null}
    </DashboardShell>
  );
}

const supportStyles = StyleSheet.create({
  filters: {gap: 8},
  error: {...typography.small, color: colors.danger.text},
});
