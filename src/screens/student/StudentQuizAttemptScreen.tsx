import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {AppState, StyleSheet, Text, TextInput, View} from 'react-native';


import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import {ApiError} from '../../services/api/apiClient';
import {academicEvidenceService as service, type QuizAnswer, type QuizAttempt} from '../../services/student/academicEvidenceService';
import type {StudentStackParamList} from '../../navigation/StudentNavigator';
import {useAuth} from '../../context/AuthContext';
import {Button, DashboardShell, DashboardStateCard, SectionCard} from '../../components/hiraDashboard';
import {colors, spacing, typography} from '../../theme/hiraDashboard';

type Props = NativeStackScreenProps<StudentStackParamList, 'StudentQuizAttempt'>;
type FormAnswer = {optionIds: string[]; booleanAnswer?: boolean; textAnswer?: string};
type FormState = Record<string, FormAnswer>;
const makeOperationId = (prefix: string) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
const safeError = (error: unknown) => error instanceof ApiError && error.status === 401
  ? 'Session unavailable. Sign in again.'
  : error instanceof ApiError && error.status === 403
    ? 'This quiz action is not permitted.'
    : error instanceof ApiError && error.status === 404
      ? 'This quiz or attempt is no longer available. Refresh your assigned quizzes.'
      : error instanceof ApiError && error.status === 409
        ? 'The attempt changed or is no longer available. Review the current server version before continuing.'
        : 'The school server could not be reached. Your confirmed answers remain saved; retry when connected.';

function formFromAttempt(attempt: QuizAttempt): FormState {
  const saved = new Map(attempt.answers.map(answer => [answer.questionId, answer]));
  return Object.fromEntries(attempt.questions.map(question => {
    const answer = saved.get(question.questionId);
    return [question.questionId, {
      optionIds: answer?.optionIds ?? [],
      ...(answer?.booleanAnswer === undefined ? {} : {booleanAnswer: answer.booleanAnswer}),
      ...(question.type === 'short_answer' ? {textAnswer: answer?.textAnswer ?? ''} : {}),
    }];
  }));
}
function payloadFromAttempt(attempt: QuizAttempt, form: FormState): QuizAnswer[] {
  return attempt.questions.map(question => {
    const value = form[question.questionId] ?? {optionIds: []};
    if (question.type === 'multiple_choice') return {questionId: question.questionId, optionIds: [...value.optionIds].sort()};
    if (question.type === 'true_false') return {questionId: question.questionId, optionIds: [], ...(value.booleanAnswer === undefined ? {} : {booleanAnswer: value.booleanAnswer})};
    return {questionId: question.questionId, optionIds: [], textAnswer: value.textAnswer ?? ''};
  });
}
function answered(question: QuizAttempt['questions'][number], value: FormAnswer | undefined) {
  if (!value) return false;
  if (question.type === 'multiple_choice') return value.optionIds.length > 0;
  if (question.type === 'true_false') return value.booleanAnswer !== undefined;
  return !!value.textAnswer?.trim();
}

export default function StudentQuizAttemptScreen({route}: Props) {
  const {user, accessToken} = useAuth();
  if (!user || !accessToken || user.role !== 'student') return null;
  return <QuizAttemptWorkspace key={`${user.id}:${accessToken}`} token={accessToken} quiz={route.params.quiz} />;
}

function QuizAttemptWorkspace({token, quiz}: {token: string; quiz: Props['route']['params']['quiz']}) {
  const [attempt, setAttempt] = useState<QuizAttempt | null>(null);
  const attemptRef = useRef<QuizAttempt | null>(null);
  attemptRef.current = attempt;
  const [form, setForm] = useState<FormState>({});
  const formRef = useRef(form); formRef.current = form;
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [conflicted, setConflicted] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [submitUncertain, setSubmitUncertain] = useState(false);
  const [concealed, setConcealed] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [now, setNow] = useState(Date.now());
  const requestSequence = useRef(0);
  const startOperation = useRef<string | undefined>(undefined);
  const pendingSave = useRef<{fingerprint: string; id: string} | null>(null);
  const pendingSubmit = useRef<{fingerprint: string; id: string; answers: QuizAnswer[]; revision: number} | null>(null);
  const [questionIndex, setQuestionIndex] = useState(0);

  const loadCurrent = useCallback(async (replaceLocal: boolean) => {
    const sequence = ++requestSequence.current;
    setLoading(true); setError(null);
    try {
      const current = await service.currentQuiz(token, quiz.id);
      if (sequence !== requestSequence.current) return;
      const previous = attemptRef.current;
      const localDraft = previous ? payloadFromAttempt(previous, formRef.current) : [];
      const previouslyConfirmed = previous ? payloadFromAttempt(previous, formFromAttempt(previous)) : [];
      const localDirty = previous !== null && JSON.stringify(localDraft) !== JSON.stringify(previouslyConfirmed);
      setAttempt(current);
      if (replaceLocal || !previous || !localDirty) setForm(formFromAttempt(current));
      if (localDirty && previous && current.revision !== previous.revision) {
        setConflicted(true);
        setError('The attempt changed. Your unsaved edits are preserved; reload the saved answers before continuing.');
      }
      setConcealed(false);
      setConflicted(false); setSubmitUncertain(false); pendingSubmit.current = null;
      setNotice('Current server state loaded.');
      if (localDirty && previous && current.revision !== previous.revision) setConflicted(true);
    } catch (failure) {
      if (sequence !== requestSequence.current) return;
      if (failure instanceof ApiError && failure.status === 404) {
        if (attemptRef.current) {setForm({}); setConcealed(true); setError(safeError(failure));}
        setAttempt(null);
        if (replaceLocal || !attemptRef.current) setForm({});
        if (!attemptRef.current) setError(null);
      } else setError(safeError(failure));
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  }, [token, quiz.id]);

  useEffect(() => {
    loadCurrent(false).catch(() => undefined);
    return () => {requestSequence.current += 1;};
  }, [loadCurrent, refreshVersion]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') setRefreshVersion(value => value + 1);
    });
    return () => {clearInterval(timer); subscription.remove();};
  }, []);

  const runBusy = async (action: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try { await action(); } finally {busyRef.current = false; setBusy(false);}
  };

  const startOrResume = (requestNextAfterExpiry = false) => runBusy(async () => {
    setError(null); setNotice(null);
    startOperation.current ??= makeOperationId('quiz_start');
    try {
      const current = await service.startQuiz(token, quiz.id, startOperation.current);
      startOperation.current = undefined;
      const previous = attemptRef.current;
      if (previous?.attemptId === current.attemptId) {
        const localAnswers = payloadFromAttempt(previous, formRef.current);
        const previousConfirmedAnswers = payloadFromAttempt(previous, formFromAttempt(previous));
        const localDirty = JSON.stringify(localAnswers) !== JSON.stringify(previousConfirmedAnswers);
        const revisionChanged = current.revision !== previous.revision;
        setAttempt(current);
        if (!localDirty) setForm(formFromAttempt(current));
        if (revisionChanged && localDirty) {
          pendingSave.current = null; pendingSubmit.current = null;
          setSubmitUncertain(false); setConfirmSubmit(false); setConflicted(true);
          setNotice('The server kept the current attempt. Its revision changed; your unsaved answers are preserved.');
        } else {
          if (revisionChanged) {
            pendingSave.current = null; pendingSubmit.current = null;
            setSubmitUncertain(false); setConfirmSubmit(false); setConflicted(false);
          }
          setNotice(requestNextAfterExpiry
            ? 'The server kept the current attempt. It did not create another attempt.'
            : 'Attempt is ready. Server time and rules remain authoritative.');
        }
      } else {
        pendingSave.current = null; pendingSubmit.current = null;
        setSubmitUncertain(false); setConfirmSubmit(false);
        setConcealed(false); setAttempt(current); setForm(formFromAttempt(current)); setQuestionIndex(0); setConflicted(false);
        setNotice('A new attempt is ready. Previous unsaved answers were not carried forward.');
      }
    } catch (failure) {
      setError(requestNextAfterExpiry && failure instanceof ApiError && failure.status === 409
        ? 'The school server did not permit another attempt. The attempt limit or quiz schedule may prevent it.'
        : safeError(failure));
      if (failure instanceof ApiError && failure.status === 404) {setAttempt(null); setForm({}); setConcealed(true);}
      if (failure instanceof ApiError && failure.status === 409) {
        await loadCurrent(false);
        if (requestNextAfterExpiry) {
          setNotice(null);
          setError('The school server did not permit another attempt. The attempt limit or quiz schedule may prevent it.');
        }
      }
    }
  });

  const remaining = attempt?.expiresAt ? Math.max(0, new Date(attempt.expiresAt).getTime() - now) : null;
  const expiredActive = attempt?.status === 'active' && remaining === 0;

  const updateAnswer = (questionId: string, value: FormAnswer) => {
    if (!attempt || attempt.status !== 'active' || expiredActive) return;
    setNotice(null); setError(null);
    setForm(current => ({...current, [questionId]: value}));
  };

  const payload = useMemo(() => attempt ? payloadFromAttempt(attempt, form) : [], [attempt, form]);
  const confirmedPayload = useMemo(() => attempt ? payloadFromAttempt(attempt, formFromAttempt(attempt)) : [], [attempt]);
  const fingerprint = JSON.stringify(payload);
  const dirty = !!attempt && fingerprint !== JSON.stringify(confirmedPayload);
  const complete = !!attempt && attempt.questions.every(question => answered(question, form[question.questionId]));

  const saveAnswers = () => runBusy(async () => {
    if (!attempt || attempt.status !== 'active' || expiredActive || !dirty || conflicted || submitUncertain) return;
    const stable = pendingSave.current?.fingerprint === fingerprint ? pendingSave.current : {fingerprint, id: makeOperationId('quiz_save')};
    pendingSave.current = stable;
    setError(null); setNotice('Saving answers…');
    try {
      const saved = await service.saveQuizAnswers(token, quiz.id, attempt.attemptId, attempt.revision, payload, stable.id);
      pendingSave.current = null; setAttempt(saved); setForm(formFromAttempt(saved)); setConflicted(false);
      setNotice('Answers saved and confirmed by the school server.');
    } catch (failure) {
      setError(safeError(failure)); setNotice(null);
      if (failure instanceof ApiError && failure.status === 409) {
        await loadCurrent(false); setConflicted(true);
        setError('The attempt changed. Your unsaved edits are preserved; reload the saved answers before continuing.');
      }
    }
  });

  const submitAnswers = () => runBusy(async () => {
    if (!attempt || attempt.status !== 'active' || expiredActive || !complete || conflicted) return;
    const currentFingerprint = JSON.stringify(payload);
    const pending = pendingSubmit.current?.fingerprint === currentFingerprint && pendingSubmit.current.revision === attempt.revision
      ? pendingSubmit.current
      : {fingerprint: currentFingerprint, id: makeOperationId('quiz_submit'), answers: payload, revision: attempt.revision};
    pendingSubmit.current = pending; setError(null); setNotice('Submitting to the school server…');
    try {
      const submitted = await service.submitQuiz(token, quiz.id, attempt.attemptId, pending.revision, pending.answers, pending.id);
      pendingSubmit.current = null; setAttempt(submitted); setForm(formFromAttempt(submitted)); setSubmitUncertain(false); setConfirmSubmit(false);
      setNotice('Submission confirmed by the school server.');
    } catch (failure) {
      setNotice(null); setError(safeError(failure));
      if (failure instanceof ApiError && failure.status === 409) {
        pendingSubmit.current = null; await loadCurrent(false); setConflicted(true);
        setError('The attempt changed. Your unsaved edits are preserved; reload the saved answers before continuing.');
      } else setSubmitUncertain(true);
    }
  });

  const currentQuestion = attempt?.questions[questionIndex];
  const currentAnswer = currentQuestion ? form[currentQuestion.questionId] ?? {optionIds: []} : undefined;
  const terminal = !!attempt && attempt.status !== 'active';
  const canStartAnother = !!attempt && terminal && attempt.attemptNumber < (quiz.attemptLimit ?? attempt.attemptNumber);

  return (
    <DashboardShell>
      {!concealed ? <SectionCard title={quiz.title}>
        <Text style={styles.copy}>{quiz.instructions}</Text>
        <Text style={styles.copy}>Available {quiz.availableFrom ?? 'as scheduled'} – {quiz.availableUntil ?? 'as scheduled'}</Text>
        <Text style={styles.copy}>{quiz.timeLimitMinutes ? `${quiz.timeLimitMinutes} minute time limit` : 'No time limit'} · Up to {quiz.attemptLimit ?? 'school-configured'} attempts</Text>
      </SectionCard> : null}
      <DashboardStateCard loading={loading} error={error} onRetry={async () => {setRefreshVersion(value => value + 1);}} />
      {!loading && !error && !attempt ? (
        <SectionCard title="Quiz attempt" localizeTitle>
          <Text style={styles.copy}>No current attempt is available. Start or resume using the school server.</Text>
          <Button title="Start or resume quiz" onPress={startOrResume} disabled={busy} />
        </SectionCard>
      ) : null}
      {attempt ? (
        <>
          <SectionCard title="Attempt status">
            <Text style={styles.copy}>Attempt {attempt.attemptNumber} · {statusLabel(attempt.status)}</Text>
            <Text style={styles.copy}>Confirmed server revision {attempt.revision}</Text>
            {remaining !== null ? <Text accessibilityLabel="Informational timer" style={styles.copy}>
              Informational time remaining: {formatDuration(remaining)}. The server decides whether saving or submission is allowed.
            </Text> : null}
            <Button title="Refresh server status" variant="secondary" onPress={() => {setRefreshVersion(value => value + 1);}} disabled={busy} />
          </SectionCard>
          {attempt.status === 'active' && currentQuestion ? (
            <SectionCard title={`Question ${questionIndex + 1} of ${attempt.questions.length}`}>
              <Text style={styles.question}>{currentQuestion.text}</Text>
              {currentQuestion.type === 'multiple_choice' ? currentQuestion.options.map(option => {
                const selected = currentAnswer?.optionIds.includes(option.optionId) ?? false;
                return <Button key={option.optionId} title={`${selected ? 'Selected: ' : ''}${option.text}`}
                  variant={selected ? 'primary' : 'secondary'} disabled={busy || submitUncertain || expiredActive}
                  onPress={() => updateAnswer(currentQuestion.questionId, {optionIds: selected
                    ? currentAnswer!.optionIds.filter(value => value !== option.optionId)
                    : [...(currentAnswer?.optionIds ?? []), option.optionId]})} />;
              }) : null}
              {currentQuestion.type === 'true_false' ? (
                <View style={styles.row}>
                  {[true, false].map(value => <Button key={String(value)} title={value ? 'True' : 'False'}
                    variant={currentAnswer?.booleanAnswer === value ? 'primary' : 'secondary'} disabled={busy || submitUncertain || expiredActive}
                    onPress={() => updateAnswer(currentQuestion.questionId, {optionIds: [], booleanAnswer: value})} />)}
                </View>
              ) : null}
              {currentQuestion.type === 'short_answer' ? (
                <TextInput accessibilityLabel={`Answer ${questionIndex + 1}`} value={currentAnswer?.textAnswer ?? ''}
                  onChangeText={textAnswer => updateAnswer(currentQuestion.questionId, {optionIds: [], textAnswer})}
                  editable={!busy && !submitUncertain && !expiredActive} multiline maxLength={8000} style={styles.input}
                  placeholder="Write your answer" placeholderTextColor={colors.muted} />
              ) : null}
              <View style={styles.row}>
                <Button title="Previous question" variant="secondary" onPress={() => setQuestionIndex(index => Math.max(0, index - 1))} disabled={questionIndex === 0 || busy || expiredActive} />
                <Button title="Next question" variant="secondary" onPress={() => setQuestionIndex(index => Math.min(attempt.questions.length - 1, index + 1))} disabled={questionIndex === attempt.questions.length - 1 || busy || expiredActive} />
              </View>
              <View style={styles.questionList}>
                {attempt.questions.map((question, index) => (
                  <Button key={question.questionId} title={`${index + 1} · ${answered(question, form[question.questionId]) ? 'Answered' : 'Unanswered'}`}
                    variant={questionIndex === index ? 'primary' : 'secondary'} onPress={() => setQuestionIndex(index)} disabled={busy || expiredActive} />
                ))}
              </View>
              <Text accessibilityLiveRegion="polite" style={styles.copy}>{dirty ? 'Unsaved local edits' : 'All displayed answers match the last server-confirmed save.'}</Text>
              {expiredActive ? <Text style={styles.copy}>This attempt has reached its displayed time limit. The school server decides whether another attempt is allowed.</Text> : null}
              {notice ? <Text accessibilityLiveRegion="polite" style={styles.copy}>{notice}</Text> : null}
              <Button title={pendingSave.current?.fingerprint === fingerprint ? 'Retry save' : 'Save answers'} variant="secondary"
                onPress={saveAnswers} disabled={busy || !dirty || conflicted || submitUncertain || expiredActive} />
              {submitUncertain ? <Text style={styles.copy}>Submission may have reached the server. Retry with the same operation or refresh before editing.</Text> : null}
              {submitUncertain ? <Button title="Retry submission" onPress={submitAnswers} disabled={busy} /> : null}
              {!submitUncertain ? (confirmSubmit ? (
                <>
                  <Text style={styles.copy}>Submit these answers now? The server will enforce the current deadline and revision.</Text>
                  <Button title="Confirm submission" onPress={submitAnswers} disabled={busy || !complete || conflicted || expiredActive} />
                  <Button title="Cancel submission" variant="secondary" onPress={() => setConfirmSubmit(false)} disabled={busy} />
                </>
              ) : <Button title="Review and submit" onPress={() => setConfirmSubmit(true)} disabled={busy || !complete || conflicted || expiredActive} />) : null}
              {conflicted ? <Button title="Reload saved answers" variant="secondary" onPress={() => {setForm(formFromAttempt(attempt)); pendingSave.current = null; setConflicted(false); setError(null); setNotice('Server-confirmed answers reloaded.');}} disabled={busy} /> : null}
            </SectionCard>
          ) : null}
          {terminal ? (
            <SectionCard title="Submission result">
              <Text style={styles.copy}>{statusLabel(attempt.status)}</Text>
              {attempt.releasedReview ? (
                <>
                  {attempt.releasedReview.totalScore !== null ? <Text style={styles.copy}>Released score: {attempt.releasedReview.totalScore}/{attempt.releasedReview.maxScore ?? '—'}</Text> : null}
                  {attempt.releasedReview.feedback ? <Text style={styles.copy}>Released feedback: {attempt.releasedReview.feedback}</Text> : null}
                </>
              ) : <Text style={styles.copy}>Score and Teacher feedback are not available until released by the school.</Text>}
              {notice ? <Text accessibilityLiveRegion="polite" style={styles.copy}>{notice}</Text> : null}
              {canStartAnother ? <Button title="Start next permitted attempt" onPress={startOrResume} disabled={busy} /> : null}
            </SectionCard>
          ) : null}
          {expiredActive ? (
            <SectionCard title="Attempt time limit reached">
              <Text style={styles.copy}>Your answers are no longer editable. Ask the school server whether another attempt is permitted.</Text>
              <Button title="Request next permitted attempt" onPress={() => startOrResume(true)} disabled={busy} />
            </SectionCard>
          ) : null}
        </>
      ) : null}
    </DashboardShell>
  );
}

function statusLabel(status: QuizAttempt['status']) {
  switch (status) {
    case 'active': return 'In progress';
    case 'submitted': return 'Submitted — awaiting review';
    case 'under_review': return 'Under Teacher review';
    case 'reviewed': return 'Reviewed — feedback not released';
    case 'feedback_released': return 'Feedback released';
  }
}
function formatDuration(milliseconds: number) {
  const totalSeconds = Math.ceil(milliseconds / 1000);
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`;
}
const styles = StyleSheet.create({
  copy: {...typography.body, color: colors.ink, marginBottom: spacing.sm},
  question: {...typography.h3, color: colors.ink, marginBottom: spacing.md},
  row: {flexDirection: 'row', gap: spacing.sm, marginVertical: spacing.sm},
  questionList: {gap: spacing.xs, marginVertical: spacing.md},
  input: {...typography.body, color: colors.ink, minHeight: 110, borderColor: colors.border, borderWidth: 1,
    borderRadius: 10, padding: spacing.md, textAlignVertical: 'top', marginBottom: spacing.md},
});
