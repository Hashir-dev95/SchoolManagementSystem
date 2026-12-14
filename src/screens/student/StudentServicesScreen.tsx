import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from "react-native";


import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../services/api/apiClient';
import {
  studentServices,
  type ActivityRegistration,
  type LibraryBook,
  type LibraryRecord,
  type SchoolActivity,
} from '../../services/student/studentServices';
import type { StudentStackParamList } from '../../navigation/StudentNavigator';
import {
  Button,
  DashboardShell,
  DashboardStateCard,
  HeroBanner,
  SectionCard,
} from '../../components/hiraDashboard';
import { colors, spacing, typography } from '../../theme/hiraDashboard';
import {LocalizedTextInput} from '../../components/localization/LocalizedTextInput';


type Pane = 'Library' | 'Clubs' | 'Services';
export default function StudentServicesScreen() {
  const { user, accessToken } = useAuth();
  if (!user || !accessToken) return null;
  return <Workspace key={`${user.id}:${user.role}`} token={accessToken} />;
}
function Workspace({ token }: { token: string }) {
  const navigation =
    useNavigation<NativeStackNavigationProp<StudentStackParamList>>();
  const [pane, setPane] = useState<Pane>('Library');
  const [q, setQ] = useState('');
  const [books, setBooks] = useState<LibraryBook[]>([]);
  const [records, setRecords] = useState<{
    reservations: LibraryRecord[];
    loans: LibraryRecord[];
  }>({ reservations: [], loans: [] });
  const [activities, setActivities] = useState<SchoolActivity[]>([]);
  const [registrations, setRegistrations] = useState<ActivityRegistration[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const requestVersion = useRef(0);
  const load = useCallback(
    async (isCurrent: () => boolean) => {
      if (isCurrent()) {
        setLoading(true);
        setError('');
      }
      try {
        if (pane === 'Library') {
          const [catalog, own] = await Promise.all([
            studentServices.library(token, q),
            studentServices.libraryRecords(token),
          ]);
          if (isCurrent()) {
            setBooks(catalog.items);
            setRecords(own);
          }
        } else if (pane === 'Clubs') {
          const [rows, own] = await Promise.all([
            studentServices.activities(token, q),
            studentServices.registrations(token),
          ]);
          if (isCurrent()) {
            setActivities(rows.items);
            setRegistrations(own.items);
          }
        }
      } catch (e) {
        if (isCurrent())
          setError(
            e instanceof ApiError && e.status === 401
              ? 'Your session expired. Sign in again.'
              : e instanceof ApiError && e.status === 403
              ? 'Your current Student enrollment is unavailable.'
              : 'Could not load these school services. Retry when connected.',
          );
      } finally {
        if (isCurrent()) setLoading(false);
      }
    },
    [pane, q, token],
  );
  useEffect(() => {
    const version = ++requestVersion.current;
    load(() => requestVersion.current === version).catch(() => undefined);
    return () => {
      if (requestVersion.current === version) requestVersion.current += 1;
    };
  }, [load, attempt]);
  const act = (key: string, fn: () => Promise<unknown>): void => {
    if (busy) return;
    const version = requestVersion.current;
    setBusy(key);
    setError('');
    const operation = fn()
      .then(() => {
        if (requestVersion.current === version) setAttempt(x => x + 1);
      })
      .catch(e => {
        if (requestVersion.current === version)
          setError(
            e instanceof ApiError && e.status === 409
              ? 'This record changed or is no longer available. Refresh and review before trying again.'
              : 'The request could not be completed. Please retry.',
          );
      })
      .then(() => {
        if (requestVersion.current === version) setBusy(null);
      });
    operation.catch(() => undefined);
  };
  return (
    <DashboardShell>
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.md }}
      >
        <HeroBanner
          roleLabel="STUDENT SERVICES"
          dateLabel="Connected"
          title="Library, clubs and services"
          subtitle="Information and requests are scoped to your current school enrollment."
        />
        <View style={styles.actions}>
          {(['Library', 'Clubs', 'Services'] as const).map(item => (
            <Button
              key={item}
              title={item}
              variant={pane === item ? 'primary' : 'secondary'}
              onPress={() => {
                setPane(item);
                setQ('');
              }}
            />
          ))}
        </View>
        {pane !== 'Services' ? (
          <LocalizedTextInput
            accessibilityLabel="Search"
            placeholder={`Search ${pane.toLowerCase()}`}
            value={q}
            onChangeText={setQ}
            style={styles.search}
           localizeLabels/>
        ) : null}
        <DashboardStateCard
          loading={loading}
          error={error || null}
          onRetry={async () => setAttempt(x => x + 1)}
        />
        {!loading && !error && pane === 'Library' ? (
          <>
            <SectionCard title="Catalog">
              <Text style={styles.note}>
                Physical library collection · Licensed digital content is not
                provided here.
              </Text>
              {books.length === 0 ? (
                <Text style={styles.text}>
                  No books are available in the catalog.
                </Text>
              ) : (
                books.map(book => (
                  <View key={book.id} style={styles.item}>
                    <Text style={styles.title}>{book.title}</Text>
                    <Text style={styles.text}>
                      {book.author} · {book.availableCopies} available
                    </Text>
                    {book.description ? (
                      <Text style={styles.text}>{book.description}</Text>
                    ) : null}
                    <Button
                      title={
                        book.availableCopies > 0
                          ? 'Request reservation'
                          : 'Currently unavailable'
                      }
                      disabled={book.availableCopies < 1 || busy !== null}
                      onPress={() =>
                        act(`reserve:${book.id}`, () =>
                          studentServices.reserve(token, book.id),
                        )
                      }
                    />
                  </View>
                ))
              )}
            </SectionCard>
            <SectionCard title="Your reservations">
              {records.reservations.length ? (
                records.reservations.map(row => (
                  <View key={row.id} style={styles.item}>
                    <Text style={styles.title}>{row.book.title}</Text>
                    <Text style={styles.text}>
                      {row.status.replaceAll('_', ' ')} · Revision{' '}
                      {row.revision}
                    </Text>
                    {['pending', 'approved'].includes(row.status) ? (
                      <Button
                        title="Cancel request"
                        variant="secondary"
                        disabled={busy !== null}
                        onPress={() =>
                          act(`cancel:${row.id}`, () =>
                            studentServices.cancelReservation(token, row),
                          )
                        }
                      />
                    ) : null}
                  </View>
                ))
              ) : (
                <Text style={styles.text}>No reservation history yet.</Text>
              )}
            </SectionCard>
            <SectionCard title="Your loans">
              {records.loans.length ? (
                records.loans.map(row => (
                  <View key={row.id} style={styles.item}>
                    <Text style={styles.title}>{row.book.title}</Text>
                    <Text style={styles.text}>
                      {row.status === 'issued'
                        ? `Due ${
                            row.dueAt
                              ? new Date(row.dueAt).toLocaleDateString()
                              : 'date not set'
                          }`
                        : 'Returned'}
                    </Text>
                  </View>
                ))
              ) : (
                <Text style={styles.text}>No loans yet.</Text>
              )}
            </SectionCard>
          </>
        ) : null}
        {!loading && !error && pane === 'Clubs' ? (
          <>
            <SectionCard title="Clubs and events">
              {activities.length ? (
                activities.map(row => (
                  <View key={row.id} style={styles.item}>
                    <Text style={styles.title}>{row.title}</Text>
                    <Text style={styles.text}>{row.description}</Text>
                    <Text style={styles.text}>
                      {new Date(row.startsAt).toLocaleString()} ·{' '}
                      {row.availableSeats} spaces
                    </Text>
                    {row.registrationStatus ? (
                      <Text style={styles.note}>
                        Your registration:{' '}
                        {row.registrationStatus.replaceAll('_', ' ')}
                        {row.registrationStatus.includes('consent')
                          ? ' · Guardian consent is still required; participation is not finalized.'
                          : ''}
                      </Text>
                    ) : (
                      <Button
                        title="Register — guardian consent required"
                        disabled={row.availableSeats < 1 || busy !== null}
                        onPress={() =>
                          act(`register:${row.id}`, () =>
                            studentServices.register(token, row.id),
                          )
                        }
                      />
                    )}
                  </View>
                ))
              ) : (
                <Text style={styles.text}>
                  No activities are currently open for registration.
                </Text>
              )}
            </SectionCard>
            <SectionCard title="Your registrations">
              {registrations.length ? (
                registrations.map(row => (
                  <View key={row.id} style={styles.item}>
                    <Text style={styles.title}>{row.activity.title}</Text>
                    <Text style={styles.text}>
                      {row.status.replaceAll('_', ' ')}
                    </Text>
                    {['pending_consent', 'reviewed_pending_consent'].includes(
                      row.status,
                    ) ? (
                      <Button
                        title="Withdraw registration"
                        variant="secondary"
                        disabled={busy !== null}
                        onPress={() =>
                          act(`withdraw:${row.id}`, () =>
                            studentServices.withdraw(token, row),
                          )
                        }
                      />
                    ) : null}
                  </View>
                ))
              ) : (
                <Text style={styles.text}>No registrations yet.</Text>
              )}
            </SectionCard>
          </>
        ) : null}
        {pane === 'Services' ? (
          <>
            <SectionCard title="Request help">
              <Text style={styles.text}>
                Contact your school using Helpdesk.
              </Text>
              <Button
                title="Open Helpdesk"
                onPress={() => navigation.navigate('StudentHelpdesk')}
              />
            </SectionCard>
            <SectionCard title="Transport">
              <Text style={styles.text}>
                Transport assignments are not connected to this app yet.
              </Text>
            </SectionCard>
            <SectionCard title="Hostel">
              <Text style={styles.text}>
                Hostel assignments are not connected to this app yet.
              </Text>
            </SectionCard>
          </>
        ) : null}
      </ScrollView>
    </DashboardShell>
  );
}
const styles = StyleSheet.create({
  item: {
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: spacing.sm,
  },
  title: { ...typography.h3, color: colors.ink },
  text: { ...typography.body, color: colors.ink },
  note: { ...typography.caption, color: colors.muted },
  actions: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  search: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    color: colors.ink,
  },
});
