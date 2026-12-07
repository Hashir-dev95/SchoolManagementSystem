import React, { useCallback, useRef, useState } from 'react';
import { Text } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../services/api/apiClient';
import {
  gateEventService,
  type GateHistory,
} from '../../services/gate/gateEventService';
import { Button, SectionCard } from '../hiraDashboard';
export default function GateEventHistory({
  studentId,
  enrollmentId,
  targetEventId,
}: {
  studentId?: string;
  enrollmentId?: string;
  targetEventId?: string;
}) {
  const { user, accessToken, logout } = useAuth();
  return (
    <History
      key={[
        user?.id,
        user?.role,
        user?.branchId,
        accessToken,
        studentId,
        enrollmentId,
      ].join(':')}
      targetEventId={targetEventId}
      token={accessToken}
      role={user?.role}
      studentId={studentId}
      logout={logout}
    />
  );
}
function History({
  targetEventId,
  token,
  role,
  studentId,
  logout,
}: {
  targetEventId?: string;
  token: string | null;
  role?: string;
  studentId?: string;
  logout: () => Promise<void>;
}) {
  const epoch = useRef(0),
    [data, setData] = useState<GateHistory | null>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    const ticket = ++epoch.current;
    setData(null);
    setLoading(true);
    setError('');
    try {
      if (!token || (role !== 'principal' && (role !== 'parent' || !studentId)))
        return;
      const next =
        role === 'principal'
          ? await gateEventService.principal(token)
          : await gateEventService.parent(token, studentId!);
      if (ticket === epoch.current) {
        if (
          targetEventId &&
          !next.items.some(item => item.id === targetEventId)
        ) {
          setData(null);
          setError('This historical observation is unavailable.');
        } else setData(next);
      }
    } catch (e) {
      if (ticket !== epoch.current) return;
      setData(null);
      setError('Gate observations unavailable. Try again.');
      if (e instanceof ApiError && e.status === 401)
        logout().catch(() => undefined);
    } finally {
      if (ticket === epoch.current) setLoading(false);
    }
  }, [token, role, studentId, logout, targetEventId]);
  useFocusEffect(
    useCallback(() => {
      load();
      return () => {
        epoch.current++;
        setData(null);
      };
    }, [load]),
  );
  return (
    <SectionCard title="Confirmed Gate observations">
      <Text>
        Historical observations only. Current physical location is unknown.
        Student release and Gate checkout remain unavailable.
      </Text>
      {loading ? (
        <Text>Loading Gate observations…</Text>
      ) : error ? (
        <Text accessibilityRole="alert">{error}</Text>
      ) : (
        <>
          {data?.lastConfirmedEvent ? (
            <Text>
              Last confirmed entry:{' '}
              {new Date(data.lastConfirmedEvent.recordedAt).toLocaleString()}
            </Text>
          ) : role === 'parent' ? (
            <Text>Unknown — no confirmed entry observation.</Text>
          ) : null}
          {data?.items.map(event => (
            <Text key={event.id}>
              {event.studentName ? event.studentName + ' · ' : ''}
              {event.type === 'entry_observed'
                ? 'Entry observed'
                : 'Entry observation retracted'}{' '}
              · {new Date(event.recordedAt).toLocaleString()}
            </Text>
          ))}
          <Text>Showing up to 100 recent observations.</Text>
        </>
      )}
      <Button title="Refresh Gate observations" onPress={() => load()} />
    </SectionCard>
  );
}
