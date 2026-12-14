import LeaveMedicalPanel from '../../components/leave/LeaveMedicalPanel';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';


import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../services/api/apiClient';
import {
  parentService,
  type VerifiedChild,
} from '../../services/parent/parentService';
import {
  leaveApplicationService,
  leaveFieldErrors,
  leaveOperationId,
  type LeaveDraft,
  type LeaveFields,
  type LeavePage,
  type LeaveReviewVersion,
  type LeaveTransport,
} from '../../services/parent/leaveApplicationService';
import {
  Button,
  DashboardShell,
  DashboardStateCard,
  SectionCard,
  StatusBadge,
  WorkspaceTabs,
} from '../../components/hiraDashboard';
import { colors, radius, spacing, typography } from '../../theme/hiraDashboard';
import { ParentPageIntro } from '../../components/parent/ParentUI';
import {LocalizedText} from '../../components/localization/LocalizedText';


const denied = (failure: unknown) =>
  failure instanceof ApiError && [401, 403, 404].includes(failure.status);
const empty: LeaveFields = {
  leaveType: '',
  startDate: '',
  endDate: '',
  reason: '',
};
const label = (child: VerifiedChild) =>
  `${child.fullName} · ${child.enrollment.branch.name} · ${child.enrollment.schoolClass.name} ${child.enrollment.section.name}`;
type LeaveLink = {
  applicationId: string;
  studentId: string;
  enrollmentId: string;
};
export default function ParentLeaveApplicationsScreen({
  route,
  transport = leaveApplicationService,
  childrenTransport = parentService,
  operationId = leaveOperationId,
}: {
  route?: { params?: LeaveLink };
  transport?: LeaveTransport;
  childrenTransport?: Pick<typeof parentService, 'children'>;
  operationId?: () => string;
}) {
  const { user, accessToken } = useAuth();
  if (!user || user.role !== 'parent' || !accessToken)
    return <Text>Session unavailable. Sign in as a Parent.</Text>;
  return (
    <Applications
      key={JSON.stringify([
        user.id,
        user.role,
        user.branchId,
        accessToken,
        route?.params,
      ])}
      link={route?.params}
      token={accessToken}
      transport={transport}
      childrenTransport={childrenTransport}
      operationId={operationId}
    />
  );
}
function Applications({
  link,
  token,
  transport,
  childrenTransport,
  operationId,
}: {
  token: string;
  link?: LeaveLink;
  transport: LeaveTransport;
  childrenTransport: Pick<typeof parentService, 'children'>;
  operationId: () => string;
}) {
  const { logout } = useAuth();
  const generation = useRef(0),
    focused = useRef(false),
    preferred = useRef(link?.studentId ?? '');
  const [children, setChildren] = useState<VerifiedChild[]>([]),
    [selected, setSelected] = useState('');
  const [loading, setLoading] = useState(true),
    [error, setError] = useState<string | null>(null);
  const conceal = useCallback(
    (failure: unknown) => {
      generation.current += 1;
      setChildren([]);
      setSelected('');
      setLoading(false);
      setError(
        'Leave applications are unavailable in your current scope. Refresh your verified children.',
      );
      if (failure instanceof ApiError && failure.status === 401)
        logout().catch(() => {});
    },
    [logout],
  );
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    setChildren([]);
    setSelected('');
    setError(null);
    setLoading(true);
    try {
      const page = await childrenTransport.children(token);
      if (!focused.current || request !== generation.current) return;
      setChildren(page.items);
      setSelected(
        page.items.find(
          child =>
            child.studentId === preferred.current &&
            (!link || child.enrollment.enrollmentId === link.enrollmentId),
        )?.studentId ??
          (link ? '' : page.items[0]?.studentId) ??
          '',
      );
    } catch (failure) {
      if (!focused.current || request !== generation.current) return;
      if (denied(failure)) conceal(failure);
      else setError('Could not load verified children. Please retry.');
    } finally {
      if (focused.current && request === generation.current) setLoading(false);
    }
  }, [childrenTransport, token, conceal, link]);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      refresh();
      return () => {
        focused.current = false;
        generation.current += 1;
        setChildren([]);
        setSelected('');
      };
    }, [refresh]),
  );
  const child = children.find(item => item.studentId === selected);
  return (
    <DashboardShell keyboardShouldPersistTaps="handled">
      <ParentPageIntro
        eyebrow="Family services"
        title="Leave applications"
        subtitle="Private leave applications for your verified children"
      />
      <Text style={styles.body}>
        Save a draft before submitting it to your Branch approval queue. Pending
        applications can be withdrawn here.
      </Text>
      <Button
        title="Refresh verified children"
        variant="secondary"
        onPress={refresh}
       localizeTitle/>
      <DashboardStateCard loading={loading} error={error} onRetry={refresh} />
      {!loading && !error && !children.length ? (
        <LocalizedText style={styles.body}>
          No verified children available. Contact your school.
        </LocalizedText>
      ) : null}
      {child ? (
        <>
          <WorkspaceTabs
            items={children.map(label)}
            selected={label(child)}
            accessibilityLabel="Verified children"
            onSelect={value => {
              const next = children.find(item => label(item) === value);
              if (next) {
                preferred.current = next.studentId;
                setSelected(next.studentId);
              }
            }}
          />
          <DraftWorkspace
            key={JSON.stringify([
              child.studentId,
              child.enrollment.branch.id,
              child.enrollment.enrollmentId,
            ])}
            token={token}
            child={child}
            transport={transport}
            operationId={operationId}
            link={link}
            onDenied={conceal}
          />
        </>
      ) : null}
    </DashboardShell>
  );
}
const leaveLabels: Record<LeaveDraft['state'], string> = {
  draft: 'Draft',
  pending: 'Pending',
  withdrawn: 'Withdrawn',
  approved: 'Approved',
  rejected: 'Rejected',
  changes_requested: 'Changes requested',
};
const eventLabels: Record<LeaveDraft['history'][number]['action'], string> = {
  draft_created: 'Draft created',
  draft_edited: 'Draft edited',
  submitted: 'Submitted',
  resubmitted: 'Resubmitted',
  changes_requested: 'Changes requested',
  withdrawn: 'Withdrawn',
  approved: 'Approved',
  rejected: 'Rejected',
};
type LifecycleAction = 'submit' | 'withdraw' | 'resubmit';

function DraftWorkspace({
  link,
  token,
  child,
  transport,
  operationId,
  onDenied,
}: {
  token: string;
  link?: LeaveLink;
  child: VerifiedChild;
  transport: LeaveTransport;
  operationId: () => string;
  onDenied: (failure: unknown) => void;
}) {
  const initialOpened = useRef(false);
  const generation = useRef(0),
    alive = useRef(true),
    inFlight = useRef(false);
  const pending = useRef<{
    operation: string;
    kind: 'save' | LifecycleAction;
    fields: LeaveFields;
    id?: string;
    revision?: number;
    resubmitVersion?: LeaveReviewVersion;
  } | null>(null);
  const [page, setPage] = useState<LeavePage | null>(null),
    [detail, setDetail] = useState<LeaveDraft | null>(null);
  const [form, setForm] = useState<LeaveFields | null>(null),
    [errors, setErrors] = useState<Partial<Record<keyof LeaveFields, string>>>(
      {},
    );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [notice, setNotice] = useState('');
  const [uncertain, setUncertain] = useState(false),
    [conflict, setConflict] = useState(false);
  const [refreshedConflict, setRefreshedConflict] = useState(false);
  const [confirmation, setConfirmation] = useState<LifecycleAction | null>(
    null,
  );
  const editable = !detail || detail.state === 'draft';
  const canResubmit =
    detail?.state === 'changes_requested' && !!detail.resubmitVersion;
  const savedFieldsMatch =
    form &&
    detail &&
    form.leaveType === detail.leaveType &&
    form.startDate === detail.startDate &&
    form.endDate === detail.endDate &&
    form.reason === detail.reason;
  const current = (request: number) =>
    alive.current && request === generation.current;
  useEffect(
    () => () => {
      alive.current = false;
      generation.current += 1;
      pending.current = null;
    },
    [],
  );
  const load = useCallback(
    async (offset = 0) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(true);
      setError(null);
      setPage(null);
      const request = ++generation.current;
      try {
        const result = await transport.list(token, child.studentId, offset);
        if (alive.current && request === generation.current) {
          setPage(result);
          if (link && !initialOpened.current) {
            const linked = await transport.detail(
              token,
              child.studentId,
              link.applicationId,
            );
            if (alive.current && request === generation.current) {
              initialOpened.current = true;
              setDetail(linked);
              setForm({
                leaveType: linked.leaveType,
                startDate: linked.startDate,
                endDate: linked.endDate,
                reason: linked.reason,
              });
            }
          }
        }
      } catch (failure) {
        if (alive.current && request === generation.current) {
          if (denied(failure)) onDenied(failure);
          else setError('Could not load leave drafts. Please retry.');
        }
      } finally {
        if (alive.current && request === generation.current) {
          inFlight.current = false;
          setBusy(false);
        }
      }
    },
    [transport, token, child.studentId, onDenied, link],
  );
  useEffect(() => {
    load();
  }, [load]);
  const showDetail = (value: LeaveDraft) => {
    setConfirmation(null);
    setDetail(value);
    setForm({
      leaveType: value.leaveType,
      startDate: value.startDate,
      endDate: value.endDate,
      reason: value.reason,
    });
    setErrors({});
    setConflict(false);
    setRefreshedConflict(false);
    setUncertain(false);
    pending.current = null;
  };
  const open = async (id: string, keepWorkingCopy = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setNotice('');
    setConfirmation(null);
    // Conceal an earlier draft immediately while authorizing the new detail.
    if (!keepWorkingCopy) {
      setDetail(null);
      setForm(null);
    }
    const request = ++generation.current;
    try {
      const result = await transport.detail(token, child.studentId, id);
      if (current(request)) {
        if (keepWorkingCopy) {
          setDetail(result);
          setRefreshedConflict(true);
        } else showDetail(result);
      }
    } catch (failure) {
      if (current(request)) {
        if (denied(failure)) onDenied(failure);
        else setError('Could not open this draft. Refresh and try again.');
      }
    } finally {
      if (current(request)) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  };
  const run = async (kind: 'save' | LifecycleAction) => {
    if (inFlight.current || !form || conflict) return;
    if (!pending.current) {
      if (kind === 'save' || kind === 'resubmit') {
        if (kind === 'save' ? !editable : !canResubmit) return;
        const fieldErrors = leaveFieldErrors(form);
        setErrors(fieldErrors);
        if (Object.keys(fieldErrors).length) return;
      } else if (
        !detail ||
        !savedFieldsMatch ||
        detail.state !== (kind === 'submit' ? 'draft' : 'pending')
      )
        return;
    }
    inFlight.current = true;
    setConfirmation(null);
    setBusy(true);
    setError(null);
    setNotice('');
    const request = ++generation.current;
    let saved = false;
    try {
      const attempt = pending.current ?? {
        operation: operationId(),
        kind,
        fields: { ...form },
        id: detail?.applicationId,
        revision: detail?.revision,
        resubmitVersion: detail?.resubmitVersion,
      };
      pending.current = attempt;
      const result =
        attempt.kind === 'resubmit'
          ? await transport.resubmit(
              token,
              child.studentId,
              attempt.id!,
              attempt.fields,
              attempt.resubmitVersion!,
              attempt.operation,
            )
          : attempt.kind !== 'save'
          ? await transport[attempt.kind](
              token,
              child.studentId,
              attempt.id!,
              attempt.revision!,
              attempt.operation,
            )
          : attempt.id
          ? await transport.edit(
              token,
              child.studentId,
              attempt.id,
              attempt.fields,
              attempt.revision!,
              attempt.operation,
            )
          : await transport.create(
              token,
              child.studentId,
              attempt.fields,
              attempt.operation,
            );
      if (!current(request)) return;
      showDetail(result.application);
      saved = true;
      if (attempt.kind === 'submit' || attempt.kind === 'resubmit') {
        setNotice(
          result.application.state === 'pending'
            ? attempt.kind === 'resubmit'
              ? 'Application resubmitted for approval.'
              : 'Application submitted for approval.'
            : `Submission confirmed. Current status: ${
                leaveLabels[result.application.state]
              }.`,
        );
      } else if (attempt.kind === 'withdraw') {
        setNotice('Application withdrawn.');
      } else {
        setNotice(
          result.application.state === 'draft'
            ? 'Draft saved. It has not been submitted.'
            : `Save confirmed. Current status: ${
                leaveLabels[result.application.state]
              }.`,
        );
      }
      // Refresh counts/order from the server; a failed refresh cannot undo save.
      const refreshed = await transport.list(token, child.studentId, 0);
      if (current(request)) setPage(refreshed);
    } catch (failure) {
      if (!current(request)) return;
      if (denied(failure)) {
        setPage(null);
        setDetail(null);
        setForm(null);
        pending.current = null;
        onDenied(failure);
      } else if (failure instanceof ApiError && failure.status === 409) {
        pending.current = null;
        setUncertain(false);
        setConflict(true);
        setRefreshedConflict(false);
        setError(
          kind === 'save'
            ? 'This draft changed. Reload it before editing again.'
            : 'The application changed or overlaps another leave request. Reload it before trying again.',
        );
        if (kind === 'resubmit' && detail) {
          try {
            const latest = await transport.detail(
              token,
              child.studentId,
              detail.applicationId,
            );
            if (current(request)) {
              setDetail(latest);
              setRefreshedConflict(true);
              setError(
                'The application or date reservation changed. Review the current submission before trying again.',
              );
            }
          } catch (refreshFailure) {
            if (current(request) && denied(refreshFailure))
              onDenied(refreshFailure);
          }
        }
      } else if (failure instanceof ApiError && failure.status === 400) {
        pending.current = null;
        setUncertain(false);
        setError(
          kind === 'save'
            ? 'Check the leave fields and date range, then save again.'
            : 'Reload the application and try again.',
        );
      } else if (pending.current) {
        setUncertain(true);
        if (
          kind === 'submit' &&
          failure instanceof ApiError &&
          failure.status === 503
        )
          setError(
            'Leave submission is unavailable. Retry with the same operation when service returns.',
          );
        else
          setError(
            kind === 'save'
              ? 'Save not confirmed. Retry save safely with the same operation.'
              : 'The action could not be confirmed. Retry with the same operation.',
          );
      } else
        setError(
          saved && kind !== 'save'
            ? 'Action confirmed. Close this application and refresh the list.'
            : saved
            ? 'Draft saved, but the list could not refresh. Close the editor and refresh drafts.'
            : 'Could not start a secure save. Please retry.',
        );
    } finally {
      if (current(request)) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  };
  const save = () => run('save');
  const retry = () => run(pending.current?.kind ?? 'save');
  return (
    <>
      <SectionCard title={`${child.fullName} · Leave applications`}>
        <View style={styles.actions}>
          <Button
            title="New leave draft"
            disabled={busy || uncertain}
            onPress={() => {
              setDetail(null);
              setForm({ ...empty });
              setErrors({});
              setError(null);
              setNotice('');
              setConfirmation(null);
              setConflict(false);
              pending.current = null;
            }}
          />
          <Button
            title="Refresh drafts"
            variant="secondary"
            disabled={busy || !!form}
            onPress={() => load(page?.offset ?? 0)}
          />
        </View>
        <DashboardStateCard
          loading={busy}
          error={error}
          onRetry={async () => {
            if (uncertain) await retry();
            else if (conflict && detail) await open(detail.applicationId);
            else await load(page?.offset ?? 0);
          }}
        />
        {notice ? (
          <Text accessibilityLiveRegion="polite" style={styles.body}>
            {notice}
          </Text>
        ) : null}
        {error && !form ? (
          <Button
            title="Retry drafts"
            variant="secondary"
            disabled={busy}
            onPress={() => load()}
          />
        ) : null}
        {page && !page.items.length ? (
          <Text style={styles.body}>
            No leave drafts yet. Create a private draft to get started.
          </Text>
        ) : null}
        {page?.items.map(item => (
          <View key={item.applicationId} style={styles.record}>
            <StatusBadge status="pending" label={leaveLabels[item.state]} />
            <Text style={styles.title}>{item.leaveType}</Text>
            <Text style={styles.body}>
              {item.startDate} – {item.endDate} · Revision {item.revision}
            </Text>
            <Button
              title={`Open ${
                item.state === 'draft' ? 'draft' : 'application'
              } ${item.applicationId}`}
              variant="secondary"
              disabled={busy || uncertain}
              onPress={() => open(item.applicationId)}
            />
          </View>
        ))}
        {page ? (
          <View style={styles.actions}>
            <Text style={styles.body}>
              {page.total} application{page.total === 1 ? '' : 's'}
            </Text>
            <Button
              title="Previous drafts"
              variant="secondary"
              disabled={busy || !!form || page.offset === 0}
              onPress={() => load(Math.max(0, page.offset - page.limit))}
            />
            <Button
              title="Next drafts"
              variant="secondary"
              disabled={
                busy || !!form || page.offset + page.limit >= page.total
              }
              onPress={() => load(page.offset + page.limit)}
            />
          </View>
        ) : null}
      </SectionCard>
      {detail ? (
        <LeaveMedicalPanel
          studentId={child.studentId}
          applicationId={detail.applicationId}
          applicationRevision={detail.revision}
          state={detail.state}
        />
      ) : null}
      {form ? (
        <SectionCard
          title={
            canResubmit
              ? 'Revise leave application'
              : !editable
              ? 'Leave application'
              : detail
              ? 'Edit leave draft'
              : 'New leave draft'
          }
        >
          <StatusBadge
            status="pending"
            label={leaveLabels[detail?.state ?? 'draft']}
          />
          <Text style={styles.body}>
            Private to your current authorized account. This application
            supports text only.
          </Text>
          {detail?.state === 'changes_requested' ? (
            <View style={styles.field}>
              <Text style={styles.title}>Latest submitted application</Text>
              <Text style={styles.body}>
                {[
                  detail.leaveType,
                  detail.startDate,
                  detail.endDate,
                  detail.reason,
                ].join(' · ')}
              </Text>
              <Text style={styles.body}>
                {detail.history.at(-1)?.decisionReason}
              </Text>
            </View>
          ) : null}
          {conflict &&
          refreshedConflict &&
          detail?.state !== 'changes_requested' ? (
            <Text style={styles.body}>
              The server status is current. The values below are your unsent
              working copy.
            </Text>
          ) : null}
          {(['leaveType', 'startDate', 'endDate', 'reason'] as const).map(
            key => {
              const name = {
                leaveType: 'Leave type',
                startDate: 'Start date',
                endDate: 'End date',
                reason: 'Private reason',
              }[key];
              return (
                <View key={key} style={styles.field}>
                  <Text style={styles.title}>
                    {name}
                    {key.endsWith('Date') ? ' · YYYY-MM-DD' : ''}
                  </Text>
                  <TextInput
                    accessibilityLabel={name}
                    value={form[key]}
                    editable={
                      (editable || canResubmit) &&
                      !busy &&
                      !uncertain &&
                      !conflict &&
                      !confirmation
                    }
                    multiline={key === 'reason'}
                    maxLength={
                      key === 'reason' ? 500 : key === 'leaveType' ? 80 : 10
                    }
                    autoCapitalize={key.endsWith('Date') ? 'none' : 'sentences'}
                    style={[styles.input, key === 'reason' && styles.reason]}
                    onChangeText={value => {
                      setForm({ ...form, [key]: value });
                      setErrors({ ...errors, [key]: undefined });
                    }}
                  />
                  {errors[key] ? (
                    <Text style={styles.error}>{errors[key]}</Text>
                  ) : null}
                </View>
              );
            },
          )}
          <View style={styles.actions}>
            {editable && (!uncertain || pending.current?.kind === 'save') ? (
              <Button
                title={uncertain ? 'Retry save' : 'Save draft'}
                disabled={busy || conflict || !!confirmation}
                onPress={save}
              />
            ) : null}
            {detail?.state === 'draft' && !uncertain && !confirmation ? (
              <Button
                title="Submit for Approval"
                disabled={busy || conflict || !savedFieldsMatch}
                onPress={() => setConfirmation('submit')}
              />
            ) : null}
            {detail?.state === 'pending' && !uncertain && !confirmation ? (
              <Button
                title="Withdraw"
                disabled={busy || conflict}
                onPress={() => setConfirmation('withdraw')}
               localizeTitle/>
            ) : null}
            {canResubmit && !uncertain && !confirmation ? (
              <Button
                title="Resubmit for Approval"
                disabled={busy || conflict}
                onPress={() => setConfirmation('resubmit')}
              />
            ) : null}
            {conflict && refreshedConflict && canResubmit ? (
              <Button
                title="Keep edits and review again"
                disabled={busy}
                variant="secondary"
                onPress={() => {
                  setConflict(false);
                  setError(null);
                }}
              />
            ) : null}
            {uncertain && pending.current?.kind !== 'save' ? (
              <Button title="Retry action" disabled={busy} onPress={retry} />
            ) : null}
            {detail ? (
              <Button
                title={editable ? 'Reload draft' : 'Reload application'}
                variant="secondary"
                disabled={busy || uncertain || !!confirmation}
                onPress={() =>
                  open(
                    detail.applicationId,
                    conflict && detail.state === 'changes_requested',
                  )
                }
              />
            ) : null}
            <Button
              title="Close editor"
              variant="secondary"
              disabled={busy || uncertain || !!confirmation}
              onPress={() => {
                setForm(null);
                setDetail(null);
                setConflict(false);
                setErrors({});
                setError(null);
              }}
            />
          </View>
          {confirmation ? (
            <View style={styles.field}>
              <Text style={styles.body}>
                {confirmation === 'submit'
                  ? 'Send the saved dates and reason to your Branch approval queue? You can withdraw while it is pending.'
                  : confirmation === 'resubmit'
                  ? 'Send your revised application to the Branch approval queue? Earlier submissions will remain in the history.'
                  : 'Withdraw this pending application? Its history will be retained.'}
              </Text>
              <Button
                title={
                  confirmation === 'submit'
                    ? 'Confirm submission'
                    : confirmation === 'resubmit'
                    ? 'Confirm resubmission'
                    : 'Confirm withdrawal'
                }
                onPress={() => run(confirmation)}
              />
              <Button
                title="Cancel"
                variant="secondary"
                onPress={() => setConfirmation(null)}
               localizeTitle/>
            </View>
          ) : null}
          {detail ? (
            <>
              <Text style={styles.title}>
                {editable ? 'Draft history' : 'Application history'}
              </Text>
              {detail.priorCycles?.map(cycle => (
                <View key={cycle.cycle} style={styles.field}>
                  <Text style={styles.title}>Submission {cycle.cycle}</Text>
                  <Text style={styles.body}>
                    {[
                      cycle.leaveType,
                      cycle.startDate,
                      cycle.endDate,
                      cycle.reason,
                    ].join(' · ')}
                  </Text>
                  <Text style={styles.body}>{cycle.decisionReason}</Text>
                </View>
              ))}
              {detail.history.map(event => (
                <Text key={event.revision} style={styles.body}>
                  {eventLabels[event.action]} · Revision {event.revision} ·{' '}
                  {event.at}
                  {event.decisionReason ? ` · ${event.decisionReason}` : ''}
                </Text>
              ))}
            </>
          ) : null}
        </SectionCard>
      ) : null}
    </>
  );
}
const styles = StyleSheet.create({
  body: { ...typography.body, color: colors.muted, marginVertical: spacing.sm },
  title: { ...typography.bodyStrong, color: colors.ink },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginVertical: spacing.sm,
  },
  record: {
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    gap: spacing.sm,
  },
  field: { marginVertical: spacing.sm, gap: spacing.xs },
  input: {
    ...typography.body,
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    color: colors.ink,
    backgroundColor: colors.white,
  },
  reason: { minHeight: 110, textAlignVertical: 'top' },
  error: { ...typography.body, color: colors.danger.text },
});
