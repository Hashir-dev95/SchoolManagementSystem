import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';


import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../services/api/apiClient';
import {
  staffStudentServices,
  type StaffActivity,
  type StaffRegistration,
} from '../../services/admin/studentServices';
import type {
  LibraryBook,
  LibraryRecord,
} from '../../services/student/studentServices';
import {
  Button,
  DashboardShell,
  DashboardStateCard,
  HeroBanner,
  SectionCard,
} from '../../components/hiraDashboard';
import { colors, spacing, typography } from '../../theme/hiraDashboard';

type Pane = 'Library' | 'Activities';
export default function PrincipalStudentServicesScreen() {
  const { user, accessToken } = useAuth();
  if (!user || !accessToken || user.role !== 'principal') return null;
  return <Workspace key={`${user.id}:${user.role}`} token={accessToken} />;
}
function Workspace({ token }: { token: string }) {
  const [pane, setPane] = useState<Pane>('Library');
  const [books, setBooks] = useState<LibraryBook[]>([]);
  const [reservations, setReservations] = useState<
    Array<
      LibraryRecord & {
        student: { name: string; admissionNumber: string } | null;
      }
    >
  >([]);
  const [activities, setActivities] = useState<StaffActivity[]>([]);
  const [registrations, setRegistrations] = useState<StaffRegistration[]>([]);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [copies, setCopies] = useState('1');
  const [bookCopies, setBookCopies] = useState<Record<string, string>>({});
  const [dueAt, setDueAt] = useState('');
  const [description, setDescription] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [closesAt, setClosesAt] = useState('');
  const [capacity, setCapacity] = useState('20');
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
          const x = await staffStudentServices.library(token);
          if (isCurrent()) {
            setBooks(x.books);
            setReservations(x.reservations);
          }
        } else {
          const x = await staffStudentServices.activities(token);
          if (isCurrent()) {
            setActivities(x.activities);
            setRegistrations(x.registrations);
          }
        }
      } catch (e) {
        if (isCurrent())
          setError(
            e instanceof ApiError && e.status === 401
              ? 'Your session expired. Sign in again.'
              : e instanceof ApiError && e.status === 403
              ? 'This account is not authorized to manage these records.'
              : 'Could not load school service records. Retry when connected.',
          );
      } finally {
        if (isCurrent()) setLoading(false);
      }
    },
    [pane, token],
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
        if (requestVersion.current === version) setAttempt(n => n + 1);
      })
      .catch(e => {
        if (requestVersion.current === version)
          setError(
            e instanceof ApiError && e.status === 409
              ? 'The record changed or capacity is no longer available. Refresh and review before trying again.'
              : 'The request could not be completed.',
          );
      })
      .then(() => {
        if (requestVersion.current === version) setBusy(null);
      });
    operation.catch(() => undefined);
  };
  const addBook = () =>
    act('book', async () => {
      await staffStudentServices.createBook(token, {
        title,
        author,
        description,
        totalCopies: Number(copies),
      });
      setTitle('');
      setAuthor('');
      setDescription('');
      setCopies('1');
    });
  const addActivity = () =>
    act('activity', async () => {
      await staffStudentServices.createActivity(token, {
        title,
        description,
        startsAt: new Date(startsAt).toISOString(),
        registrationClosesAt: new Date(closesAt).toISOString(),
        capacity: Number(capacity),
      });
      setTitle('');
      setDescription('');
      setStartsAt('');
      setClosesAt('');
    });
  return (
    <DashboardShell>
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.md }}
      >
        <HeroBanner
          roleLabel="SCHOOL SERVICES"
          dateLabel="Branch scoped"
          title="Library and activities"
          subtitle="Manual catalog, circulation and activity administration."
        />
        <View style={styles.actions}>
          {(['Library', 'Activities'] as const).map(x => (
            <Button
              key={x}
              title={x}
              variant={pane === x ? 'primary' : 'secondary'}
              onPress={() => setPane(x)}
            />
          ))}
        </View>
        <DashboardStateCard
          loading={loading}
          error={error || null}
          onRetry={async () => setAttempt(n => n + 1)}
        />
        {pane === 'Library' ? (
          <>
            <SectionCard title="Add physical catalog title">
              <Field label="Title" value={title} set={setTitle} />
              <Field label="Author" value={author} set={setAuthor} />
              <Field
                label="Description"
                value={description}
                set={setDescription}
              />
              <Field
                label="Physical copies"
                value={copies}
                set={setCopies}
                keyboardType="number-pad"
              />
              <Button
                title="Create catalog record"
                disabled={busy !== null || !title.trim() || !author.trim()}
                onPress={addBook}
              />
            </SectionCard>
            <SectionCard title="Branch catalog">
              {books.length ? (
                books.map(b => (
                  <View key={b.id} style={styles.item}>
                    <Text style={styles.title}>{b.title}</Text>
                    <Text style={styles.text}>
                      {b.author} · {b.availableCopies}/{b.totalCopies} available
                    </Text>
                    <Text style={styles.note}>Revision {b.revision}</Text>
                    <Field
                      label="Physical copy count"
                      value={bookCopies[b.id] ?? String(b.totalCopies)}
                      set={value =>
                        setBookCopies(current => ({
                          ...current,
                          [b.id]: value,
                        }))
                      }
                      keyboardType="number-pad"
                    />
                    <Button
                      title="Save catalog changes"
                      variant="secondary"
                      disabled={busy !== null}
                      onPress={() =>
                        act(`book:${b.id}`, () =>
                          staffStudentServices.updateBook(token, b, {
                            totalCopies: Number(
                              bookCopies[b.id] ?? b.totalCopies,
                            ),
                          }),
                        )
                      }
                    />
                    <Button
                      title={
                        b.isAvailable
                          ? 'Close catalog listing'
                          : 'Reopen catalog listing'
                      }
                      variant="secondary"
                      disabled={busy !== null}
                      onPress={() =>
                        act(`availability:${b.id}`, () =>
                          staffStudentServices.updateBook(token, b, {
                            isAvailable: !b.isAvailable,
                          }),
                        )
                      }
                    />
                  </View>
                ))
              ) : (
                <Text style={styles.text}>No catalog records yet.</Text>
              )}
            </SectionCard>
            <SectionCard title="Reservation queue">
              <Field
                label="Due date and time (ISO 8601)"
                value={dueAt}
                set={setDueAt}
                placeholder="2027-01-20T15:00:00.000Z"
              />
              {reservations.length ? (
                reservations.map(r => (
                  <View key={r.id} style={styles.item}>
                    <Text style={styles.title}>{r.book.title}</Text>
                    <Text style={styles.text}>
                      {r.student
                        ? `${r.student.name} · ${r.student.admissionNumber}`
                        : 'Student unavailable'}{' '}
                      · {r.status}
                    </Text>
                    {r.status === 'pending' ? (
                      <Actions
                        busy={busy !== null}
                        approve={() =>
                          act(`approve:${r.id}`, () =>
                            staffStudentServices.manageReservation(
                              token,
                              r.id,
                              'approve',
                              r.revision,
                            ),
                          )
                        }
                        reject={() =>
                          act(`reject:${r.id}`, () =>
                            staffStudentServices.manageReservation(
                              token,
                              r.id,
                              'reject',
                              r.revision,
                            ),
                          )
                        }
                      />
                    ) : null}
                    {r.status === 'approved' ? (
                      <Button
                        title="Issue book"
                        disabled={busy !== null || !dueAt}
                        onPress={() =>
                          act(`issue:${r.id}`, () =>
                            staffStudentServices.manageReservation(
                              token,
                              r.id,
                              'issue',
                              r.revision,
                              dueAt,
                            ),
                          )
                        }
                      />
                    ) : null}
                    {r.status === 'issued' ? (
                      <Button
                        title="Record return"
                        disabled={busy !== null}
                        onPress={() =>
                          act(`return:${r.id}`, () =>
                            staffStudentServices.manageReservation(
                              token,
                              r.id,
                              'return',
                              r.revision,
                            ),
                          )
                        }
                      />
                    ) : null}
                  </View>
                ))
              ) : (
                <Text style={styles.text}>No active reservations.</Text>
              )}
            </SectionCard>
          </>
        ) : (
          <>
            <SectionCard title="Create club or event">
              <Field label="Activity name" value={title} set={setTitle} />
              <Field
                label="Description"
                value={description}
                set={setDescription}
              />
              <Field
                label="Start (ISO date/time)"
                value={startsAt}
                set={setStartsAt}
                placeholder="2027-01-15T10:00:00.000Z"
              />
              <Field
                label="Registration closes (ISO date/time)"
                value={closesAt}
                set={setClosesAt}
                placeholder="2027-01-14T10:00:00.000Z"
              />
              <Field
                label="Capacity"
                value={capacity}
                set={setCapacity}
                keyboardType="number-pad"
              />
              <Button
                title="Create activity"
                disabled={
                  busy !== null || !title.trim() || !startsAt || !closesAt
                }
                onPress={addActivity}
              />
            </SectionCard>
            <SectionCard title="Branch activities">
              {activities.length ? (
                activities.map(a => (
                  <View key={a.id} style={styles.item}>
                    <Text style={styles.title}>{a.title}</Text>
                    <Text style={styles.text}>
                      {new Date(a.startsAt).toLocaleString()} ·{' '}
                      {a.availableSeats}/{a.capacity} spaces ·{' '}
                      {a.isOpen ? 'Registration open' : 'Registration closed'}
                    </Text>
                    {a.isOpen ? (
                      <Button
                        title="Close registration"
                        variant="secondary"
                        disabled={busy !== null}
                        onPress={() =>
                          act(`close:${a.id}`, () =>
                            staffStudentServices.updateActivity(
                              token,
                              a,
                              false,
                            ),
                          )
                        }
                      />
                    ) : null}
                  </View>
                ))
              ) : (
                <Text style={styles.text}>No activities created yet.</Text>
              )}
            </SectionCard>
            <SectionCard title="Consent and review queue">
              <Text style={styles.note}>
                Guardian consent is not integrated. Reviewing a request cannot
                finalize participation.
              </Text>
              {registrations.length ? (
                registrations.map(r => (
                  <View key={r.id} style={styles.item}>
                    <Text style={styles.text}>
                      Registration {r.id.slice(-6)} ·{' '}
                      {r.status.replaceAll('_', ' ')}
                    </Text>
                    {r.status === 'pending_consent' ? (
                      <View style={styles.actions}>
                        <Button
                          title="Record staff review"
                          variant="secondary"
                          disabled={busy !== null}
                          onPress={() =>
                            act(`review:${r.id}`, () =>
                              staffStudentServices.review(
                                token,
                                r.id,
                                'review',
                                r.revision,
                              ),
                            )
                          }
                        />
                        <Button
                          title="Reject"
                          disabled={busy !== null}
                          onPress={() =>
                            act(`reject:${r.id}`, () =>
                              staffStudentServices.review(
                                token,
                                r.id,
                                'reject',
                                r.revision,
                              ),
                            )
                          }
                         localizeTitle/>
                      </View>
                    ) : null}
                  </View>
                ))
              ) : (
                <Text style={styles.text}>
                  No registrations require review.
                </Text>
              )}
            </SectionCard>
          </>
        )}
      </ScrollView>
    </DashboardShell>
  );
}
function Field({
  label,
  value,
  set,
  keyboardType,
  placeholder,
}: {
  label: string;
  value: string;
  set: (value: string) => void;
  keyboardType?: 'number-pad' | 'default';
  placeholder?: string;
}) {
  return (
    <View>
      <Text style={styles.note}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={set}
        keyboardType={keyboardType ?? 'default'}
        placeholder={placeholder}
        style={styles.input}
      />
    </View>
  );
}
function Actions({
  busy,
  approve,
  reject,
}: {
  busy: boolean;
  approve: () => void;
  reject: () => void;
}) {
  return (
    <View style={styles.actions}>
      <Button title="Approve reservation" disabled={busy} onPress={approve} />
      <Button
        title="Reject"
        variant="secondary"
        disabled={busy}
        onPress={reject}
       localizeTitle/>
    </View>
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
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    color: colors.ink,
    marginVertical: spacing.sm,
  },
  actions: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
});
