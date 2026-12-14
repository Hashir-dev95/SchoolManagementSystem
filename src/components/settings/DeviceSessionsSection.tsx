import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Text, View} from 'react-native';
import {Button} from '../hiraDashboard/Button';
import {AdminDialog} from '../hiraDashboard/AdminForm';
import {useAuth} from '../../context/AuthContext';
import {LocalizedText} from '../localization/LocalizedText';
import {deviceSessionService, type DeviceSession} from '../../services/deviceSessionService';
import {colors, spacing, typography} from '../../theme/hiraDashboard';

export default function DeviceSessionsSection() {
  const {accessToken} = useAuth();
  const [items, setItems] = useState<DeviceSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState<DeviceSession | null>(null);
  const identityGeneration = useRef(0);
  const loadGeneration = useRef(0);

  const load = useCallback(async () => {
    const identityRequest = identityGeneration.current;
    const request = ++loadGeneration.current;
    setLoading(true);
    setError('');
    if (!accessToken) {
      setItems([]);
      setError('Sign in again to review device sessions.');
      setLoading(false);
      return;
    }
    try {
      const result = await deviceSessionService.list(accessToken);
      if (identityRequest === identityGeneration.current && request === loadGeneration.current) {
        setItems(result.items);
      }
    } catch {
      if (identityRequest === identityGeneration.current && request === loadGeneration.current) {
        setItems([]);
        setError('Device sessions are unavailable. Please retry.');
      }
    } finally {
      if (identityRequest === identityGeneration.current && request === loadGeneration.current) {
        setLoading(false);
      }
    }
  }, [accessToken]);

  useEffect(() => {
    identityGeneration.current += 1;
    loadGeneration.current += 1;
    setItems([]);
    setError('');
    setMessage('');
    setSelected(null);
    load().catch(() => undefined);
    return () => {
      identityGeneration.current += 1;
      loadGeneration.current += 1;
    };
  }, [load]);

  const revoke = async () => {
    if (!accessToken || !selected || busy) return;
    const identityRequest = identityGeneration.current;
    const token = accessToken;
    const target = selected;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await deviceSessionService.revoke(token, target.sessionId);
      if (identityRequest !== identityGeneration.current) return;
      setSelected(null);
      setMessage('Session revoked. That device will lose access on its next protected request.');
      await load();
    } catch {
      if (identityRequest !== identityGeneration.current) return;
      setSelected(null);
      setError('The session could not be revoked. Refresh and retry.');
      await load();
    } finally {
      if (identityRequest === identityGeneration.current) setBusy(false);
    }
  };

  return (
    <View style={styles.section}>
      <LocalizedText accessibilityRole="header" style={styles.heading}>Device sessions</LocalizedText>
      <LocalizedText style={styles.copy}>Review app sign-ins for your account. The current session is ended by signing out.</LocalizedText>
      {loading ? <LocalizedText style={styles.copy}>Loading device sessions…</LocalizedText> : null}
      {error ? <LocalizedText accessibilityRole="alert" style={styles.error}>{error}</LocalizedText> : null}
      {message ? <LocalizedText accessibilityRole="alert" style={styles.success}>{message}</LocalizedText> : null}
      {!loading && !error && items.length === 0 ? <LocalizedText style={styles.copy}>No app sessions are available.</LocalizedText> : null}
      {items.map(item => (
        <View key={item.sessionId} style={styles.row}>
          <LocalizedText style={styles.label}>
            {item.current ? 'This sign-in · Current session' : 'Other sign-in'}
          </LocalizedText>
          <View style={styles.timestamp}>
            <LocalizedText style={styles.copy}>Signed in</LocalizedText>
            <Text style={styles.copy}>{new Date(item.createdAt).toLocaleString()}</Text>
          </View>
          <LocalizedText style={styles.copy}>{item.revoked ? 'Revoked' : 'Active'}</LocalizedText>
          {!item.current && !item.revoked ? (
            <Button
              title="End session"
              localizeTitle
              variant="danger"
              disabled={busy}
              onPress={() => setSelected(item)}
            />
          ) : null}
        </View>
      ))}
      <AdminDialog
        visible={selected !== null}
        title="Revoke this session?"
        confirmTitle="Revoke session"
        danger
        busy={busy}
        onClose={() => setSelected(null)}
        onConfirm={() => { revoke().catch(() => undefined); }}
      >
        <LocalizedText style={styles.copy}>This app session will lose access on its next protected request. Your current session stays active.</LocalizedText>
      </AdminDialog>
    </View>
  );
}

const styles = {
  section: {backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 16, padding: 18, gap: spacing.md, marginBottom: spacing.md},
  heading: {...typography.h3, color: colors.ink},
  label: {...typography.bodyStrong, color: colors.ink},
  copy: {...typography.body, color: colors.muted},
  error: {...typography.body, color: colors.danger.text},
  success: {...typography.body, color: colors.paid.text},
  row: {gap: spacing.sm, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border},
  timestamp: {flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: spacing.xs},
};
