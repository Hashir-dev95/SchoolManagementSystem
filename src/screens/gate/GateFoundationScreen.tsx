import React, { useCallback, useRef, useState } from 'react';
import {Text} from 'react-native';
import {LocalizedText} from '../../components/localization/LocalizedText';
import {LocalizedTextInput} from '../../components/localization/LocalizedTextInput';
import {useLocalization} from '../../context/LocalizationContext';
import {translateLabel} from '../../localization/catalog';
import { useFocusEffect } from '@react-navigation/native';
import { getUUID } from 'react-native-blob-util';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../services/api/apiClient';
import {
  gateEventService as service,
  type GateAssignment,
  type GateStudent,
  type GateCommand,
  type GateObservation,
} from '../../services/gate/gateEventService';
import {
  Button,
  DashboardShell,
  SectionCard,
} from '../../components/hiraDashboard';

export default function GateFoundationScreen() {
  const { user, accessToken, logout } = useAuth();
  return (
    <Workspace
      key={[user?.id, user?.role, user?.branchId, accessToken].join(':')}
      token={user?.role === 'gate_staff' ? accessToken : null}
      logout={logout}
    />
  );
}
function Workspace({
  token,
  logout,
}: {
  token: string | null;
  logout: () => Promise<void>;
}) {
  const {language} = useLocalization();
  const epoch = useRef(0),
    running = useRef(false),
    operation = useRef<{ key: string; id: string } | null>(null);
  const [assignments, setAssignments] = useState<GateAssignment[]>([]),
    [assignment, setAssignment] = useState<GateAssignment | null>(null),
    [students, setStudents] = useState<GateStudent[]>([]),
    [student, setStudent] = useState<GateStudent | null>(null),
    [record, setRecord] = useState<GateObservation | null>(null),
    [reason, setReason] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  const fail = useCallback(
    (e: unknown) => {
      setMessage(
        e instanceof ApiError && [401, 403, 404].includes(e.status)
          ? 'Current Gate access unavailable. Refresh your assignment.'
          : 'Observation unconfirmed. Retry the same action or refresh.',
      );
      if (e instanceof ApiError && [401, 403, 404].includes(e.status)) {
        epoch.current++;
        setAssignments([]);
        setAssignment(null);
        setStudents([]);
        setStudent(null);
        setRecord(null);
        setBusy(false);
      }
      if (e instanceof ApiError && e.status === 401)
        logout().catch(() => undefined);
    },
    [logout],
  );
  const load = useCallback(async () => {
    const ticket = ++epoch.current;
    setAssignments([]);
    setAssignment(null);
    setStudents([]);
    setStudent(null);
    setRecord(null);
    setMessage('Loading assigned Gates…');
    if (!token) {
      setMessage('Gate session unavailable.');
      return;
    }
    try {
      const result = await service.assignments(token);
      if (ticket === epoch.current) {
        setAssignments(result.assignments);
        setMessage(
          result.assignments.length
            ? 'Choose your assigned Gate.'
            : 'No active entry-recording assignment.',
        );
      }
    } catch (e) {
      if (ticket === epoch.current) fail(e);
    }
  }, [token, fail]);
  useFocusEffect(
    useCallback(() => {
      load();
      return () => {
        epoch.current++;
        setAssignments([]);
        setStudents([]);
        setStudent(null);
        setRecord(null);
        setReason('');
      };
    }, [load]),
  );
  const choose = async (a: GateAssignment) => {
    const ticket = ++epoch.current;
    setAssignment(a);
    setStudents([]);
    setStudent(null);
    setRecord(null);
    try {
      const result = await service.students(token!, a);
      if (ticket === epoch.current) setStudents(result.students);
    } catch (e) {
      if (ticket === epoch.current) fail(e);
    }
  };
  const selectStudent = async (s: GateStudent) => {
    const ticket = ++epoch.current;
    setStudent(s);
    setRecord(null);
    operation.current = null;
    setOwnHistory([]);
    try {
      const result = await service.history(token!, assignment!, s);
      if (ticket === epoch.current) setOwnHistory(result.items);
    } catch (e) {
      if (ticket === epoch.current) fail(e);
    }
  };
  const [ownHistory, setOwnHistory] = useState<GateObservation[]>([]);
  const write = async (type: 'entry_observed' | 'entry_retracted') => {
    if (running.current || !token || !assignment || !student) return;
    if (type === 'entry_retracted' && (!record || reason.trim().length < 10)) {
      setMessage('Enter a correction reason of 10–500 characters.');
      return;
    }
    const payload = {
      ...student,
      name: undefined,
      type,
      ...(type === 'entry_retracted'
        ? { correctsEventId: record!.id, reason: reason.trim() }
        : {}),
    };
    const key = JSON.stringify(payload);
    if (operation.current?.key !== key)
      operation.current = { key, id: getUUID() };
    const body: GateCommand = {
      studentId: student.studentId,
      enrollmentId: student.enrollmentId,
      type,
      clientOperationId: operation.current.id,
      ...(type === 'entry_retracted'
        ? { correctsEventId: record!.id, reason: reason.trim() }
        : {}),
    };
    const ticket = epoch.current;
    running.current = true;
    setBusy(true);
    try {
      const next = await service.record(token, assignment, body);
      if (ticket === epoch.current) {
        setRecord(next);
        setOwnHistory(rows => [
          next,
          ...rows.filter(row => row.id !== next.id),
        ]);
        operation.current = null;
        setMessage(
          type === 'entry_observed'
            ? 'Entry observation recorded. Current location remains unknown.'
            : 'Correction recorded; the original observation is retained.',
        );
      }
    } catch (e) {
      if (ticket === epoch.current) {
        if (e instanceof ApiError && e.status === 409) {
          operation.current = null;
          setStudent(null);
          setRecord(null);
          setMessage(
            'Observation changed. Refresh assignments before another action.',
          );
        } else fail(e);
      }
    } finally {
      running.current = false;
      if (ticket === epoch.current) setBusy(false);
    }
  };
  return (
    <DashboardShell>
      <SectionCard title="Gate Staff" localizeTitle>
        <LocalizedText>
          Record only an entry you personally observed. This does not authorize
          Student release. Physical release, Gate checkout and QR/OTP remain
          unavailable.
        </LocalizedText>
        <LocalizedText accessibilityRole="alert">{message}</LocalizedText>
        <Button
          title="Refresh assignments"
          disabled={busy}
          onPress={() => load()}
         localizeTitle/>
        {assignments.map(a => (
          <Button
            key={a.assignmentId}
            title={translateLabel(language, 'Use') + ' ' + a.name}
            disabled={busy}
            onPress={() => choose(a)}
          />
        ))}
        {students.map(s => (
          <Button
            key={s.enrollmentId}
            title={translateLabel(language, 'Select') + ' ' + s.name}
            disabled={busy}
            onPress={() => selectStudent(s)}
          />
        ))}
        {student ? (
          <>
            <Text><LocalizedText>Selected:</LocalizedText> {student.name}</Text>
            {ownHistory.map(event => (
              <Text key={event.id}>
                <LocalizedText>{translateLabel(language, event.type === 'entry_observed' ? 'Entry observed' : 'Entry retracted')}</LocalizedText>{' '}
                · {new Date(event.recordedAt).toLocaleString()}
              </Text>
            ))}
            {ownHistory
              .filter(
                event =>
                  event.type === 'entry_observed' &&
                  !ownHistory.some(c => c.correctsEventId === event.id),
              )
              .map(event => (
                <Button
                  key={event.id}
                  title={
                    translateLabel(language, 'Correct entry') + ' ' +
                    new Date(event.recordedAt).toLocaleString()
                  }
                  disabled={busy}
                  onPress={() => setRecord(event)}
                />
              ))}
            {record ? (
              <Button
                title="New confirmed observation"
                disabled={busy}
                onPress={() => {
                  setRecord(null);
                  operation.current = null;
                }}
               localizeTitle/>
            ) : null}
            <Button
              title="Confirm observed entry"
              disabled={busy || !!record}
              onPress={() => write('entry_observed')}
             localizeTitle/>
            {record?.type === 'entry_observed' ? (
              <>
                <LocalizedTextInput
                  accessibilityLabel="Observation correction reason"
                  placeholder="Observation correction reason"
                  value={reason}
                  onChangeText={setReason}
                  maxLength={500}
                 localizeLabels/>
                <Button
                  title="Retract mistaken observation"
                  disabled={busy}
                  onPress={() => write('entry_retracted')}
                 localizeTitle/>
              </>
            ) : null}
          </>
        ) : null}
        <LocalizedText>Only the first 100 eligible Students are shown.</LocalizedText>
        <Button
          title="Sign out"
          onPress={() => logout().catch(() => undefined)}
         localizeTitle/>
      </SectionCard>
    </DashboardShell>
  );
}
