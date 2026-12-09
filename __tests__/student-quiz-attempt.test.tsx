import React from 'react';
import Renderer, {act} from 'react-test-renderer';
import StudentQuizAttemptScreen from '../src/screens/student/StudentQuizAttemptScreen';
import {ApiError} from '../src/services/api/apiClient';
import {academicEvidenceService} from '../src/services/student/academicEvidenceService';
import type {QuizAttempt} from '../src/services/student/academicEvidenceService';
import type {AssignedRead} from '../src/services/student/workspaceService';

let mockUser: {id: string; role: string} | null = {id: 'student-a', role: 'student'};
let mockToken: string | null = 'token-a';
jest.mock('../src/context/AuthContext', () => ({useAuth: () => ({user: mockUser, accessToken: mockToken})}));
jest.mock('../src/services/student/academicEvidenceService', () => ({
  academicEvidenceService: {startQuiz: jest.fn(), currentQuiz: jest.fn(), saveQuizAnswers: jest.fn(), submitQuiz: jest.fn()},
}));
const service = jest.mocked(academicEvidenceService);
const quiz: AssignedRead = {id: 'quiz-1', type: 'quiz', title: 'Fractions', instructions: 'Show your work.', publishedRevision: 3,
  dueAt: null, availableFrom: '2026-12-01', availableUntil: '2026-12-20', attemptLimit: 2, timeLimitMinutes: 20};
const active = (revision = 1, answers: QuizAttempt['answers'] = []): QuizAttempt => ({
  attemptId: 'attempt-1', quizId: quiz.id, publishedRevision: 3, audienceEntitlementId: 'entitlement-1', attemptNumber: 1,
  status: 'active', revision, startedAt: new Date(Date.now() - 60_000).toISOString(), expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
  submittedAt: null, questions: [
    {questionId: 'choice', type: 'multiple_choice', text: 'Choose a fraction.', options: [{optionId: 'a', text: '1/2'}, {optionId: 'b', text: '1/3'}]},
    {questionId: 'truth', type: 'true_false', text: 'A half is greater than a third.', options: []},
    {questionId: 'explain', type: 'short_answer', text: 'Explain why.', options: []},
  ], answers, releasedReview: null,
});
let tree: Renderer.ReactTestRenderer;
const route = {params: {quiz}} as any;
async function mount(screenRoute = route) { await act(async () => {tree = Renderer.create(<StudentQuizAttemptScreen route={screenRoute} navigation={{} as any} />);}); }
function text() { return tree.root.findAll(node => String(node.type) === 'Text').map(node => node.children.join('')).join(' '); }
async function press(label: string) {
  const target = tree.root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0];
  expect(target).toBeDefined();
  await act(async () => {target.props.onPress(); await Promise.resolve();});
}
beforeEach(() => {
  jest.clearAllMocks(); mockUser = {id: 'student-a', role: 'student'}; mockToken = 'token-a';
  service.currentQuiz.mockRejectedValue(new ApiError(404, 'Unavailable'));
  service.startQuiz.mockResolvedValue(active());
  service.saveQuizAnswers.mockImplementation(async (_token, _quizId, _attemptId, revision, answers) => active(revision + 1, answers));
  service.submitQuiz.mockImplementation(async (_token, _quizId, _attemptId, revision, answers) => ({...active(revision + 1, answers),
    status: 'feedback_released', submittedAt: new Date().toISOString(), releasedReview: {reviewRevision: 1, feedback: 'Good work.', totalScore: 2, maxScore: 3, releasedAt: new Date().toISOString()}}));
});
afterEach(async () => {if (tree) await act(async () => tree.unmount()); jest.useRealTimers();});

test('Student starts a published quiz and displays safe questions without grading keys', async () => {
  await mount(); expect(text()).toContain('Fractions');
  await press('Start or resume quiz');
  expect(service.startQuiz).toHaveBeenCalledWith('token-a', 'quiz-1', expect.stringMatching(/^quiz_start_/));
  expect(text()).toContain('Choose a fraction.');
  expect(text()).toContain('Informational time remaining');
  expect(text()).not.toContain('correctOptionIds');
  expect(text()).not.toContain('objectiveScore');
});

test('answer edits remain local until confirmed, then reconnect restores server revision', async () => {
  service.currentQuiz.mockResolvedValueOnce(active()).mockResolvedValueOnce(active(2, [
    {questionId: 'choice', optionIds: ['b']}, {questionId: 'truth', optionIds: [], booleanAnswer: true}, {questionId: 'explain', optionIds: [], textAnswer: ''},
  ]));
  await mount(); await press('1/3');
  expect(text()).toContain('Unsaved local edits');
  expect(service.saveQuizAnswers).not.toHaveBeenCalled();
  await press('Save answers');
  expect(service.saveQuizAnswers).toHaveBeenCalledWith('token-a', 'quiz-1', 'attempt-1', 1, expect.arrayContaining([
    {questionId: 'choice', optionIds: ['b']},
  ]), expect.stringMatching(/^quiz_save_/));
  expect(text()).toContain('Answers saved and confirmed');
  await press('Refresh server status');
  expect(service.currentQuiz).toHaveBeenCalledTimes(2);
  expect(text()).toContain('Confirmed server revision 2');
});

test('uncertain save retries reuse the same operation ID and payload', async () => {
  service.saveQuizAnswers.mockRejectedValueOnce(new Error('Network down')).mockResolvedValueOnce(active(2, [
    {questionId: 'choice', optionIds: ['b']}, {questionId: 'truth', optionIds: []}, {questionId: 'explain', optionIds: [], textAnswer: ''},
  ]));
  await mount(); await press('Start or resume quiz'); await press('1/3'); await press('Save answers');
  expect(text()).toContain('Unsaved local edits');
  await press('Retry save');
  const first = service.saveQuizAnswers.mock.calls[0]; const retry = service.saveQuizAnswers.mock.calls[1];
  expect(retry[5]).toBe(first[5]); expect(retry[4]).toEqual(first[4]);
  expect(text()).toContain('Answers saved and confirmed');
});

test('revision conflict refreshes authority and requires intentional reload before saving', async () => {
  service.saveQuizAnswers.mockRejectedValueOnce(new ApiError(409, 'Conflict'));
  service.currentQuiz.mockResolvedValueOnce(active()).mockResolvedValueOnce(active(2, []));
  await mount(); await press('1/3'); await press('Save answers');
  expect(text()).toContain('The attempt changed. Your unsaved edits are preserved');
  expect(text()).toContain('Unsaved local edits');
  expect(tree.root.findAll(node => node.props.accessibilityLabel === 'Retry save' && node.props.disabled === true)).toHaveLength(1);
  await press('Reload saved answers');
  expect(text()).toContain('All displayed answers match the last server-confirmed save.');
});

test('submission requires confirmation and shows only released feedback', async () => {
  await mount(); await press('Start or resume quiz'); await press('1/2');
  await press('Next question'); await press('False');
  await press('Next question');
  const input = tree.root.findByProps({accessibilityLabel: 'Answer 3'});
  await act(async () => input.props.onChangeText('A half is larger than a third.'));
  await press('Review and submit');
  expect(text()).toContain('Confirm submission');
  await press('Confirm submission');
  expect(service.submitQuiz).toHaveBeenCalledWith('token-a', 'quiz-1', 'attempt-1', 1, expect.any(Array), expect.stringMatching(/^quiz_submit_/));
  expect(text()).toContain('Submission confirmed by the school server.');
  expect(text()).toContain('Released score: 2/3'); expect(text()).toContain('Good work.');
});

test('submitted status without release does not show score and no longer exposes answer controls', async () => {
  service.currentQuiz.mockResolvedValueOnce({...active(4), status: 'submitted', submittedAt: new Date().toISOString()});
  await mount();
  expect(text()).toContain('Submitted — awaiting review');
  expect(text()).toContain('not available until released');
  expect(tree.root.findAll(node => node.props.accessibilityLabel === 'Review and submit')).toHaveLength(0);
});

test('duplicate Start taps share one in-flight mutation', async () => {
  let release!: (value: QuizAttempt) => void;
  service.startQuiz.mockImplementationOnce(() => new Promise(resolve => {release = resolve;}));
  await mount();
  const startButton = tree.root.findByProps({accessibilityLabel: 'Start or resume quiz'});
  await act(async () => {
    const first = startButton.props.onPress();
    const duplicate = startButton.props.onPress();
    release(active());
    await Promise.all([first, duplicate]);
  });
  expect(service.startQuiz).toHaveBeenCalledTimes(1);
});

test('expired active attempt requests server permission and replaces prior answers with a new attempt', async () => {
  jest.useFakeTimers();
  const expiresSoon = {...active(), expiresAt: new Date(Date.now() + 500).toISOString()};
  service.currentQuiz.mockResolvedValueOnce(expiresSoon);
  const next = {...active(), attemptId: 'attempt-2', attemptNumber: 2, answers: []};
  service.startQuiz.mockResolvedValueOnce(next);
  await mount();
  await press('1/3');
  await act(async () => {jest.advanceTimersByTime(1000);});
  expect(text()).toContain('Your answers are no longer editable');
  expect(tree.root.findByProps({accessibilityLabel: 'Selected: 1/3'}).props.disabled).toBe(true);
  await press('Request next permitted attempt');
  expect(service.startQuiz).toHaveBeenCalledTimes(1);
  expect(text()).toContain('Attempt 2');
  expect(text()).not.toContain('Selected: 1/3');
  expect(text()).not.toContain('Unsaved local edits');
  expect(text()).toContain('Previous unsaved answers were not carried forward.');
});

test('server keeps the same attempt when the device clock is ahead and local edits remain intact', async () => {
  jest.useFakeTimers();
  const expiresSoon = {...active(), expiresAt: new Date(Date.now() + 500).toISOString()};
  service.currentQuiz.mockResolvedValueOnce(expiresSoon);
  service.startQuiz.mockResolvedValueOnce({...expiresSoon, expiresAt: new Date(Date.now() + 60_000).toISOString()});
  await mount();
  await press('1/3');
  await act(async () => {jest.advanceTimersByTime(1000);});
  await press('Request next permitted attempt');
  expect(text()).toContain('Attempt 1');
  expect(text()).toContain('Selected: 1/3');
  expect(text()).toContain('Unsaved local edits');
  expect(text()).toContain('The server kept the current attempt. It did not create another attempt.');
});

test('expired attempt with exhausted attempt limit still asks server and reports its denial', async () => {
  const expired = {...active(), expiresAt: new Date(Date.now() - 1000).toISOString()};
  service.currentQuiz.mockResolvedValueOnce(expired).mockResolvedValueOnce(expired);
  service.startQuiz.mockRejectedValueOnce(new ApiError(409, 'Attempt limit reached'));
  await mount({params: {quiz: {...quiz, attemptLimit: 1}}} as any);
  expect(tree.root.findByProps({accessibilityLabel: 'Request next permitted attempt'})).toBeDefined();
  await press('Request next permitted attempt');
  expect(text()).toContain('The school server did not permit another attempt. The attempt limit or quiz schedule may prevent it.');
  expect(text()).toContain('Attempt 1');
  expect(text()).not.toContain('Attempt 2');
});

test('server-unavailable next-attempt response conceals the old attempt safely', async () => {
  const expired = {...active(), expiresAt: new Date(Date.now() - 1000).toISOString()};
  service.currentQuiz.mockResolvedValueOnce(expired);
  service.startQuiz.mockRejectedValueOnce(new ApiError(404, 'Unavailable'));
  await mount();
  await press('Request next permitted attempt');
  expect(text()).toContain('This quiz or attempt is no longer available. Refresh your assigned quizzes.');
  expect(text()).not.toContain('Attempt 1');
  expect(text()).not.toContain('Choose a fraction.');
});

test('duplicate next-attempt taps share one in-flight server request', async () => {
  const expired = {...active(), expiresAt: new Date(Date.now() - 1000).toISOString()};
  service.currentQuiz.mockResolvedValueOnce(expired);
  let release!: (value: QuizAttempt) => void;
  const next = {...active(), attemptId: 'attempt-2', attemptNumber: 2, answers: []};
  service.startQuiz.mockImplementationOnce(() => new Promise(resolve => {release = resolve;}));
  await mount();
  const button = tree.root.findByProps({accessibilityLabel: 'Request next permitted attempt'});
  await act(async () => {
    const first = button.props.onPress();
    const duplicate = button.props.onPress();
    release(next);
    await Promise.all([first, duplicate]);
  });
  expect(service.startQuiz).toHaveBeenCalledTimes(1);
  expect(text()).toContain('Attempt 2');
});

test('account switching ignores a late response from the previous Student', async () => {
  let releaseOld!: (value: QuizAttempt) => void;
  service.currentQuiz.mockImplementation((token: string) => token === 'token-a'
    ? new Promise(resolve => {releaseOld = resolve;})
    : Promise.reject(new ApiError(404, 'Unavailable')));
  await mount();
  mockUser = {id: 'student-b', role: 'student'}; mockToken = 'token-b';
  await act(async () => {tree.update(<StudentQuizAttemptScreen route={route} navigation={{} as any} />); await Promise.resolve();});
  const oldAttempt = {...active(), questions: [{questionId: 'private', type: 'short_answer' as const, text: 'STALE OLD STUDENT ANSWER', options: []}]};
  await act(async () => {releaseOld(oldAttempt); await Promise.resolve();});
  expect(service.currentQuiz).toHaveBeenCalledWith('token-b', 'quiz-1');
  expect(text()).not.toContain('STALE OLD STUDENT ANSWER');
});

test('unavailable server start does not show a fake attempt', async () => {
  service.startQuiz.mockRejectedValueOnce(new ApiError(503, 'Unavailable'));
  await mount(); await press('Start or resume quiz');
  expect(text()).toContain('The school server could not be reached');
  expect(text()).not.toContain('Attempt 1');
  expect(text()).not.toContain('Submission confirmed');
});
