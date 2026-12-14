import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";


import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../services/api/apiClient';
import {
  custodyPolicyService,
  type PolicyBranch,
  type PolicyCapabilities,
  type PolicyDetail,
  type PolicyAction,
  type PolicyRevision,
} from '../../services/admin/custodyPolicyService';
import { colors, fonts } from '../../theme/hiraTheme';
import {LocalizedText} from '../../components/localization/LocalizedText';
import {LocalizedTextInput} from '../../components/localization/LocalizedTextInput';



const message = (e: unknown) =>
  e instanceof ApiError
    ? e.status === 401
      ? 'Your session ended. Sign in again.'
      : e.status === 403
      ? 'Policy management is not permitted for this Branch or action.'
      : e.status === 404
      ? 'This policy is unavailable.'
      : e.status === 409
      ? 'Policy revision changed. Refresh before continuing.'
      : e.status === 400
      ? 'Check the policy details and approval reference.'
      : 'The service is unavailable. Try again.'
    : 'The service is unavailable. Try again.';
const protectedError = (e: unknown) =>
  e instanceof ApiError && [401, 403, 404].includes(e.status);
const label = (s: string) => s.replaceAll('_', ' ');
const noActions: PolicyAction[] = [];
export default function CustodyPolicyManagementScreen() {
  const { user, accessToken, logout } = useAuth();
  const actorId = user?.id;
  const epoch = useRef(0),
    detailRequest = useRef(0),
    busy = useRef(false);
  const [caps, setCaps] = useState<PolicyCapabilities | null>(null),
    [branchId, setBranchId] = useState(''),
    [rows, setRows] = useState<PolicyRevision[]>([]),
    [detail, setDetail] = useState<PolicyDetail | null>(null);
  const [loading, setLoading] = useState(true),
    [working, setWorking] = useState(false),
    [error, setError] = useState(''),
    [reason, setReason] = useState(''),
    [approvalRef, setApprovalRef] = useState(''),
    [days, setDays] = useState('30'),
    [separation, setSeparation] = useState(true);
  const clearProtectedScope = () => {
    epoch.current++;
    detailRequest.current++;
    busy.current = false;
    setCaps(null);
    setBranchId('');
    setRows([]);
    setDetail(null);
    setWorking(false);
    setReason('');
    setApprovalRef('');
  };
  const loadCaps = useCallback(async () => {
    const ticket = ++epoch.current;
    detailRequest.current++;
    setCaps(null);
    setBranchId('');
    setRows([]);
    setDetail(null);
    setReason('');
    setApprovalRef('');
    if (!accessToken || !actorId || user?.role !== 'super_admin') {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const r = await custodyPolicyService.capabilities(accessToken);
      if (epoch.current !== ticket) return;
      setCaps(r.data);
      const first = r.data.branches[0];
      setBranchId(first?.id ?? '');
    } catch (e) {
      if (epoch.current !== ticket) return;
      setCaps(null);
      setBranchId('');
      setRows([]);
      setDetail(null);
      setError(message(e));
      if (e instanceof ApiError && e.status === 401)
        logout().catch(() => undefined);
    } finally {
      if (epoch.current === ticket) setLoading(false);
    }
  }, [accessToken, actorId, user?.role, logout]);
  useFocusEffect(
    useCallback(() => {
      loadCaps().catch(() => undefined);
      return () => {
        epoch.current++;
        detailRequest.current++;
        setCaps(null);
        setBranchId('');
        setRows([]);
        setDetail(null);
        setReason('');
        setApprovalRef('');
      };
    }, [loadCaps]),
  );
  const branch = caps?.branches.find(x => x.id === branchId);
  const actions = branch?.actions ?? noActions;
  useEffect(() => {
    let live = true;
    const ticket = epoch.current;
    setRows([]);
    setDetail(null);
    setReason('');
    setApprovalRef('');
    if (!caps || !accessToken || !branchId || !actions.includes('read'))
      return () => {
        live = false;
      };
    custodyPolicyService
      .list(accessToken, branchId)
      .then(r => {
        if (live && epoch.current === ticket) setRows(r.data);
      })
      .catch(e => {
        if (!live || epoch.current !== ticket) return;
        if (protectedError(e)) {
          clearProtectedScope();
        }
        setError(message(e));
        if (e instanceof ApiError && e.status === 401)
          logout().catch(() => undefined);
      });
    return () => {
      live = false;
    };
  }, [accessToken, actions, branchId, caps, logout]);
  const open = async (row: PolicyRevision) => {
    if (!accessToken || !branchId) return;
    const ticket = epoch.current,
      request = ++detailRequest.current;
    setDetail(null);
    setReason('');
    setApprovalRef('');
    setError('');
    try {
      const r = await custodyPolicyService.detail(
        accessToken,
        branchId,
        row.id,
      );
      if (epoch.current === ticket && detailRequest.current === request)
        setDetail(r.data);
    } catch (e) {
      if (epoch.current !== ticket || detailRequest.current !== request) return;
      if (protectedError(e)) {
        clearProtectedScope();
      }
      setError(message(e));
      if (e instanceof ApiError && e.status === 401)
        logout().catch(() => undefined);
    }
  };
  const refresh = async () => {
    if (!accessToken || !branchId) return;
    const ticket = epoch.current,
      request = detailRequest.current,
      selected = detail?.id;
    try {
      const r = await custodyPolicyService.list(accessToken, branchId);
      if (epoch.current === ticket) setRows(r.data);
      if (selected) {
        const d = await custodyPolicyService.detail(
          accessToken,
          branchId,
          selected,
        );
        if (epoch.current === ticket && detailRequest.current === request)
          setDetail(d.data);
      }
    } catch (e) {
      if (epoch.current === ticket) {
        if (protectedError(e)) clearProtectedScope();
        setError(message(e));
        if (e instanceof ApiError && e.status === 401)
          logout().catch(() => undefined);
      }
    }
  };
  const mutate = async (
    action: 'submit' | 'withdraw' | 'approve' | 'activate',
    row = detail,
  ) => {
    if (
      !row ||
      !accessToken ||
      !branchId ||
      busy.current ||
      !actions.includes(
        action === 'submit' || action === 'withdraw' ? 'prepare' : action,
      )
    )
      return;
    const clean = reason.trim();
    if (clean.length < 10) {
      setError('Enter a reason with at least 10 characters.');
      return;
    }
    const ref = approvalRef.trim();
    if (action === 'approve' && ref.length < 5) {
      setError('Enter the genuine school approval reference.');
      return;
    }
    busy.current = true;
    let decided = false;
    Alert.alert(
      `${label(action)} policy?`,
      action === 'activate'
        ? 'Activation applies this policy configuration. It does not verify custody or authorize student release.'
        : action === 'approve'
        ? 'Approval records the supplied school reference. It does not activate the policy.'
        : 'Confirm this policy lifecycle action.',
      [
        {
          text: 'Cancel',
          style: 'cancel',
          onPress: () => {
            if (!decided) {
              decided = true;
              busy.current = false;
            }
          },
        },
        {
          text: 'Confirm',
          onPress: () => {
            if (decided) return;
            decided = true;
            (async () => {
              setWorking(true);
              setError('');
              const ticket = epoch.current;
              try {
                await custodyPolicyService.action(accessToken, row.id, action, {
                  branchId,
                  expectedRevision: row.revision,
                  reason: clean,
                  ...(action === 'approve' ? { approvalReference: ref } : {}),
                });
                setReason('');
                setApprovalRef('');
                if (epoch.current === ticket) await refresh();
              } catch (e) {
                if (epoch.current === ticket) {
                  setError(message(e));
                  if (e instanceof ApiError && e.status === 409)
                    await refresh();
                  else if (protectedError(e)) {
                    clearProtectedScope();
                    if (e instanceof ApiError && e.status === 401)
                      logout().catch(() => undefined);
                  }
                }
              } finally {
                busy.current = false;
                if (epoch.current === ticket) setWorking(false);
              }
            })().catch(() => undefined);
          },
        },
      ],
      {
        cancelable: true,
        onDismiss: () => {
          if (!decided) {
            decided = true;
            busy.current = false;
          }
        },
      },
    );
  };
  const prepare = async () => {
    if (
      !accessToken ||
      !branchId ||
      busy.current ||
      !actions.includes('prepare')
    )
      return;
    const n = Number(days),
      clean = reason.trim();
    if (!Number.isInteger(n) || n < 1 || n > 3650 || clean.length < 10) {
      setError(
        'Enter validity from 1 to 3650 days and a reason with at least 10 characters.',
      );
      return;
    }
    busy.current = true;
    setWorking(true);
    setError('');
    const ticket = epoch.current;
    try {
      await custodyPolicyService.prepare(accessToken, {
        branchId,
        configuration: {
          separationOfDuties: separation ? 'required' : 'not_configured',
          validityDays: separation ? n : null,
        },
        reason: clean,
      });
      setReason('');
      if (epoch.current === ticket) await refresh();
    } catch (e) {
      if (epoch.current === ticket) {
        if (protectedError(e)) clearProtectedScope();
        setError(message(e));
        if (e instanceof ApiError && e.status === 401)
          logout().catch(() => undefined);
      }
    } finally {
      busy.current = false;
      if (epoch.current === ticket) setWorking(false);
    }
  };
  const choose = (b: PolicyBranch) => {
    epoch.current++;
    detailRequest.current++;
    setBranchId(b.id);
    setRows([]);
    setDetail(null);
    setReason('');
    setApprovalRef('');
    setError('');
  };
  if (user?.role !== 'super_admin' || !accessToken)
    return <LocalizedText style={s.copy}>Super Admin session unavailable.</LocalizedText>;
  return (
    <ScrollView contentContainerStyle={s.page}>
      <LocalizedText style={s.title}>School custody policies</LocalizedText>
      <Text style={s.copy}>
        Policy approval and activation govern policy configuration only. Neither
        action verifies custody or authorizes physical student release.
      </Text>
      {loading ? (
        <LocalizedText style={s.copy}>Loading authorized policy scopes…</LocalizedText>
      ) : null}
      {error ? (
        <View style={s.card}>
          <Text accessibilityRole="alert" style={s.error}>
            {error}
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => loadCaps().catch(() => undefined)}
            style={s.button}
          >
            <LocalizedText style={s.buttonText}>Retry</LocalizedText>
          </TouchableOpacity>
        </View>
      ) : null}
      {caps?.branches.length ? (
        <View style={s.card}>
          <LocalizedText style={s.heading}>Authorized Branch</LocalizedText>
          {caps.branches.map(b => (
            <TouchableOpacity
              key={b.id}
              accessibilityRole="button"
              accessibilityLabel={`Branch ${b.name}`}
              accessibilityState={{ selected: branchId === b.id }}
              onPress={() => choose(b)}
              style={[s.branch, branchId === b.id && s.selected]}
            >
              <Text style={s.copy}>
                {b.name} · {b.code}
              </Text>
              <Text style={s.small}>Allowed: {b.actions.join(', ')}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
      {branch?.actions.includes('prepare') ? (
        <View style={s.card}>
          <LocalizedText style={s.heading}>Prepare policy draft</LocalizedText>
          <LocalizedText style={s.small}>
            Supported settings: separation of duties and validity days.
          </LocalizedText>
          <TouchableOpacity
            accessibilityRole="checkbox"
            accessibilityState={{ checked: separation }}
            onPress={() => setSeparation(!separation)}
            style={s.branch}
          >
            <Text style={s.copy}>
              {separation ? '✓' : '○'} Require separation of duties
            </Text>
          </TouchableOpacity>
          {separation ? (
            <LocalizedTextInput
              accessibilityLabel="Validity days"
              keyboardType="number-pad"
              value={days}
              onChangeText={setDays}
              style={s.input}
              placeholder="Validity days"
             localizeLabels/>
          ) : null}
          <LocalizedTextInput
            accessibilityLabel="Policy reason"
            value={reason}
            onChangeText={setReason}
            style={s.input}
            placeholder="Preparation reason (10–500 characters)"
            multiline
           localizeLabels/>
          <TouchableOpacity
            accessibilityRole="button"
            disabled={working}
            onPress={() => prepare()}
            style={s.button}
          >
            <LocalizedText style={s.buttonText}>Save draft</LocalizedText>
          </TouchableOpacity>
        </View>
      ) : null}
      <View style={s.card}>
        <LocalizedText style={s.heading}>Policy revisions</LocalizedText>
        {rows.find(x => x.status === 'active') ? (
          <Text style={s.copy}>
            Current active policy: revision{' '}
            {rows.find(x => x.status === 'active')!.revision}
          </Text>
        ) : (
          <LocalizedText style={s.small}>No active policy is configured.</LocalizedText>
        )}
        {rows.length ? (
          rows.map(row => (
            <TouchableOpacity
              key={row.id}
              accessibilityRole="button"
              accessibilityLabel={`Open policy revision ${row.revision}`}
              onPress={() => open(row)}
              style={s.branch}
            >
              <Text style={s.copy}>
                Revision {row.revision} · {label(row.status)}
              </Text>
            </TouchableOpacity>
          ))
        ) : (
          <LocalizedText style={s.small}>
            No revisions are available in this authorized scope.
          </LocalizedText>
        )}
      </View>
      {detail ? (
        <View style={s.card}>
          <Text style={s.heading}>
            Revision {detail.revision} · {label(detail.status)}
          </Text>
          <Text style={s.small}>
            Separation of duties: {detail.configuration.separationOfDuties};
            validity: {detail.configuration.validityDays ?? 'not configured'}{' '}
            days
          </Text>
          {detail.approvalReference ? (
            <Text style={s.small}>
              School approval reference: {detail.approvalReference}
            </Text>
          ) : null}
          {detail.status === 'draft' && actions.includes('prepare') ? (
            <>
              <LocalizedTextInput
                accessibilityLabel="Submission reason"
                value={reason}
                onChangeText={setReason}
                style={s.input}
                placeholder="Submission reason"
               localizeLabels/>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Submit for approval"
                disabled={working}
                onPress={() => mutate('submit')}
                style={s.button}
              >
                <LocalizedText style={s.buttonText}>Submit for approval</LocalizedText>
              </TouchableOpacity>
            </>
          ) : null}
          {(detail.status === 'draft' ||
            detail.status === 'pending_approval') &&
          actions.includes('prepare') ? (
            <>
              <LocalizedTextInput
                accessibilityLabel="Withdrawal reason"
                value={reason}
                onChangeText={setReason}
                style={s.input}
                placeholder="Withdrawal reason"
               localizeLabels/>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Withdraw policy"
                disabled={working}
                onPress={() => mutate('withdraw')}
                style={s.button}
              >
                <LocalizedText style={s.buttonText}>Withdraw policy</LocalizedText>
              </TouchableOpacity>
            </>
          ) : null}
          {detail.status === 'pending_approval' &&
          actions.includes('approve') ? (
            <>
              <LocalizedTextInput
                accessibilityLabel="School approval reference"
                value={approvalRef}
                onChangeText={setApprovalRef}
                style={s.input}
                placeholder="Genuine school approval reference"
               localizeLabels/>
              <LocalizedTextInput
                accessibilityLabel="Approval reason"
                value={reason}
                onChangeText={setReason}
                style={s.input}
                placeholder="Approval reason"
               localizeLabels/>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Approve policy"
                disabled={working}
                onPress={() => mutate('approve')}
                style={s.button}
              >
                <LocalizedText style={s.buttonText}>Approve policy</LocalizedText>
              </TouchableOpacity>
            </>
          ) : null}
          {detail.status === 'approved' && actions.includes('activate') ? (
            <>
              <LocalizedTextInput
                accessibilityLabel="Activation reason"
                value={reason}
                onChangeText={setReason}
                style={s.input}
                placeholder="Activation reason"
               localizeLabels/>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Activate policy"
                disabled={working}
                onPress={() => mutate('activate')}
                style={s.button}
              >
                <LocalizedText style={s.buttonText}>Activate policy</LocalizedText>
              </TouchableOpacity>
            </>
          ) : null}
          <LocalizedText style={s.heading}>Lifecycle history</LocalizedText>
          {detail.history.map((h, i) => (
            <Text key={`${h.revision}-${i}`} style={s.small}>
              Event {h.revision} · {label(h.action)} ·{' '}
              {new Date(h.at).toLocaleString()} · {h.reason}
            </Text>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}
const s = StyleSheet.create({
  page: { padding: 18, paddingBottom: 36, backgroundColor: colors.cream },
  card: {
    backgroundColor: colors.white,
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
  },
  title: {
    fontFamily: fonts.heading,
    fontSize: 24,
    color: colors.primary,
    marginBottom: 8,
  },
  heading: {
    fontFamily: fonts.heading,
    fontSize: 17,
    color: colors.primary,
    marginBottom: 10,
  },
  copy: {
    fontFamily: fonts.body,
    fontSize: 15,
    color: colors.ink,
    marginBottom: 6,
  },
  small: {
    fontFamily: fonts.body,
    fontSize: 13,
    color: colors.muted,
    marginVertical: 4,
  },
  error: { fontFamily: fonts.body, color: colors.danger, fontSize: 14 },
  branch: {
    padding: 12,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 10,
    marginVertical: 4,
  },
  selected: { borderColor: colors.primary, backgroundColor: colors.cream },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 10,
    padding: 12,
    color: colors.ink,
    marginVertical: 7,
    fontFamily: fonts.body,
  },
  button: {
    backgroundColor: colors.primary,
    padding: 13,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 8,
  },
  buttonText: { fontFamily: fonts.heading, color: '#fff', fontSize: 15 },
});
