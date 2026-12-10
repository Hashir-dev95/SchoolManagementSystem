# TRACK-B2-F — Lesson Resources and Protected Downloads

## Verdict and baseline

**PASS — IMPLEMENTED ONLINE SCOPE READY FOR PR; OFFLINE REQUIREMENT DEFERRED.** The lifecycle-cap correction and boundary regressions passed the Lead Engineer's final manual runtime validation. Persistent offline access remains design-only and disabled by explicit direction.

Date: 2026-12-10. Workspace: D:\SchoolManagementSystem-MVP. Baseline: `286a0ec3cc4fe5f856f3f166b059235d01694648`, merge of PR #26 containing B2-A–E commit `19d3c1ce648176f3c19725af5e0c38b9ef9cd2d9`. The initial integration checkout was clean with an empty index, and local integration matched the existing origin/integration/team-merge tracking ref. No fetch, pull, merge or synchronization was performed. The authorized branch `feature/track-b2f-learning-resources` was created once from that baseline; HEAD remains unchanged.

Installed versions inspected: React Native CLI application 0.86.2, React 19.2.3, TypeScript package 5.9.3, Mongoose 9.10.3, document picker 12.1.0, react-native-blob-util 1.2.0, Node v24.19.0. Existing dependencies were accessed using temporary junctions; no package, lockfile or native configuration change was made.

## Requirement outcomes

| Slice | Delivered outcome |
| --- | --- |
| F1 — approved lesson-file publishing | Authorized Teachers prepare a lesson-bound draft, select/upload PDF/PNG/JPEG, associate available clean evidence, publish a frozen revision and withdraw it. A replacement uses a new draft/resource identity and explicit withdrawal of the old resource; old published content is not overwritten. |
| F2 — resource discovery | The existing Student browser now includes approved lesson files alongside its existing published Homework/linked-lesson text and catch-up materials. Server-side subject/content-type filters, bounded search, cursor pages, bookmarks, explicit availability and download eligibility are implemented. This is not a new recording publisher. |
| F3 — protected online access/downloads | Authenticated exact-revision viewing and licensed temporary app-private downloads, with fresh session/resource/audience/license checks around private storage reads. No public file URL or storage key is returned. |
| F4 — persistent offline access | Lead Engineer answered: **Approve offline design work; do not enable it.** No persistent offline cache, key store, lease issuer or renewal endpoint is enabled. All resource DTOs return offlineEligible=false. The concrete proposed design and approval gates below remain unimplemented. |

HIRA page 36 explicitly requires approved files, lessons/chapters, search, bookmarks, policy-allowed downloads and authorized offline files. Offline is therefore an open functional requirement, not an optional feature silently waived. Teacher publication requirements on pages 21/23 establish deliberate authorized publication and no failed/private/wrong-class content; the implementation covers the requested document types, not new recording/media infrastructure. Existing B2 text/catch-up and Homework attachment workflows remain canonical.

## Canonical ownership and contracts

`LessonLearningResource` is a file association/lifecycle record pointing to the existing LessonPlan and its approved revision, exact Branch/Class/Section/Subject and actual publisher. It does not copy lesson content or binary files. The existing ProtectedEvidence store holds one binary object under a new strictly paired lesson_resource/lesson_material type, teacher ownership and the exact resource ID. Only the evidence domain/purpose vocabulary was extended; custody authority was not reused.

Publication uses existing academic lesson/occurrence authorization, TeacherAssignment/substitution rules and transaction fences through the shared academic service. Existing assessment permissions remain necessary but are insufficient: the new trusted resource configuration must explicitly authorize each action. No Teacher, Principal or Super Admin receives an implicit new grant. Preparation requires an approved lesson and genuine configured license reference. Draft association verifies exact publisher, Branch, purpose, owner, resource, clean scan, size, digest and evidence revision.

Publication locks the source lesson/syllabus, current actor/session/assignment context, evidence and recipient identities/current enrollment. The canonical audience resolver has an optional bound used only by the new resource publisher: at most 501 candidates are materialized, and more than 500 recipients reject atomically. Existing Homework/Quiz resolver defaults are unchanged. Audience rows reuse AcademicWorkAudience with workType=lesson_resource and a frozen publication revision. Homework/Quiz reads explicitly filter their original types so the new audience cannot crowd or masquerade as existing work.

Resource content identity and license metadata are immutable; published evidence fields/publication revision cannot be edited through document saves. Query-based update/replacement/deletion paths are rejected on the resource model. Lifecycle saves use optimistic concurrency; operations are fingerprinted, revision-fenced, attributed and capped at 256 events, with no truncation. Publication replay creates one audience snapshot. Withdrawal retains history and immediately denies new access. These are application/service and supported model-interface protections, not database-level immutability or protection against privileged raw database access.

Student bookmarks extend the existing minimal model with a disjoint lessonResourceId/publication-revision identity and a partial unique index. Bookmarking never grants file access. Historical online reads use the persisted publication audience; downloads additionally require the current canonical enrollment in the resource Class/Section and current license/download permission. Closing or replacing enrollment therefore does not silently rewrite historical online-read policy.

The Student list rechecks exact resource/audience/license authority before adding each item, applies filters within bounded authorized cursor pages and exposes no protected totals. Empty filtered pages may have continuation cursors. Teacher history is also cursor-paged, 50 records per page. Indexes cover typed audience cursors, resource ownership/context and bookmark uniqueness, and initialize before listen. No configured database or production migration was executed in this task.

## Explicit trusted configuration

`ACADEMIC_RESOURCE_PUBLISHING` must be a strict JSON object containing:

- grants: bounded records with userId, branchId and an explicit subset of read/prepare/upload/associate/publish/withdraw actions;
- licenses: bounded unique Branch/reference records with viewAllowed=true and explicit downloadAllowed boolean.

Unknown fields, malformed IDs, duplicate ambiguous grants/licenses, missing grants and unavailable licenses deny access. The configuration is provisioned by trusted deployment owners; no client can create or modify it. License references must correspond to genuine school-approved content usage. The software does not establish legal rights from a typed string. No real grant/license approval was invented. Synthetic rights configuration is used only in isolated tests. Where the school requires another file-approval role/process, withhold publication grants until that approved process exists; no implicit Principal override was added.

Uploads also require `LESSON_RESOURCE_RETENTION_POLICY_REF` and the existing protected evidence runtime. Production runtime remains null until reviewed private storage, real scanning, retention enforcement and abandoned-upload cleanup are composed. The catalog explicitly reports provider_unavailable and disables file actions in that state. A clean database metadata row is not represented as functioning production storage. Normal text workflows remain available.

## Actual HTTP routes

Teacher endpoints under `/api/teacher/lesson-resources`:

- GET `/lessons/:lessonId?cursor=...` — current authorized publisher's paged records, safe permitted actions and Branch license options;
- POST `/lessons/:lessonId` — strict title/licenseRef/usage/operationId draft preparation;
- POST `/:resourceId/evidence` — raw supported binary with Content-Type and Idempotency-Key; separate ingestion/scanning;
- POST `/:resourceId` — associate/publish/withdraw, exact expectedRevision and operationId; evidenceId only for association.

Student endpoints under `/api/student/lesson-resources`:

- GET `/` — limit 1–50, cursor, q up to 80 characters, subjectId, contentType and bookmarked;
- POST/DELETE `/:resourceId/:revision/bookmark` — exact current authorized source; no client authority fields;
- GET `/:resourceId/:revision/content?mode=view|download` — fresh audience/session/license authorization and digest-bound private bytes.

Content responses use no-store, nosniff and attachment disposition; types are PDF, PNG or JPEG and bounded by the existing maximum of 10 MB. Revoked/withdrawn/stale sources cannot be newly read. Missing/malformed input and authority failures are sanitized; there is no unrestricted generic mutation route. No offline issue/renew route is registered, and client-supplied offline flags are rejected.

## Android integration and privacy

The Teacher's existing lesson card opens the new typed Teacher lesson-resources screen. It offers preparation, configured license choice, usage selection, native document selection, upload progress, separate server association, explicit publication, withdrawal and history continuation. Upload and association maintain separate operation identities; uncertain retries retain the appropriate identity and file upload identity includes source/type/content digest. Selection cancellation produces no false saved result. Scan failure or 503 never creates an association or fake publication.

The Student's existing learning browser switches among its prior materials and approved files. Subject/content-type/search/bookmark filters use actual contracts. Server availability/eligibility controls viewing and temporary download actions; offline remains explicitly unavailable. The existing private viewer and bounded authenticated file transport are reused with a presentation-label extension that preserves Homework defaults. Download here means temporary app-private retrieval for viewing, deleted on close/unmount; it is not persistent offline retention or public export.

Actor/token/Branch/lesson keys remount protected state. Sequence/active guards suppress late responses, duplicate operations are locked, and native upload cancellation/temp disposal remain scoped to the owning action. Known permission/revision loss refreshes authority. Teacher account/Branch changes cannot populate old private resource results. No second auth context, dashboard, child selector, storage repository or Expo/native dependency was introduced.

## F4 approved design work — not implemented or activated

### Threat boundary and prerequisites

The proposed offline design targets an uncompromised Android application sandbox and OS-backed key custody. It does not promise protection against a rooted device, arbitrary trusted-process execution, screenshots, privileged database access or extracted plaintext while legitimately viewing a document. Existing installed dependencies provide picker/private file transport/rendering, but no reviewed Keystore-backed encrypted offline-resource adapter, signed lease validation or reboot-safe expiry ledger. AuthContext is memory-only; offline sign-in/session restoration is not currently supported. No new dependency was silently installed.

### Proposed lease and encrypted storage contract

1. Only an explicitly offline-licensed, downloadable, currently available clean resource is eligible. A future authenticated issuer must revalidate current account/session, exact Student/enrollment/Branch, audience, license version, resource publication revision and digest. Client flags cannot grant eligibility.
2. A proposed signed lease would bind a unique lease ID, account/session/device-key identity, Student/enrollment/Branch, exact resource/revision/digest, licensed actions, policy version, configured duration and a native one-use request nonce. Signing keys, trust anchors and device-key enrollment/attestation requirements require deployment approval. No signing key or lease authority exists in this implementation.
3. A reviewed Android-native adapter should own AES-GCM encryption using Android Keystore keys. Per-resource random content keys should be wrapped by an account-scoped non-exportable key; keys must not be stored beside files or in AsyncStorage. Ciphertext and authenticated metadata belong only in app-private storage. Whether hardware-backed/StrongBox protection and per-use device authentication are mandatory is a school/security decision, not an assumed fallback.
4. Account/resource/revision/lease identity must be authenticated as associated data. Paths must be generated internally, bounds enforced during streaming, and quotas configured for total bytes/file count before writes. No public export or generic sharing API should expose the cache. A reviewed adapter may render decrypted content through bounded private temporary files, disposed on close; it must not expose unrestricted filesystem operations to JS.

### Time, replay, reboot and reconnect policy

- Do not authorize from JS Date.now or device wall time. The proposed native adapter must capture SystemClock.elapsedRealtime before beginning the lease request; the signed one-use nonce binds the response to that request. Start-based duration conservatively includes network delay. Replaying an older signed envelope must not create a new local deadline.
- Persist the original monotonic deadline and boot identity within authenticated encrypted metadata. elapsedRealtime includes deep sleep. Clock/timezone changes cannot extend the lease. After a reboot or inability to establish trustworthy boot continuity, deny offline access until online revalidation; do not reconstruct authority from the wall clock.
- The real lease duration and cache quotas require explicit policy; no hard-coded authorization lifetime is a school policy. Expiry checks must occur before every decrypt/open, not only at download time.
- On reconnect, block offline opening pending authenticated revalidation. Recheck account/session, current enrollment, license, publication revision, evidence availability and current server permission. Remove no-longer-authorized content and invalidate its key. Renewal requires an explicitly permitted fresh server decision and new one-use challenge; no automatic indefinite renewal is allowed.
- Logout/account switch must invalidate the account key and remove cache references/ciphertext even if server logout fails. Branch/enrollment changes require corresponding scope invalidation. Process restart currently has no authenticated identity; any future offline unlock/session restoration contract needs separate review and must not infer identity from cached filenames.
- Offline devices cannot receive immediate revocation. Residual access can last only until the approved bounded lease expires. Neither remote erasure of disconnected devices nor forensic erasure from flash storage is promised. Key invalidation is logical/cryptographic access removal, not a physical-media erasure guarantee.

### Decisions and native acceptance required before enablement

Approve content rights/offline licensing, eligible recipients and devices, lease lifetime, quotas/eviction, device authentication and hardware key requirements, server key rotation/trust anchoring, device-key enrollment, reboot behavior, reconnect failure handling, and logout/retention policy. Then approve and implement a narrowly scoped native Keystore/time adapter or an explicitly selected compatible dependency. Required real Android tests include key isolation, tampered ciphertext/metadata, nonce replay, wall-clock rollback/advance, deep sleep, reboot, expiry, reconnect revocation, logout/network failure, and account switching. JS mocks or an Android bundle cannot prove those properties. Until those gates pass, metadata stays offline-ineligible and no persistent protected bytes/keys are stored.

## Actual validation evidence

| Execution | Result |
| --- | --- |
| From backend: cmd.exe /d /c "node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\academic-evidence.security.test.ts tests\academic-work.security.test.ts tests\lesson-delivery.security.test.ts tests\catch-up.security.test.ts tests\student-academic-read.security.test.ts tests\protected-evidence.security.test.ts" | **165 discovered; 164 passed, zero failed, one existing symbolic-link skip, exit 0**, 98885.8805 ms. The Windows link capability skip is not counted as passed and remains a supported-environment acceptance gate. |
| Final resource-focused backend: same runner with --test-name-pattern=lesson.resource tests\academic-evidence.security.test.ts | **11/11 passed**, zero failed/skipped, exit 0, 14612.7373 ms. This rerun covers the final bounded publisher, licensing revocation, subject projection, immutable resource saves and Teacher cursor traversal. It adds one case beyond the preceding 165-case group; no single final 166-case process is claimed. |
| Main affected mobile Jest group (new resource workflows/service, Student learning/workspace/quiz, published text materials, Homework panel/client and Parent workspace) | **9 suites, 69/69 passed**, exit 0, 14.435 s. |
| Existing Teacher academic/work/review and lesson-delivery Jest group | **4 suites, 39/39 passed**, exit 0, 5.043 s. |
| Final resource workflows/service Jest rerun | **2 suites, 11/11 passed**, exit 0, 3.088 s; includes the additional Branch-switch and Teacher continuation cases. These overlap the earlier groups; they are not added as 11 unrelated new cases. |
| Backend TypeScript: node_modules/.bin/tsc -p backend/tsconfig.json --noEmit | **Exit 0** on final backend source. |
| Focused backend test-source: backend/node_modules/.bin/tsc --ignoreConfig --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --esModuleInterop --skipLibCheck --types node backend/tests/academic-evidence.security.test.ts | **Exit 0**. |
| Strict ESLint across every changed/new TS/TSX source and test, --max-warnings=0 | **Exit 0**. |
| Root TypeScript -p tsconfig.json --noEmit --pretty false | **Exit 2; 74 diagnostics; zero in changed source/test paths.** No whole-project TypeScript pass is claimed. |
| React Native CLI Android JS bundle --platform android --dev true --entry-file index.js | **Exit 0**, synthetic SCHOOL_APP_DEV_API_ORIGIN=http://10.0.2.2:3000 and temporary Metro dependency watch-folder config. Generated artifacts are removed. |
| Tracked/untracked whitespace and conflict markers | **Pass**. |

New backend tests use real owned MongoDB replica-set persistence, synthetic rights, the existing test-private storage adapter and synthetic digest-bound scanner. Production runtime remains unchanged/null. Tests cover explicit authority, wrong roles/Branch/source revisions, licensing escalation/revocation, unavailable storage, bad/unclean/stale association, concurrent publication replay, assignment revocation during scan, resource withdrawal during read, bookmark revocation, historical view/current download separation, session loss, filtering/cursor bounds, immutable content and transaction rollback. Offline denial is tested; lease expiry, renewal, encryption and native offline behavior are not claimed as implemented/tested.

Initial failures were corrected without weakening guards: the new evidence enum pair was added to the existing domain-purpose validator, not bypassed; the test for an absent offline endpoint now asserts its real HTTP 404 without assuming Express returns JSON. Upload-vs-association retry identities and cancellation success messaging were independently tested. Receipt fingerprints use canonical semantic fields, so equivalent reordered JSON replays safely while changed revisions or content conflict; that replay is covered by the final focused suite. The implementation-stage review found no confirmed material authorization defect. The subsequent independent pre-integration review below identifies a lifecycle-cap correctness defect; it supersedes the earlier readiness assessment. Deployment licensing/provisioning and native/offline gates remain explicit.

Android Gradle build: NOT RUN (no native/dependency/configuration changes). Emulator/physical Android device: NOT RUN. iOS/web/desktop: outside task; not implemented or tested. Native encryption, key management and offline behavior remain unimplemented and require actual device acceptance.

## Deployment and handover

Provision real private storage/scanning, genuine Branch/action/license grants and retention/abandoned-upload cleanup before operational file use. No permissive fallback, financial behavior, custody verification, Gate/student-release authority, attendance update or production migration was enabled. TRACK-B3 was not started. Review F1–F3 code and the offline design before separately authorizing offline implementation/activation. B2-F remains partially complete while its mandatory persistent offline requirement is disabled as directed.

## Exact changed-file inventory and Git state

__tests__/lesson-resource-service.test.ts
__tests__/lesson-resource-workflows.test.tsx
backend/src/app.ts
backend/src/models/academicWorkAudience.ts
backend/src/models/lessonLearningResource.ts
backend/src/models/protectedEvidence.ts
backend/src/models/studentLearningBookmark.ts
backend/src/routes/lesson-learning-resource.routes.ts
backend/src/server.ts
backend/src/services/academic-work.service.ts
backend/src/services/lesson-learning-resource.service.ts
backend/src/services/lesson-resource-policy.ts
backend/tests/academic-evidence.security.test.ts
docs/integration/pr-track-b2f-learning-resources.md
src/components/AcademicAttachmentViewer.tsx
src/navigation/TeacherNavigator.tsx
src/screens/student/ApprovedLessonFiles.tsx
src/screens/student/StudentLearningResourcesScreen.tsx
src/screens/teacher/TeacherAcademicScreen.tsx
src/screens/teacher/TeacherLessonResourcesScreen.tsx
src/services/student/lessonResourceService.ts

Total: 21 paths; all unstaged/uncommitted. Index empty. Branch: feature/track-b2f-learning-resources. HEAD: 286a0ec3cc4fe5f856f3f166b059235d01694648. No staging, commit, push, merge, synchronization, stash operation or branch cleanup was performed. Temporary dependency junctions and validation artifacts are removed before handoff.

## Final pre-integration review — 2026-12-10

**FAIL — TARGETED CORRECTIONS REQUIRED.** Scope is the implemented online feature; offline remains explicitly deferred. This review changed only this report. No implementation correction, runtime rerun, Git synchronization, staging, commit, push, merge or stash operation was performed.

### P2 — Lifecycle capacity can prevent withdrawal of a published resource

Root control: `backend/src/services/lesson-learning-resource.service.ts:108-110`; enabling transitions: lines 119-137; continuing Student access: lines 144-147.

Source-grounded reproduction: an authorized publisher can associate valid clean resource-bound evidence 255 times with distinct operation IDs and the current expected revision. The draft then has 255 events. Publishing passes the less-than-256 check and appends event 256. Every subsequent new withdrawal receives HTTP 409 before reaching the withdrawal branch because the shared check rejects an operations array of length 256. The resource remains published and existing authorized Student reads continue. Repeated valid association is permitted; no raw database writes or forged authority are required. This trace was verified from source, not executed as a new runtime test. Existing runtime coverage does not exercise this exhaustion state.

Minimum correction: reserve the final lifecycle slot for withdrawal, rejecting nonterminal actions before they consume that slot. Preserve the 256-event bound, exact revision/operation binding, transaction rollback and retained history. Add focused boundary coverage showing that publication cannot strand a resource without withdrawal, denied exhausted mutations leave resource/evidence/audience/history unchanged, and successful withdrawal conceals file access. Do not raise the cap or truncate history as a shortcut. No P0 or P1 finding was identified in this scoped review; no separate P3 defect is asserted.

### Compatibility and integrity assessment

- All 21 tracked/untracked paths were inspected. No dependency, native configuration, financial, attendance or unrelated custody business-policy change is included. ProtectedEvidence changes add only the strictly paired academic domain/purpose vocabulary.
- Canonical persisted actor/session, current TeacherAssignment/substitution, approved LessonPlan revision, explicit action/license configuration, exact file ownership and clean digest-bound evidence checks are reused. Source transactions fence actor/session, lesson/syllabus, evidence and current recipient identities/enrollments; publication retry remains fingerprinted and revision-fenced.
- Every existing AcademicWorkAudience consumer was traced. The formerly broad projection now filters Homework/Quiz before its 100-entry limit (`academic-work.service.ts:548-550`). Other consumers retain explicit work types or exact authorized HomeworkSubmission/QuizAttempt entitlement IDs. New resource rows cannot masquerade as existing work or crowd that projection.
- Historical online reads retain pinned publication-audience semantics. Temporary downloads separately require current enrollment and current license authority. Private reads reauthorize after storage access. Bookmarks use a source-specific unique identity and never confer read authority.
- Teacher pages are capped at 50; Student pages at 50, with filters applied within authorized cursor pages and empty-page continuation preserved. Publication materializes at most 501 recipient results and rejects more than 500 before audience insertion; the enclosing transaction rolls back its fences. The 256-event guard likewise rejects before mutation, but has the terminal-transition defect above. These are current implementation bounds, not universal scalability guarantees. Existing tests do not explicitly exercise 501 recipients or lifecycle exhaustion; add those boundary cases with the targeted correction.
- Account/token/Branch/lesson keys remount protected state; sequence and active guards suppress late results. Temporary file selection, content-bound upload retries, separate association operations and private-viewer disposal reuse existing infrastructure. No new native capability is claimed.
- UI correctly labels online viewing and temporary private retrieval, with deletion on viewer close. It does not describe those files as permanent downloads. Unconfigured production storage reports unavailable and disables file actions.

### Validation evidence retained and limits

Implementation/test inputs were not changed by this review. Reuse the recorded backend 164 passed plus one Windows symbolic-link skip, final resource 11/11, main mobile 69/69, Teacher mobile 39/39 and overlapping final resource mobile 11/11. These groups overlap and must not be summed as unique tests. Backend and focused test-source TypeScript, strict scoped ESLint and Android JavaScript bundling retain their previously recorded passing evidence. No new runtime or compiler pass is claimed in this review. The recorded root TypeScript result remains 74 diagnostics, zero in changed paths; this is not a whole-project pass or proof that every root diagnostic is inherited. Fresh tracked and untracked whitespace/conflict-marker checks are recorded at handoff.

Offline design is internally consistent as a proposal only: offlineEligible remains false, no issuer/renewal route or persistent encrypted cache/keys is implemented, and native Keystore/time validation remains unimplemented. Genuine school content rights, recipient/device eligibility, bounded lease duration, revocation, quotas and key-management decisions remain open. Design completion does not satisfy the HIRA offline functionality requirement.

Remaining acceptance/deployment gates: real production private storage and scanning; genuine scoped grants/license rights; approved retention and abandoned-upload cleanup; symbolic-link test execution in a supported environment; Android native/device acceptance; and separately approved implementation and native validation of offline access. No operational custody, Gate, pickup or physical-release authority is enabled. TRACK-B3 was not started.

Final reviewed inventory remains exactly the 21 paths listed above. Branch `feature/track-b2f-learning-resources`; HEAD `286a0ec3cc4fe5f856f3f166b059235d01694648`; empty index; 21 unstaged/untracked paths. Deferred B2-6B stash `b4a9849fe7f547c9a1531a6bcb4c3ea90b6cb1ae` remains untouched. The online scope requires the targeted P2 correction before PR readiness.

## Lifecycle capacity correction attempt — 2026-12-10

The P2 source correction is implemented but not validated. `lesson-learning-resource.service.ts` now rejects a nonterminal action when the operation history has 255 events, while allowing authorized withdrawal through event 256. Idempotent replay is checked before this capacity gate, preserving same-operation replay; changed fingerprints still conflict. `lessonLearningResource.ts` rejects more than 256 operations and prevents a published document save whose history already has 256 entries. No cap increase, history truncation, authorization bypass or client override was added.

Two isolated backend regressions were added in `academic-evidence.security.test.ts`: publication at the last permissible boundary followed by withdrawal in the reserved slot, with identical/conflicting replay and post-withdrawal concealment; and rejection of publication when history is already 255, asserting resource/history and audience state stay unchanged. The explicit 500/501 recipient audience tests and simultaneous capacity-race case requested for this correction are still missing.

Validation was attempted using the established backend-local Windows CMD commands. Focused runtime command exited 1 before test discovery because the MVP checkout has no backend-local `tsx` package (`ERR_MODULE_NOT_FOUND: Cannot find package 'tsx'`). Backend TypeScript and ESLint commands could not start because `backend/node_modules` is absent. No test count or pass is claimed for the new source. `git diff --check` and a tracked/untracked trailing-whitespace and conflict-marker scan passed. The prior recorded test results apply to the earlier source only and do not validate this correction.

Current findings: the withdrawal-cap defect is addressed in source pending runtime confirmation; the 500/501 bound remains source-enforced but untested at its requested boundary; the concurrency boundary remains untested. Therefore final PR readiness remains **FAIL — TARGETED CORRECTIONS REQUIRED** until required audience/concurrency cases and focused validation run in an environment with the installed dependencies.

Current branch remains `feature/track-b2f-learning-resources`, HEAD `286a0ec3cc4fe5f856f3f166b059235d01694648`; index empty, 21 working-tree paths. Offline remains disabled. Production storage/scanning/retention, Windows symbolic-link test, Android device acceptance, root TypeScript diagnostics and offline policy/native gates remain outstanding. Deferred B2-6B stash remains untouched.
## Final boundary-test implementation — 2026-12-10

The missing source-level cases are now added to `backend/tests/academic-evidence.security.test.ts`:

- Exactly 500 eligible Students publish successfully and produce exactly 500 typed audience rows.
- 501 eligible Students reject publication with 409; the resource including revision, status, operation history and evidence digest equals its pre-request snapshot, and no audience rows remain.
- Concurrent publish/withdraw requests at 254 prior events cannot consume the reserved final slot incorrectly. If publication wins, a current-revision authorized withdrawal uses event 256; if withdrawal wins, the resource remains withdrawn. The final status is withdrawn, history remains bounded, and Student discovery is empty.
- The two earlier lifecycle tests remain: publication at the last permitted event then withdrawal/replay at capacity; and publication rejection at 255 events with no resource or audience mutation. Synthetic history is injected only into the isolated in-memory test database using collection operations; production model guards remain intact.

Dependency junctions resolve to the installed root and backend dependency trees. Root `tsc`, root ESLint, and backend `tsc` are executable. Historical environment attempt: the Codex runner failed before test discovery with `uv_os_get_passwd returned ENOMEM`. The Lead Engineer subsequently ran the suite in normal Windows CMD; authoritative results are recorded in the final acceptance section below.

Run this exact command in a normal Windows CMD environment from `D:\SchoolManagementSystem-MVP\backend` (the Codex environment fails during Node user-info initialization before test discovery):

```cmd
D:\SchoolManagementSystem-MVP\backend\node_modules\.bin\tsx.cmd --test --test-name-pattern="lesson resource" --test-concurrency=1 tests\academic-evidence.security.test.ts
```

Static checks completed after the final test edits:

- Backend TypeScript: `node_modules\.bin\tsc -p backend\tsconfig.json --noEmit` — exit 0.
- Focused test-source TypeScript: `node_modules\.bin\tsc --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --esModuleInterop --skipLibCheck --types node backend\tests\academic-evidence.security.test.ts` — exit 0.
- Strict scoped ESLint: `node_modules\.bin\eslint --max-warnings=0 backend\src\services\lesson-learning-resource.service.ts backend\src\models\lessonLearningResource.ts backend\tests\academic-evidence.security.test.ts` — exit 0.
- `git diff --check` and trailing whitespace/conflict-marker scan over all 21 tracked and untracked paths — pass.

No mobile source or permitted-action contract changed, so mobile validation was not rerun. The prior runtime failure and assertion failure are preserved below as historical evidence and are resolved by the final manual execution. The existing 74 root TypeScript diagnostics, offline-disabled policy, production provisioning, Windows symbolic-link and native Android acceptance gates remain unchanged.

Final state: branch `feature/track-b2f-learning-resources`, HEAD `286a0ec3cc4fe5f856f3f166b059235d01694648`, 21 working-tree paths, empty index. No staging, commit, push, merge, synchronization or cleanup. Deferred B2-6B stash remains untouched.
## Runtime assertion correction — 2026-12-10

The Lead Engineer's complete backend execution discovered 50 tests: 49 passed, one failed, zero skipped, exit 1. The only failure was the lifecycle capacity test's audience count assertion (actual 2, expected 1). Source review confirmed the fixture intentionally creates two active Student accounts, each with an active enrollment in the same Branch/Class/Section. The canonical resolver correctly publishes to both. This was a test expectation defect, not duplicate publication or idempotency behavior.

Corrected `backend/tests/academic-evidence.security.test.ts` to compare the audience's exact Student/user identity pairs against the two independently established enrolled fixture identities. It snapshots the audience rows before identical withdrawal replay and verifies the same rows remain afterwards. The unauthorized withdrawal state-preservation assertion remains. No production source changed.

After correction, backend TypeScript, focused test-source TypeScript and strict scoped ESLint all passed (exit 0). `git diff --check` passed. The focused rerun command, from `D:\SchoolManagementSystem-MVP\backend`, is:

```cmd
D:\SchoolManagementSystem-MVP\backend\node_modules\.bin\tsx.cmd --test --test-name-pattern="lesson resource reserves history capacity for authorized withdrawal" --test-concurrency=1 tests\academic-evidence.security.test.ts
```

This failure is historical and was resolved by the final manual validation recorded below.

## Final acceptance and checkpoint — 2026-12-10

Authoritative Lead Engineer Windows CMD results after the final assertion correction:

- Targeted lifecycle case: 1/1 passed, 0 failed.
- Complete `academic-evidence.security.test.ts`: 50 total, 50 passed, 0 failed, 0 skipped, 0 cancelled; duration 30691.7614 ms; exit 0.
- The suite includes the 256-event withdrawal reserve/replay cases, successful exactly-500 audience, atomic 501 rejection, and concurrent publication/withdrawal boundary coverage.

The earlier 49/50 run was caused by a fixture expectation that assumed one recipient although both baseline Students were actively enrolled in the target class. The corrected test checks both exact Student/user identities and asserts identical withdrawal replay adds no audience records. This was a test correction; no production source changed in that correction cycle.

Final corrected-file static coverage: backend TypeScript exit 0; focused test-source TypeScript exit 0; strict scoped ESLint exit 0; whitespace/conflict checks exit 0. Runtime results above were supplied from actual Lead Engineer execution, not inferred from static checks. No additional test rerun was needed after this documentation-only update.

Final verdict: **PASS — IMPLEMENTED ONLINE SCOPE READY FOR PR; OFFLINE REQUIREMENT DEFERRED.** Offline storage, lease issuance, keys and native time validation remain unimplemented. Production private storage/scanning/licensing/retention, supported-environment symbolic-link test, the recorded 74 root TypeScript diagnostics, and native Android/device acceptance remain explicit gates. No production readiness or HIRA offline requirement completion is claimed.

Exact 21-path inventory remains the list in `Exact changed-file inventory and Git state`. Branch `feature/track-b2f-learning-resources`, baseline HEAD `286a0ec3cc4fe5f856f3f166b059235d01694648`; index was empty before this checkpoint. Deferred B2-6B stash remains untouched. No merge performed.