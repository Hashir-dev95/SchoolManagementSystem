import GateEventHistory from '../../components/gate/GateEventHistory';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { ParentStackParamList } from '../../navigation/ParentNavigator';
import { useAuth } from '../../context/AuthContext';
import {useLocalization} from '../../context/LocalizationContext';
import { ApiError } from '../../services/api/apiClient';
import {
  parentService as service,
  type VerifiedChild,
} from '../../services/parent/parentService';
import {
  DashboardShell,
  SectionCard,
  WorkspaceTabs,
  DashboardStateCard,
  Button,
} from '../../components/hiraDashboard';
import {
  ParentActionRow,
  ParentPageIntro,
  ParentSectionLabel,
} from '../../components/parent/ParentUI';
import { colors, spacing, typography } from '../../theme/hiraDashboard';
import { FeeCards } from '../../components/hiraDashboard/FeeCards';
import type { FeeList } from '../../services/finance/financeService';

const panes = [
  'Profile',
  'Enrollment',
  'Timetable',
  'Attendance',
  'Homework',
  'Quiz',
  'Results',
  'Fees',
  'Gate events',
] as const;
type Pane = (typeof panes)[number];
type PaneData = {
  fees?: FeeList;
  note?: string;
  empty: string;
  records: { id: string; title: string; lines: string[] }[];
};
const failureMessage = (failure: unknown) =>
  failure instanceof ApiError && failure.status === 403
    ? 'You do not have access to this child’s information. Contact your school if you need help.'
    : failure instanceof ApiError && failure.status === 401
    ? 'Please sign in again to view school information.'
    : 'School information could not be loaded. Check your connection and try again.';
const childLabel = (child: VerifiedChild) =>
  `${child.fullName} · ${child.enrollment.branch.name} · ${child.enrollment.schoolClass.name} ${child.enrollment.section.name} · ${child.admissionNumber}`;

async function loadPane(
  token: string,
  id: string,
  pane: Pane,
): Promise<PaneData> {
  switch (pane) {
    case 'Gate events': return {empty:'',records:[]};
    case 'Profile': {
      const child = await service.child(token, id);
      return {
        empty: '',
        records: [
          {
            id,
            title: child.fullName,
            lines: [
              child.email,
              `Admission: ${child.admissionNumber}`,
              `Relationship: ${child.relationship}`,
            ],
          },
        ],
      };
    }
    case 'Enrollment': {
      const e = await service.enrollment(token, id);
      return {
        empty: '',
        records: [
          {
            id: e.enrollmentId,
            title: 'Current enrollment',
            lines: [
              e.branch.name,
              `${e.schoolClass.name} · ${e.section.name}`,
              `${e.academicPeriod.name} · ${e.status}`,
            ],
          },
        ],
      };
    }
    case 'Timetable':
    case 'Attendance': {
      const data =
        pane === 'Timetable'
          ? await service.timetable(token, id)
          : await service.attendance(token, id);
      return {
        note: `${data.date}${
          pane === 'Attendance'
            ? ' · Physical attendance only. Live participation and recording completion are separate.'
            : ''
        }`,
        empty: 'No scheduled periods for this date.',
        records: data.items.map(item => ({
          id: item.periodId,
          title: item.subject,
          lines: [
            `${item.startTime}–${item.endTime} · ${item.room}`,
            `${item.teacher}${item.isSubstitute ? ' · Substitute' : ''}`,
            ...(pane === 'Attendance'
              ? [
                  item.status ??
                    (item.state === 'in_progress'
                      ? 'In progress — no submitted mark'
                      : 'Unmarked'),
                ]
              : []),
          ],
        })),
      };
    }
    case 'Homework':
    case 'Quiz': {
      const data =
        pane === 'Homework'
          ? await service.homework(token, id)
          : await service.quizzes(token, id);
      return {
        note: 'Read-only published assigned information. Parents cannot submit work or attempt quizzes.',
        empty: 'No authorized published work available.',
        records: data.items.map(item => ({
          id: item.id,
          title: item.title,
          lines: [
            item.instructions,
            item.dueAt
              ? `Due ${item.dueAt}`
              : `${item.availableFrom} – ${item.availableUntil}`,
            ...(item.progress
              ? [`Progress: ${item.progress.status.replaceAll('_', ' ')}${item.progress.revision ? ` · revision ${item.progress.revision}` : ''}`]
              : []),
          ],
        })),
      };
    }
    case 'Results': {
      const data = await service.results(token, id);
      return {
        empty: 'No published results available.',
        records: data.items.map(item => ({
          id: item.resultId,
          title: item.assessment.title,
          lines: [
            `${item.subject.name} · ${item.awardedMarks}/${item.maxMarks} · ${item.percentage}%`,
            ...(item.releasedFeedback ? [item.releasedFeedback.feedback] : []),
          ],
        })),
      };
    }
    case 'Fees':
      return {
        empty: '',
        records: [],
        fees: await service.fees(token, id),
      };
  }
}
type GateLink={gateStudentId:string;gateEnrollmentId:string;gateEventId:string};
export default function ParentWorkspaceScreen({route}:{route?:{params?:GateLink}}={}) {
  const { user, accessToken } = useAuth();
  if (!user || !accessToken) {
    return null;
  }
  return (
    <Workspace
      key={JSON.stringify([user.id, user.role, user.branchId, accessToken,route?.params])}
      token={accessToken}
      gateLink={route?.params}
    />
  );
}
function Workspace({ token,gateLink }: { token: string;gateLink?:GateLink }) {
  const {t} = useLocalization();
  const navigation =
    useNavigation<NativeStackNavigationProp<ParentStackParamList>>();
  const { logout } = useAuth();
  const [children, setChildren] = useState<VerifiedChild[]>([]);
  const [selected, setSelected] = useState(gateLink?.gateStudentId??'');
  const [activePane, setActivePane] = useState<Pane>(gateLink?'Gate events':'Profile');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setChildren([]);
    setError(null);
    setLoading(true);
    Promise.all([service.me(token), service.children(token)])
      .then(([parent, data]) => {
        if (active) {
          setName(parent.fullName);
          setChildren(data.items);
          setSelected(current =>
            data.items.some(child => child.studentId === current && (!gateLink || child.enrollment.enrollmentId===gateLink.gateEnrollmentId))
              ? current
              : gateLink ? '' : data.items[0]?.studentId ?? '',
          );
        }
      })
      .catch((failure: unknown) => {
        if (active) {
          setError(failureMessage(failure));
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [token, attempt,gateLink]);
  const retry = useCallback(async () => {
    setAttempt(value => value + 1);
  }, []);
  const child = children.find(item => item.studentId === selected);
  return (
    <DashboardShell>
      <ParentPageIntro
        eyebrow="Parent portal"
        title={name ? `Welcome, ${name}` : 'Your child’s school day'}
        subtitle="School updates and family services, together in one place."
      />
      <DashboardStateCard loading={loading} error={error} onRetry={retry} />
      {!loading && !error && !children.length ? (
        <Text style={styles.text}>
          No verified children are available for this account yet. Contact your school if you think this is a mistake.
        </Text>
      ) : null}
      {!loading && !error && child ? (
        <>
          <SectionCard title="Your child">
            <Text style={styles.selectorHint}>
              {children.length > 1
                ? 'Choose which child’s school information to view.'
                : 'School information for your verified child.'}
            </Text>
            <WorkspaceTabs
              items={children.map(childLabel)}
              selected={childLabel(child)}
              accessibilityLabel="Verified children"
              onSelect={label => {
                const choice = children.find(item => childLabel(item) === label);
                if (choice) {
                  setSelected(choice.studentId);
                }
              }}
            />
            {activePane === 'Gate events' ? <GateEventHistory studentId={child.studentId} enrollmentId={child.enrollment.enrollmentId} targetEventId={gateLink?.gateEventId}/> : null}
            <Text style={styles.childContext}>
              {child.enrollment.schoolClass.name} · Section {child.enrollment.section.name} · {child.enrollment.academicPeriod.name}
            </Text>
            <ParentActionRow title="Helpdesk & Lost and Found" description="Contact the school about this verified child" icon="?" onPress={() => navigation.navigate('ParentHelpdesk', {studentId: child.studentId, enrollmentId: child.enrollment.enrollmentId})} />
          </SectionCard>
          <SectionCard title="School overview">
            <Text style={styles.selectorHint}>
              Select a section to load current information for {child.fullName}.
            </Text>
            <WorkspaceTabs
              items={panes}
              selected={activePane}
              accessibilityLabel="Child workspace sections"
              onSelect={value => setActivePane(value as Pane)}
            />
          </SectionCard>
          <ChildPane
            key={JSON.stringify([
              child.studentId,
              child.enrollment.enrollmentId,
              child.enrollment.branch.id,
            ])}
            childId={child.studentId}
            token={token}
            pane={activePane}
          />
        </>
      ) : null}
      <View style={styles.serviceSection}>
        <ParentSectionLabel title="School services" subtitle="Requests and records for your family" />
        <View style={styles.actionList}>
          <ParentActionRow title="Leave applications" description="Create and track leave requests" icon="◷" onPress={() => navigation.navigate('ParentLeaveApplications')} />
          <ParentActionRow title="PTM appointments" description="View Teacher availability and manage Parent-Teacher meetings" icon="▣" onPress={() => navigation.navigate('ParentAppointments')} />
          <ParentActionRow title="Student custody records" description="Manage private custody documents and history" icon="▤" onPress={() => navigation.navigate('ParentCustodyRecords')} />
          <ParentActionRow title="Pickup Persons" description="Manage proposed pickup people" icon="♧" onPress={() => navigation.navigate('ParentPickupPersons')} />
          <ParentActionRow title="Early Exit Requests" description="Send and follow up on an early exit request" icon="↗" onPress={() => navigation.navigate('ParentEarlyExitRequests')} />
        </View>
      </View>
      <View style={styles.serviceSection}>
        <ParentSectionLabel title="Communication" subtitle="Stay in touch with the school" />
        <View style={styles.actionList}>
          <ParentActionRow title="Messages" description="Open your school conversations" icon="✉" onPress={() => navigation.navigate('ParentChat')} />
          <ParentActionRow title="Notifications" description="View updates sent to your account" icon="•" onPress={() => navigation.navigate('ParentNotifications')} />
        </View>
      </View>
      <View style={styles.footerActions}>
        <Button title={t('settings')} variant="secondary" onPress={() => navigation.navigate('AppSettings')} />
        <Button title="Refresh children" variant="secondary" disabled={loading} onPress={retry} />
        <Button
          title={t('signOut')}
          variant="secondary"
          onPress={() => {
            logout().catch(() => setError('Sign out could not be confirmed.'));
          }}
        />
      </View>
    </DashboardShell>
  );
}
function ChildPane({
  childId,
  token,
  pane,
}: {
  childId: string;
  token: string;
  pane: Pane;
}) {
  const [data, setData] = useState<PaneData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setData(null);
    setError(null);
    setLoading(true);
    loadPane(token, childId, pane)
      .then(value => {
        if (active) {
          setData(value);
        }
      })
      .catch((failure: unknown) => {
        if (active) {
          setError(failureMessage(failure));
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [token, childId, pane, attempt]);
  const retry = useCallback(async () => {
    setAttempt(value => value + 1);
  }, []);
  return (
    <>
      <DashboardStateCard loading={loading} error={error} onRetry={retry} />
      {!loading && !error && data ? (
        <>
          {data.note ? <Text style={styles.note}>{data.note}</Text> : null}
          {data.fees ? (
            <FeeCards data={data.fees} />
          ) : !data.records.length ? (
            <Text style={styles.text}>{data.empty}</Text>
          ) : (
            data.records.map(record => (
              <SectionCard key={record.id} title={record.title}>
                {record.lines.map((line, index) => (
                  <Text key={`${index}-${line}`} style={styles.text}>
                    {line}
                  </Text>
                ))}
              </SectionCard>
            ))
          )}
        </>
      ) : null}
    </>
  );
}
const styles = StyleSheet.create({
  serviceSection: { marginTop: spacing.sm, marginBottom: spacing.md },
  actionList: { gap: spacing.sm },
  footerActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  selectorHint: { ...typography.small, color: colors.muted, marginBottom: spacing.sm },
  childContext: { ...typography.small, color: colors.ink, marginTop: spacing.xs },
  text: { ...typography.body, color: colors.ink },
  note: { ...typography.small, color: colors.muted, marginBottom: spacing.lg },
});
