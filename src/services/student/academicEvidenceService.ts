import {apiClient} from '../api/apiClient';

export type QuizQuestion = Readonly<{
  questionId: string;
  type: 'multiple_choice' | 'true_false' | 'short_answer';
  text: string;
  options: ReadonlyArray<{optionId: string; text: string}>;
}>;
export type QuizAnswer = Readonly<{
  questionId: string;
  optionIds: string[];
  booleanAnswer?: boolean;
  textAnswer?: string;
}>;
export type QuizAttempt = Readonly<{
  attemptId: string;
  quizId: string;
  publishedRevision: number;
  audienceEntitlementId: string;
  attemptNumber: number;
  status: 'active' | 'submitted' | 'under_review' | 'reviewed' | 'feedback_released';
  revision: number;
  startedAt: string;
  expiresAt: string | null;
  submittedAt: string | null;
  questions: ReadonlyArray<QuizQuestion>;
  answers: ReadonlyArray<QuizAnswer>;
  releasedReview: null | Readonly<{reviewRevision: number; feedback: string; totalScore: number | null; maxScore: number | null; releasedAt: string | null}>;
}>;

const request = async <T>(token: string, path: string, method: 'GET' | 'POST' = 'GET', body?: unknown) =>
  (await apiClient.request<{success: boolean; data: T}>(`/student/evidence${path}`, {token, method,
    ...(body === undefined ? {} : {body})})).data;
export const academicEvidenceService = {
  submitHomework: (token: string, homeworkId: string, content: string, clientOperationId: string) =>
    request(token, `/homework/${encodeURIComponent(homeworkId)}/submit`, 'POST', {content, clientOperationId}),
  homework: (token: string, homeworkId: string) => request(token, `/homework/${encodeURIComponent(homeworkId)}`),
  startQuiz: (token: string, quizId: string, clientOperationId: string) =>
    request<QuizAttempt>(token, `/quiz/${encodeURIComponent(quizId)}/attempts/start`, 'POST', {clientOperationId}),
  currentQuiz: (token: string, quizId: string) => request<QuizAttempt>(token, `/quiz/${encodeURIComponent(quizId)}/attempts/current`),
  saveQuizAnswers: (token: string, quizId: string, attemptId: string, revision: number, answers: ReadonlyArray<QuizAnswer>, clientOperationId: string) =>
    request<QuizAttempt>(token, `/quiz/${encodeURIComponent(quizId)}/attempts/${encodeURIComponent(attemptId)}/answers`, 'POST',
      {revision, answers, clientOperationId}),
  submitQuiz: (token: string, quizId: string, attemptId: string, revision: number, answers: ReadonlyArray<QuizAnswer>, clientOperationId: string) =>
    request<QuizAttempt>(token, `/quiz/${encodeURIComponent(quizId)}/attempts/${encodeURIComponent(attemptId)}/submit`, 'POST',
      {revision, answers, clientOperationId}),
};
