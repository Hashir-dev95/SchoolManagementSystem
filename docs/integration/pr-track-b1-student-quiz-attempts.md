# TRACK-B1 — Student Quiz Attempts

## Status

Implementation and focused validation are complete on `feature/track-b1-student-quiz-attempts`. No files are staged, committed, pushed or merged.

## Baseline and scope

- Starting integration baseline: `3ebf65248f9a16f2dc91a782efd7ed258a7c7400`.
- Feature branch created from that verified baseline; the current feature HEAD remains the baseline commit because this work is uncommitted.
- Track A, its H-FIN-1 changes, the configured database and deferred B2-6B stash were not modified.
- No packages or native dependencies were added. The already-installed React Native CLI/Jest and backend dependencies were used through temporary dependency junctions for validation; those junctions were removed before handoff.

## Functionality delivered

The existing `Quiz`, `QuizAttempt`, `AcademicWorkAudience`, authenticated Student routes and teacher publication/review flow remain canonical. No parallel quiz or attempt authority was introduced.

Student workspace quiz cards now show the server-provided duration and attempt limit and open a typed attempt screen. The screen supports start/resume, safe question display, answer editing, question navigation, explicit save, confirmed-save status, reconnect refresh, retry of an uncertain save using the same operation ID and payload, conflict refresh without discarding local edits, submission confirmation, and released feedback only after the server reports that release. Answers remain in screen memory and are cleared when the authenticated actor/token scope changes. No offline queue, client-authoritative timer, answer-key display or physical-device acceptance is claimed.

The backend adds `POST /api/student/evidence/quiz/:quizId/attempts/:attemptId/answers` with strict `{ answers, revision, clientOperationId }` validation. It binds each answer to the immutable attempt snapshot, validates answer type and option/question IDs, bounds short answers and save receipts, returns authoritative persisted revision/state, rejects conflicting operation reuse, and prevents stale saves or writes to terminal attempts. Writes use the existing transaction, persisted actor/session, Branch, Student, entitlement, Quiz and attempt checks, optimistic revision fencing and idempotency receipt model. Quiz attempt reads and mutations require one current Student enrollment; published audience entitlements remain the source of assignment identity across roster changes, preserving established historical work access and enrollment regression behavior.

The authorized current-enrollment check does not bind a historic audience snapshot to the current enrollment’s class/section. Existing enrollment behavior explicitly preserves already-published work across promotion/withdrawal. Any change to that policy needs a separate product decision and must not be inferred from this UI.

## Validation evidence

Runtime tests were run in native Windows CMD because the sandbox runner first failed during Node startup with `uv_os_get_passwd returned ENOMEM`; that was an environment startup failure, not a test assertion failure.

| Check | Result |
| --- | --- |
| Backend academic/quiz focused group: `academic-evidence.security.test.ts`, `student-academic-read.security.test.ts`, `academic-work.security.test.ts` | 46/46 passed, 0 failed/skipped, exit 0. Final command: `node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\academic-evidence.security.test.ts tests\student-academic-read.security.test.ts tests\academic-work.security.test.ts` from `backend`. |
| Student enrollment regression: `student-enrollment.security.test.ts` | 58/58 passed, 0 failed/skipped, exit 0. Its test setup was narrowed from clearing every globally registered Mongoose model to clearing only its own fixture models; this avoids tripping unrelated protected collection guards and does not weaken assertions. |
| Focused mobile Jest: API service, quiz attempt screen, Student workspace | 3 suites, 23/23 tests passed, exit 0. Command: `node_modules\.bin\jest.cmd --runInBand __tests__/academic-evidence-service.test.ts __tests__/student-quiz-attempt.test.tsx __tests__/student-workspace.test.tsx`. |
| Backend TypeScript | `node_modules\.bin\tsc.cmd --noEmit -p tsconfig.json` from `backend`: exit 0. |
| Scoped mobile TypeScript | Temporary config including all changed mobile implementation/tests, `tsc --noEmit --pretty false -p %TEMP%\track-b1-scoped-tsconfig.json`: exit 0. Temporary config removed after execution. |
| Strict scoped ESLint | `eslint --max-warnings=0` over all changed backend/mobile source and tests: exit 0. |
| Git whitespace | `git diff --check` and explicit trailing-whitespace scan of untracked files: pass. |
| Root TypeScript | A root `tsc --noEmit --pretty false` run before the final enrollment-compatibility correction exited 2 with 89 diagnostics and no diagnostics in the then-current changed paths. The final source was checked with backend TypeScript and the scoped mobile TypeScript commands above. This report does not claim the whole repository typechecks, that the 89 count is current, or that all diagnostics were independently compared to a fresh baseline. |
| Android JavaScript bundle | Metro 0.84.4 Android development bundle completed, exit 0, to `%TEMP%\track-b1.android.bundle`. A temporary Metro config exposed the linked installed dependency directory to Metro; `SCHOOL_APP_DEV_API_ORIGIN` was set only for this build to `http://127.0.0.1:3000`. No app or native configuration was changed. This is bundle validation only, not Gradle, emulator or physical-device validation. |

The enrollment regression’s final 58/58 run includes two-process lifecycle cases and the existing test asserting portal work survives promotion and withdrawal. The quiz-focused tests separately cover answer restoration, stable retry, conflicting replay, concurrent CAS, current enrollment closure, session/role/Student scope, save/submit races and answer-key exclusion.

## Final P2 corrections and acceptance

### Answer-save operation identity

The current feature-branch implementation at `backend/src/services/academic-evidence.service.ts:308-315` fingerprints the attempt ID, published quiz revision, validated expected attempt revision and normalized answers. Receipt lookup remains before the stale-revision CAS, so a retry after a lost response can return its original result without mutating the attempt again. A changed answer payload or changed expected revision with the same operation ID conflicts. For receipts written by the earlier fingerprint format, replay is accepted only when the supplied expected revision is exactly one less than the receipt’s saved business revision; a different revision is rejected. This correction cycle did not need to alter that production implementation; it added direct regression coverage for changed-revision reuse and the bounded legacy replay rule.

### Expired attempt navigation

`src/screens/student/StudentQuizAttemptScreen.tsx:132-181` now offers “Request next permitted attempt” when an `active` attempt reaches its displayed expiry. At that point answer, navigation, save and submit controls are disabled. The timer is only a local fail-closed UI hint: the existing server start operation still decides schedule, expiry, attempt-limit and eligibility. Duplicate taps share the existing in-flight guard and operation ID. A new attempt ID resets the old attempt’s form and operation state. If the server returns the same attempt (for example, because the device clock is ahead), local edits remain; a changed revision is shown as a conflict. HTTP 409 is presented as a server denial, and a concealed/unavailable 404 clears the prior attempt from the screen.

New coverage:

- Backend: `Quiz answer-save legacy receipts replay only for their original expected revision`; the existing replay test also now asserts that changing only the expected revision under the same operation ID returns 409.
- Mobile: `expired active attempt requests server permission and replaces prior answers with a new attempt`; `server keeps the same attempt when the device clock is ahead and local edits remain intact`; `expired attempt with exhausted attempt limit still asks server and reports its denial`; `server-unavailable next-attempt response conceals the old attempt safely`; `duplicate next-attempt taps share one in-flight server request`.

### Fresh validation for this correction

| Check | Result |
| --- | --- |
| Backend academic/quiz regressions: `academic-evidence.security.test.ts`, `student-academic-read.security.test.ts`, `academic-work.security.test.ts` | 47/47 passed, 0 failed/skipped, exit 0. Command from `backend`: `node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\academic-evidence.security.test.ts tests\student-academic-read.security.test.ts tests\academic-work.security.test.ts`. This is one more test than the earlier 46-case result because the legacy receipt case was added. |
| Mobile Jest: API service, quiz attempt screen and Student workspace | 3 suites, 28/28 tests passed, exit 0. Command: `node_modules/.bin/jest.cmd --runInBand __tests__/academic-evidence-service.test.ts __tests__/student-quiz-attempt.test.tsx __tests__/student-workspace.test.tsx`. |
| Backend TypeScript | `node_modules\.bin\tsc.cmd --noEmit -p tsconfig.json` from `backend`: exit 0. |
| Focused backend test-source TypeScript | From `backend`: `node_modules\.bin\tsc.cmd --noEmit --pretty false --ignoreConfig --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --esModuleInterop --skipLibCheck --types node --typeRoots node_modules\@types --rootDir . tests\academic-evidence.security.test.ts tests\student-academic-read.security.test.ts`: exit 0. |
| Scoped mobile TypeScript | `node_modules\.bin\tsc.cmd --noEmit --pretty false -p %TEMP%\track-b1-scoped-tsconfig.json`: exit 0. The temporary config included changed mobile source and the three focused mobile test files with project React Native settings and explicit workspace type roots; it was removed after the check. |
| Strict scoped ESLint | `eslint --max-warnings=0` over all changed backend/mobile implementation and test files: exit 0. |
| Git whitespace | `git diff --check` and explicit trailing-whitespace scan of all untracked paths: exit 0 / no findings. |
| Android JavaScript bundle | Metro 0.84.4 Android development bundle completed, exit 0, output `%TEMP%\track-b1.android.bundle`. A temporary Metro config exposed the linked installed dependency directory; `SCHOOL_APP_DEV_API_ORIGIN=http://127.0.0.1:3000` was scoped to that build. This is not Gradle, emulator or device validation. |

### P3 test-source TypeScript comparison

The three-file strict test-source command adds `tests\student-enrollment.security.test.ts` to the focused command above and exits 1 in the current tree with 20 diagnostics, all in that enrollment test. I compared it to exact baseline `3ebf65248f9a16f2dc91a782efd7ed258a7c7400` by extracting `backend` with `git archive` into a temporary directory and running the same TypeScript 7.0.2 compiler, dependency set and command options without switching branches or editing this worktree. The baseline has 22 diagnostic headers: the same 20 enrollment diagnostics, at corresponding source locations shifted by three lines, plus two `status` literal-widening diagnostics in the academic evidence test (baseline lines 99 and 101) that are absent in the current source after the existing `as const` fixture correction. Thus this feature introduces no new diagnostics in the three-file comparison; the 20 enrollment test diagnostics are inherited and unchanged in substance. The two academic fixture diagnostics were corrected. No unrelated test typing cleanup was made.

The initial sandbox backend test launch failed before loading tests with `uv_os_get_passwd returned ENOMEM`. After restoring the already-installed dependencies through temporary junctions, the focused runtime suite completed successfully. The dependency junctions are temporary validation setup only and are removed before handoff.

## Exact changed-file inventory

1. `__tests__/academic-evidence-service.test.ts`
2. `__tests__/student-quiz-attempt.test.tsx` (new)
3. `__tests__/student-workspace.test.tsx`
4. `backend/src/models/quizAttempt.ts`
5. `backend/src/routes/academic-evidence.routes.ts`
6. `backend/src/services/academic-evidence.service.ts`
7. `backend/src/services/student-academic-read.service.ts`
8. `backend/tests/academic-evidence.security.test.ts`
9. `backend/tests/student-academic-read.security.test.ts`
10. `backend/tests/student-enrollment.security.test.ts` (suite-owned fixture cleanup only)
11. `src/navigation/StudentNavigator.tsx`
12. `src/screens/student/StudentQuizAttemptScreen.tsx` (new)
13. `src/screens/student/StudentWorkspaceScreen.tsx`
14. `src/services/student/academicEvidenceService.ts`
15. `src/services/student/workspaceService.ts`
16. `docs/integration/pr-track-b1-student-quiz-attempts.md` (this report)

No dependency manifest, lockfile, native project configuration or backend business policy file changed.

## Remaining limits and TRACK-B2 handoff

- Android Gradle installation and emulator/physical-device workflows were not run. The bundle result must not be treated as device acceptance.
- The whole-workspace TypeScript check remains red on 89 out-of-scope diagnostics; changed-scope checks pass.
- The student enrollment publication-snapshot policy remains as established by existing regression tests; any stricter treatment of transferred students’ already-published quizzes requires an explicit product decision.
- Production database access, live student data, offline answer queues and AI grading/tutoring were not used or added.
- TRACK-B2 may proceed after review of this branch, with its own scoped requirements and validation. It is not started here.

## Git handoff

Branch: `feature/track-b1-student-quiz-attempts`
HEAD: `3ebf65248f9a16f2dc91a782efd7ed258a7c7400`
Index: empty. The verified inventory remains exactly 16 paths; all are unstaged. No commit, push or merge was performed. No feature branch or integration branch was changed.
