# TRACK-B5 — Manual Study Tools

## Baseline and status

- Repository: `D:\SchoolManagementSystem-MVP`.
- Base: synchronized `integration/team-merge` at `0eec7d0dd4affa54520415cbdc09a0ad6be58833`.
- Feature branch: `feature/track-b5-study-tools`.
- Current HEAD remains `0eec7d0dd4affa54520415cbdc09a0ad6be58833`; changes are uncommitted and the index is empty.
- The local `origin/integration/team-merge` ref equals this baseline, and `feature/track-b4-helpdesk-support` is an ancestor of the local integration ref.
- B4 routes and deferred-work documentation are present. No B0 assessment file was found in `docs/integration`.

## Delivered scope

Implemented manual Teacher notes and flashcards tied to an approved canonical lesson and its existing Subject/class assignment. Teachers can save and edit drafts, submit for review, and withdraw through the existing academic publishing authority. A typed Principal approval request is reviewed through the canonical approval service; publication records the submitted version and assigns an immutable audience snapshot to currently eligible students in the exact class and section. Student listings are limited to published, currently entitled materials and support text search, material-kind and Subject filters, and bookmarks.

Students can practice flashcards by revealing answers, create/edit/delete owner-private notes, and create/edit/delete/reopen/complete manual revision tasks. Notes and tasks can link to a currently authorized published material revision and Subject. They do not write attendance, grades, assessment results or official academic records. No AI, generated recommendations, reminders or automation were added.

The approved HIRA reference was available and inspected: teacher study materials (p. 24), Student study materials (p. 40), and revision planning (p. 46). No canonical published exam-schedule model/API was found, so the planner accepts an explicitly entered date and does not claim linkage to published exam dates.

## Security and integration boundaries

- Requests use the existing authenticated app/API and persisted, active session checks.
- Student access and writes resolve the canonical active Branch, Student and current enrollment. Personal notes and revision tasks query and mutate only the exact Student/user/Branch owner tuple; writes fence current actor, session, Student, enrollment and Branch in the transaction.
- Teacher operations use the existing academic lesson authority and explicit resource-publishing grants. Preparation, publication and withdrawal actions remain independently scoped. Lesson must remain approved at the recorded revision, and current Teacher assignment and Subject/class context are revalidated.
- Principal review requires the existing Principal role plus explicit configured approval category/action authority, canonical write permission, and requester separation. Generic approval mutation cannot process the typed study-material entity.
- Publication enforces the bounded, current class/section audience in one transaction. Approval/review state, published snapshot and audience records commit or roll back together. Submitted and published content and operation/submission history are protected by model lifecycle guards.
- Mobile views are registered only in the existing Student, Teacher and Principal navigators. Account/token keys and stale-request sequence checks protect displayed state. Review labels describe administrative review/publication and do not imply grades, exam outcomes or operational authority.
- Storage, sessions and fixtures used in tests are isolated synthetic MongoDB replica-set data. The configured development database was not accessed or changed.

## Routes

- `GET/POST /api/teacher/study-materials/lessons/:lessonId`: list/create material for an authorized approved lesson.
- `GET/PATCH /api/teacher/study-materials/:materialId`: scoped detail and revisioned draft edit.
- `POST /api/teacher/study-materials/:materialId/submit` and `/withdraw`: typed lifecycle actions with expected revision and operation ID.
- `GET /api/principal/study-material-reviews`: explicitly authorized review queue.
- `PATCH /api/principal/study-material-reviews/:approvalId`: independent approval/publication, changes requested, or rejection.
- `GET /api/student/study-tools/materials` and `/materials/:materialId/:revision`: currently entitled published material; listing supports cursor, bounded page size, Subject, kind, text and bookmark filters.
- Student study-tools routes under `/api/student/study-tools`: revision-bound bookmark actions, owner-private notes, and owner-private revision planner lifecycle.

Responses are sanitized service DTOs, validation is bounded and unexpected route failures use the existing sanitized error handling. Startup initializes the new material indexes and related approval/bookmark indexes before listening.

## Validation evidence

- Backend TypeScript: `backend/node_modules/.bin/tsc.cmd --noEmit -p backend/tsconfig.json` — exit 0.
- Focused backend test-source TypeScript: `cd backend && node_modules\.bin\tsc.cmd --ignoreConfig --noEmit --strict --target ES2022 --module NodeNext --moduleResolution NodeNext --esModuleInterop --skipLibCheck --types node tests\study-tools.security.test.ts` — exit 0.
- Backend runtime command: `cd backend && node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests\study-tools.security.test.ts tests\academic-work.security.test.ts tests\academic-evidence.security.test.ts tests\approval-authority.security.test.ts tests\student-academic-read.security.test.ts` — 127 passed, 0 failed, 0 skipped; exit 0. Uses isolated MongoDB replica sets and local HTTP integration.
- Mobile runtime command: `node_modules\.bin\jest.cmd __tests__/study-tools.test.tsx __tests__/published-learning-materials.test.tsx __tests__/academic-work.test.tsx __tests__/principal-approval-context.test.tsx __tests__/teacher-academic.test.tsx __tests__/student-workspace.test.tsx __tests__/teacher-navigation.test.tsx --runInBand --silent` — 7 suites, 49 tests passed, 0 failed; exit 0.
- Strict scoped ESLint: `eslint --max-warnings=0` over 31 changed/untracked TypeScript/JavaScript source and test paths — exit 0.
- Android JavaScript bundle: `react-native bundle --platform android --dev false --entry-file index.js ...` — exit 0, output written under the OS temporary directory. A process-only synthetic HTTPS origin satisfied Metro's release-origin validation; the value was not written to source, configuration or repository artifacts, and no request was sent to it.
- Root mobile TypeScript: `tsc --noEmit -p tsconfig.json` — exit 2 with 74 repository diagnostics. The compiler reported zero diagnostics in the changed B5 mobile source and test paths. This is not a claim that the complete project typechecks.
- Physical Android device execution and device-to-backend connectivity were not performed. The local HTTP backend integration tests validate API behavior, not Android network connectivity.
- Whitespace: `git diff --check` plus an explicit trailing-whitespace scan over all tracked and untracked paths — exit 0; 33 unique paths checked.

## Remaining limitations

- Published exam-date linkage remains deferred until a canonical approved schedule contract exists; manual planner dates remain available.
- No physical-device acceptance is claimed. Device installation, navigation/API connectivity and end-to-end interactions remain part of Android acceptance.
- No B0 assessment report was found in the integration documentation during this work.
- No AI, automation, Web, Desktop, or iOS work was introduced.

## Changed-file inventory

Exactly 33 paths are in scope: 31 implementation/test paths and the two documents below.

```text
__tests__/principal-approval-context.test.tsx
__tests__/student-workspace.test.tsx
__tests__/study-tools.test.tsx
__tests__/teacher-navigation.test.tsx
backend/src/app.ts
backend/src/models/academicWorkAudience.ts
backend/src/models/approvalRequest.ts
backend/src/models/lessonStudyMaterial.ts
backend/src/models/studentLearningBookmark.ts
backend/src/models/studentPersonalNote.ts
backend/src/models/studentRevisionTask.ts
backend/src/routes/study-tools.routes.ts
backend/src/server.ts
backend/src/services/approval-request.service.ts
backend/src/services/approval-scope.service.ts
backend/src/services/principal-dashboard.service.ts
backend/src/services/study-tools.service.ts
backend/tests/study-tools.security.test.ts
docs/integration/deferred-work-register.md
docs/integration/pr-track-b5-study-tools.md
src/navigation/PrincipalNavigator.tsx
src/navigation/StudentNavigator.tsx
src/navigation/TeacherNavigator.tsx
src/screens/principal/PrincipalApprovalsScreen.tsx
src/screens/principal/PrincipalStudyMaterialReviewsScreen.tsx
src/screens/principal/PrincipalWorkspaceScreen.tsx
src/screens/student/StudentStudyToolsScreen.tsx
src/screens/student/StudentWorkspaceScreen.tsx
src/screens/teacher/TeacherLessonScreen.tsx
src/screens/teacher/TeacherStudyMaterialsScreen.tsx
src/services/principal/studyMaterialReviewService.ts
src/services/student/studyToolsService.ts
src/services/teacher/studyMaterialService.ts
```

## Final Git state

- Branch `feature/track-b5-study-tools`, HEAD `0eec7d0dd4affa54520415cbdc09a0ad6be58833`.
- 33 unique changed paths: 19 tracked modifications and 14 untracked additions.
- Index empty; worktree contains the 33 documented paths only.
- `git fetch origin` exited 0; `origin/integration/team-merge` remains at the baseline commit and `git rev-list --left-right --count HEAD...origin/integration/team-merge` returned `0 0`. The B4 feature branch is an ancestor of the fetched integration ref.
- No stage, commit, push or merge was performed. No database, Faraz Reference, or stash was modified.
