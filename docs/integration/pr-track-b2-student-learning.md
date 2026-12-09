# TRACK-B2 / B2-D — Student Learning Completion

## Current status

**PASS — IMPLEMENTED SCOPE READY FOR PR; TRACK-B2-F REMAINS OPEN.**

Workspace: D:\SchoolManagementSystem-MVP. Branch: feature/track-b2-student-learning. Baseline and unchanged HEAD: 8aa1caf13869b61a344728b2f01efd068571bc8d. All implementation remains unstaged and uncommitted; index empty. No synchronization, configured-database access, financial changes or custody authority changes occurred. Track A and the deferred B2-6B stash were preserved.

## Authoritative B2-E final acceptance

The final review covers the tracked feature diff and all new source/test files. There are no unresolved P0/P1/P2 findings within the implemented and accepted scope. This is not a declaration of complete TRACK-B2 functionality or production/native readiness.

### Corrections and source references

- **P1 closed — revoked evidence during retrieval:** academic-evidence.service.ts:261 re-reads exact available/clean evidence, snapshot revision and scan digest in the domain authorizer that the common private reader calls before and after storage access. The deterministic test revokes evidence inside the storage read and proves that no bytes are returned.
- **P1 closed — enrollment race during association:** academic-evidence.service.ts:154 now write-fences the exact resolved enrollment in the submission transaction. The deterministic test commits a withdrawal at that fence; MongoDB retry observes the withdrawal and denies the submission, leaving no receipt or revision.
- **P2 closed — replacement enrollment during upload:** academic-evidence.service.ts:212–225 binds ingestion to the initial enrollment, audience entitlement and publication revision, while rechecking deadline and actionable submission state. Scanner-bound tests revoke the session, withdraw or replace enrollment, cancel assignment entitlement, or expire the deadline; no upload becomes available and no submission is created.
- **P2 closed — file-only and historical compatibility:** homeworkSubmission.ts validates text-or-attachment presence, and academic-evidence.service.ts:139 rejects empty submissions. Safe receipt history at line 128 includes prior content and attachment metadata only. StudentHomeworkScreen.tsx:28–32 supports file-only confirmation and prior revision navigation. Teacher review retains the canonical full permitted revision list. A file-only first revision remains retrievable after a later text-only revision omits that file.
- **P2 closed — operation payload binding:** attachment submission fingerprints now include expectedSubmissionRevision (academic-evidence.service.ts:140). Identical original payload replay succeeds once; changed text, file list or expected revision conflicts. Text-only clients preserve their existing payload/fingerprint shape. Mobile conflict recovery requires another review/confirmation and preserves entered work.
- **P2 closed — stale route metadata and denied receipts:** StudentHomeworkScreen.tsx hides route-supplied instructions until the current authenticated read succeeds, clears stale receipt state after failed reads or explicit authority denials, and retains unsent work for an intentional authorized retry. The unauthorized-account-switch regression proves old title/instructions/controls are concealed.
- **P2 inherited fixture closed:** academic-foundation.security.test.ts:76 cleans only explicitly named suite-owned models. It no longer writes unrelated protected custody models. Lines 132 and 199 use the equivalent new Student(...).save() constructor contract to resolve existing focused test-source typing errors; identities, persistence behavior and assertions are unchanged.

P0: none found. P1/P2: the targeted findings listed above are closed. P3: no open security defect in the implemented scope; the B2-F functional and deployment register remains explicitly open.

### Final security coverage mapping

Academic evidence tests explicitly cover foreign Student/Branch/owner and incorrect Homework evidence bindings, unavailable/quarantined/unclean evidence, duplicate reference rejection, stale submission revisions, evidence-revocation/association rollback, enrollment-withdrawal/association rollback, session/enrollment/assignment/deadline changes during scanning, exact operation replay and conflicting reuse, retained prior-only file access, and Teacher access loss after assignment revocation. Native file primitives and common protected evidence integrity remain reused, not reimplemented.

Published resources retain exact audience/publication/source identity. The added filter regression proves empty matched pages retain a usable continuation cursor, a terminal empty page returns null, excessive limits reject, and publication drift removes both discovery and bookmark authority. Bookmark replay/ownership and audience revocation remain covered. The catch-up regression covers exact resource ownership and scoped cursor reads. Parent summaries still whitelist status/revision/time and exclude submitted answer content, historical receipt bodies and private review fields. The mobile account-switch test resolves an old request after switching identity/token and confirms the old answer cannot appear.

### Executed final validation

| Check | Actual result |
| --- | --- |
| From backend: cmd.exe /d /c "node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\academic-evidence.security.test.ts tests\academic-foundation.security.test.ts tests\catch-up.security.test.ts tests\student-academic-read.security.test.ts" | **91 passed, 0 failed/skipped/cancelled, exit 0**, 70211.1656 ms. Foundation: 15/15, zero setup-blocked; academic evidence then 33/33; catch-up 32/32; academic reads 11/11. |
| Stronger prior-only file test, --test-name-pattern=file-only | **1 passed, exit 0**, 4754.8581 ms, after replacing its later revision with text-only content. No production source changed after the combined run. |
| New --test-name-pattern=cursor-continuable resource test | **1 passed, exit 0**, 4128.3535 ms. The current academic-evidence file therefore contains 34 cases; total unique backend cases exercised for current inputs is 92 across these executions. No claim of a single final 92-case process is made. |
| Jest --runInBand: academic-evidence-service, student-learning-workflows, homework-attachment-panel, published-learning-materials, student-quiz-attempt, catch-up-service, student-workspace, parent-workspace | **8 suites, 64/64 passed, exit 0**, 6.001 s. |
| tsc -p backend/tsconfig.json --noEmit | **Exit 0**. |
| backend-local tsc --ignoreConfig --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --esModuleInterop --skipLibCheck --types node backend/tests/academic-evidence.security.test.ts backend/tests/academic-foundation.security.test.ts (from repository root) | **Exit 0** on final test source. |
| Strict ESLint --max-warnings=0 across all changed TS/TSX paths, including untracked files | **Exit 0**. |
| Root tsc -p tsconfig.json --noEmit --pretty false | **Exit 2; 74 diagnostics, zero in changed source/test paths.** The prior run had 89; the foundation fixture typing correction removed 15. No whole-project pass or blanket inherited-debt claim is made. |
| Android CLI bundle --platform android --dev true --entry-file index.js | **Exit 0**, final mobile source. Synthetic SCHOOL_APP_DEV_API_ORIGIN=http://10.0.2.2:3000 and temporary Metro dependency watch-folder config only. No Gradle/device acceptance claimed. |
| Tracked and untracked whitespace/conflict checks | **Pass**. |

All runtime persistence uses explicitly owned synthetic MongoDB replica sets and test storage directories. The configured database was not read or modified. No permissions, native dependencies, manifests, custody guards or financial code changed. Temporary dependency links and generated bundle/assets are removed at handoff.

### B2-F register (open requirements, not implemented by B2-E)

- **General approved lesson-file publication and a complete authorized catalog:** PDF page 36 calls for approved files/lessons. Existing resource text fields and publication snapshots do not provide a general protected file publisher, licensing metadata or file association lifecycle. The current derived text/catch-up browser is deliberately identified as that subset.
- **Policy-allowed protected lesson-file downloads:** PDF page 36 says download if allowed and requires policy/licensing. Homework submission file inspection is implemented; it does not establish a general lesson-file download entitlement.
- **Persistent authorized offline resources:** PDF page 36 explicitly includes authorized offline files. Approval is needed for content rights/licensing, eligible recipients, enrollment/subject scope, permitted devices, retention duration, encryption and key ownership, expiry, logout/account-switch erasure, and handling revocation while the device is offline. No permissive offline policy was invented.
- **Production evidence provisioning:** deploy reviewed private storage, real scanning and approved retention/lifecycle cleanup (including abandoned uploads) before enabling production file operations. Production runtime remains null/fail-closed.
- **Native Android acceptance:** Gradle/device workflows remain an acceptance gate. JavaScript tests/bundles are not device proof.

These are explicitly outside this acceptance task, as directed. They remain functional/deployment requirements for the proposed TRACK-B2-F follow-up. TRACK-B2-F and TRACK-B3 were not started. They are recorded as open follow-up requirements, not waived security findings in the implemented scope.

## Requirement coverage and canonical reuse

The HIRA PDF pages 21, 23, 26–27, 36, 38–39, 42–43 and 60–61 were the requirement inputs. Page 36 requires chapters/lessons/approved files, search, bookmarks, policy-allowed downloads and authorized offline files. Pages 42–43 require text/file submission, immutable receipts and permitted resubmission, including own-file access. Opening a lesson, viewing a file, or completing catch-up does not change attendance. Parent progress remains read-only and excludes answer bodies and private Teacher feedback.

### Homework and attachments

The Student workspace opens canonical homework detail, explicit submission confirmation, server-confirmed state, permitted resubmission and released feedback. The existing published audience and timing policies remain authoritative. Text-only payload compatibility is preserved.

B2-D adds PDF/PNG/JPEG uploads through the existing ProtectedEvidence service and its existing homework/homework_attachment domain. Uploads are bound to exact Student, Branch, uploader and Homework identity; current account/session, enrollment, assignment entitlement, due date and actionable submission state are rechecked by the domain authorizer across asynchronous ingestion/scanning. The common primitive enforces the maximum configured bound (at most 10 MB), content detection, digest-bound scanning, storage containment, quarantine and idempotency.

Submission accepts up to three distinct available/clean evidence IDs and expectedSubmissionRevision. The canonical submission transaction validates exact ownership, Homework binding, scan digest and evidence revision, fences the evidence documents, and snapshots only validated references in the appended submission revision. Text, attachment list and operation identity are bound in the submission fingerprint. Old submission revisions are retained by the existing append-only service behavior. Text-only, file-only and combined submissions are supported. A request with neither text nor accepted evidence is rejected.

Teacher inspection uses the existing exact current Teacher review authority, not broad Branch access. Student inspection requires exact original submission ownership and published entitlement. Both revalidate authorization through private readAvailable and verify persisted snapshot revision, size, type and digest before sending bytes. Responses use no-store, nosniff and attachment disposition; DTOs exclude storage keys and digests.

Android reuses the native picker, bounded private staging and authenticated file transport primitives, with a homework-specific endpoint. Cancellation, temporary cleanup, content-bound retry identity, unavailable/scanning states and post-unmount responses are handled. Uploaded available evidence is associated only on explicit submission. The app-private viewer reuses authenticated bounded download and PDF rendering primitives, deletes owned temporary files on close/unmount, and exposes no public/offline export. Teacher review and Student detail use that viewer.

Production protectedEvidenceRuntime remains null. No development storage or synthetic scanner was added to production. HOMEWORK_EVIDENCE_RETENTION_POLICY_REF is required for upload; real retention policy enforcement/provider lifecycle composition remains a deployment dependency. Durable abandoned/unassociated uploads require the reviewed provider/retention cleanup process; only native temporary files are cleaned by this UI.

### Catch-up and learning resources

Existing catch-up list/detail/submission and Teacher review remain canonical. Lists use indexed descending ObjectId cursors and at most 50 activity rows. Resources remain scoped to exact Student/recipient/Branch; stale/cancelled activities cannot confer current material access. Catch-up text/chapter/link filtering, search and bookmarks remain available. Late bookmark responses now stop after unmount.

B2-D adds a second derived projection for published Homework instructions and linked approved lesson-resource snapshot text. It uses exact assigned audience, Student, recipient, Branch and publication revision, never Teacher notes, live mutable lesson drafts or quiz answer keys. Search is capped at 80 characters; pages scan at most 50 entitlements and return at most two text materials per source. Empty filtered pages may still have a continuation cursor. Subject filtering is server-controlled; Android subject choices use names returned for authorized materials. The original catch-up content-type filters remain intact; all materials from the new projection are explicitly text.

The minimal bookmark model now has disjoint exact sources: catchUpId/resourceId or homeworkId/publishedRevision/resourceId. Source-specific partial unique indexes prevent duplicates; invalid ambiguous sources fail model validation. A saved bookmark never grants read authority. Published bookmark mutations require a current enrollment; historical published reads continue to use the established audience-snapshot policy. No duplicate content or file repository was created.

Parent homework/quiz progress returns only status, revision and timestamp through the existing verified-child scope. TRACK-B1 quiz mutation contracts remain unchanged.

## Implemented HTTP contracts

- POST /api/student/evidence/homework/:homeworkId/attachments — raw supported binary, Content-Type and Idempotency-Key; no query fields. Returns safe evidence metadata, not an association or submission receipt.
- POST /api/student/evidence/homework/:homeworkId/submit — existing content/clientOperationId plus optional attachmentIds and expectedSubmissionRevision. Text-only callers remain compatible.
- GET /api/student/evidence/submissions/:submissionId/attachments/:evidenceId/content — exact authorized owner read.
- GET /api/teacher/reviews/homework_submission/:submissionId/attachments/:evidenceId/content — exact current Teacher review read.
- GET /api/student/catch-ups/published-resources — limit (1–50), cursor, q (max 80), subjectId and bookmarked filters. Returns source identity, publication revision, text metadata and safe bookmark status.
- POST/DELETE /api/student/catch-ups/published-resources/:homeworkId/:revision/:resourceId/bookmark — no client authority fields.
- Existing catch-up resource/list/detail/bookmark endpoints remain available.

## Historical B2-D validation

- Final academic-evidence.security.test.ts: **23/23 passed**, zero failed/skipped, exit 0, 17473.1 ms. Includes published-source privacy/revocation, bookmark replay, unavailable storage, malformed association denial, synthetic scanner-backed upload/replay/binding, own-file read, foreign Student denial and assigned/revoked Teacher inspection. An ObjectId conversion defect in the new own-file read was discovered and corrected; the final complete suite passed.
- catch-up.security.test.ts: **32/32 passed** and student-academic-read.security.test.ts: **11/11 passed** in the affected combined run. Its one academic-evidence failure was subsequently corrected and all 23 academic-evidence cases rerun successfully. These are separate executions, not a claimed new single 66/66 command result.
- Mobile final group: **58/58 passed**, 7 suites, exit 0 (homework attachment panel, student learning workflows, academic evidence client, catch-up client, Student workspace, Parent workspace, TRACK-B1 quiz). New published-learning-materials tests: **2/2 passed**, exit 0, after subject-filter integration. Total unique currently passing mobile cases: 60.
- Earlier unchanged relevant suites: academic-work 16/16, enrollment 58/58, lesson-delivery 30/30 passed. These are historical B2 evidence, not rerun for B2-D.
- Backend TypeScript: tsc -p backend/tsconfig.json --noEmit, exit 0.
- Focused backend test-source TypeScript: backend/node_modules/.bin/tsc --ignoreConfig --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --esModuleInterop --skipLibCheck --types node backend/tests/academic-evidence.security.test.ts backend/tests/catch-up.security.test.ts, exit 0.
- Strict scoped ESLint across every changed TS/TSX source/test path, --max-warnings=0: exit 0.
- Root TypeScript: exit 2, **89 diagnostics**, **zero diagnostics in any changed source/test path**. The original detached TypeScript baseline comparison was unreliable, so no claim is made that all 89 are inherited.
- Android JavaScript bundle: final source bundled successfully, exit 0, synthetic SCHOOL_APP_DEV_API_ORIGIN=http://10.0.2.2:3000, --platform android --dev true, using temporary Metro watchFolders for the shared installed dependencies. No native/device pass is implied.
- Whitespace includes git diff --check and explicit untracked-file scanning. Temporary dependency junctions, test archive, bundle and assets are removed at handoff.

Backend runtime commands were run from the backend directory using cmd.exe /d /c "node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\academic-evidence.security.test.ts" and the corresponding catch-up/student-academic-read filenames. A launch from the repository root could not resolve the backend-local tsx package; rerunning from backend resolved it. Earlier sandbox ENOMEM was initialization evidence, not a test assertion failure.

## Academic foundation blocker classification

The exact baseline HEAD was archived into an isolated temporary checkout, with compatible dependency links, and academic-foundation.security.test.ts executed against its unchanged source and owned MongoDB replica set. **15 discovered, 0 passed, 15 setup-blocked (reported failed by Node), zero skipped, exit 1.** None reached its body. The error is identical to the feature checkout: academic-foundation.security.test.ts:76 loops over all registered models and calls model.collection.deleteMany; custodyPolicyHistoryIntegrity.ts:177 rejects unsupported collection writes for ParentLeaveMedicalEvidence.

This is an inherited fixture defect, confirmed by actual baseline execution. The proposed minimal correction is limited to backend/tests/academic-foundation.security.test.ts: use raw native collection cleanup only within its explicitly owned MongoMemoryReplSet fixture, or an explicit owned-model cleanup list; preserve all assertions and production guards. That correction was not applied during B2-D; B2-E now applies a suite-owned cleanup list and the full 15-case suite passes.

## Outstanding requirements and acceptance gates

1. The new general projection exposes published Homework/linked lesson text, not a complete catalog of every lesson or recording. Canonical lesson resources are text fields; there is no approved lesson-file publisher/association model from which a protected downloadable academic catalog can be safely derived. This is a remaining functional contract, not a simulated file feature.
2. PDF page 36 explicitly includes authorized offline files. Persistent offline access remains unimplemented pending decisions on licensed content, permitted recipients, device retention/expiry, revocation on enrollment/account change, logout erasure and encryption/key ownership. Current private viewing is temporary online retrieval and is not presented as offline download completion.
3. Production storage/scanning and approved retention/abandoned-upload cleanup remain unprovisioned. Synthetic scanner/filesystem success establishes internal contracts only. No production fallback was enabled.
4. B2-E closes the implemented attachment domain acceptance scenarios using deterministic revocation/concurrency, retry and historical receipt tests described above. These tests establish application-interface guarantees, not protection against privileged database access.
5. Android Gradle/device acceptance was not run; iOS, web and desktop remain outside this task. Root TypeScript debt remains visible. The inherited academic foundation fixture defect is closed by B2-E: all 15 foundation tests passed, with zero setup-blocked cases. Its earlier failure is retained above as historical evidence, not an open blocker.

TRACK-B3 was not started. This implementation is not declared fully complete while the above functional contracts remain open.

## Exact changed-file inventory

__tests__/catch-up-service.test.ts
__tests__/homework-attachment-panel.test.tsx
__tests__/parent-workspace.test.tsx
__tests__/published-learning-materials.test.tsx
__tests__/student-learning-workflows.test.tsx
__tests__/student-workspace.test.tsx
backend/src/models/catchUpItem.ts
backend/src/models/homeworkSubmission.ts
backend/src/models/studentLearningBookmark.ts
backend/src/routes/academic-evidence.routes.ts
backend/src/routes/catch-up.routes.ts
backend/src/services/academic-evidence.service.ts
backend/src/services/catch-up.service.ts
backend/src/services/student-academic-read.service.ts
backend/src/services/student-learning-resources.service.ts
backend/tests/academic-evidence.security.test.ts
backend/tests/academic-foundation.security.test.ts
backend/tests/catch-up.security.test.ts
docs/integration/pr-track-b2-student-learning.md
src/components/AcademicAttachmentViewer.tsx
src/navigation/StudentNavigator.tsx
src/screens/parent/ParentWorkspaceScreen.tsx
src/screens/student/HomeworkAttachmentPanel.tsx
src/screens/student/PublishedLearningMaterials.tsx
src/screens/student/StudentCatchUpScreen.tsx
src/screens/student/StudentHomeworkScreen.tsx
src/screens/student/StudentLearningResourcesScreen.tsx
src/screens/student/StudentWorkspaceScreen.tsx
src/screens/teacher/TeacherReviewScreen.tsx
src/services/student/academicEvidenceService.ts
src/services/student/catchUpService.ts
src/services/student/workspaceService.ts

Total: 32 paths. Feature branch and HEAD unchanged; all unstaged/uncommitted; index empty. No commit, push, merge, synchronization, branch switch or stash operation performed.
