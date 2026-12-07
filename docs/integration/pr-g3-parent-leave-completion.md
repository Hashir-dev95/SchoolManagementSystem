# G3 — Parent Leave Medical Evidence and Decision Notifications

## Scope and checkpoint

Review date: 2026-12-07, Asia/Karachi. Implementation is on `feature/g3-parent-leave-completion`, based on `df11ddf6a187927c73382707db87eb96d3c7664d`. The initial integration baseline was fetched and synchronized, 0 ahead / 0 behind; only the expected untracked Phase G closure report was carried into the authorized branch. HEAD remains unchanged. All implementation remains unstaged and uncommitted. Deferred B2-6B stash `b4a9849fe7f547c9a1531a6bcb4c3ea90b6cb1ae` remains present and untouched.

This closes the two page-58 requirements previously deferred by G3c at application-code level. It does not certify full HIRA MVP acceptance, legal medical assessment, deployed evidence infrastructure, native-device acceptance or physical release authority.

## Implemented medical evidence contract

Reuses canonical Parent application authorization, current JWT/session, verified guardian link, exact StudentEnrollment and Branch provenance, academic Branch transaction lock, protected evidence ingestion/scanning/storage, bounded native picker/staging, private authenticated download and Android PDF renderer. No dependencies or native configurations changed.

Evidence is explicitly bound to `domain=parent_leave`, `purpose=medical_attachment`, `ownerType=parent`, original requester, exact application and Branch. It cannot be substituted with custody or collector evidence. The new private selection record has one unique application index, independent association revision and durable payload-bound operation receipts. Its permit issuer is private to the authorized medical service; the model imports only a consuming predicate. Ordinary model/query/collection writes cannot issue permits. Permits bind the exact document and active transaction and are single-use.

Only an owned current `draft` or `changes_requested` application can upload or change associations. Both current application revision and selection revision are checked. A retry with the same payload/operation returns its receipt; conflicting reuse returns 409. Association requires available, clean, digest-bound, size/type-validated evidence from the exact authorized upload. Selection is bounded to ten references and one hundred operation receipts; these are technical capacity limits, not school medical requirements. Editable-cycle removal only removes the current association; it does not delete protected content or historical snapshots.

Submission/resubmission validates and freezes exact evidence IDs, revisions, digests, types and lengths in the canonical submission. Resubmission archives previous submitted references without rewriting them. Approval rechecks current evidence; rejection/request-changes remain available when evidence needs correction. Medical documents do not automatically approve leave or mutate attendance. Ordinary leave with no attachments remains independent of storage, scanning and medical retention availability.

Principal metadata/content inspection uses the existing typed Parent leave review authority, current registered session, exact reciprocal ApprovalRequest/application, current Parent relationship/enrollment, own Branch, view permission and configured leave category grant. Neither Branch membership nor a role label alone grants access. Both current and archived submitted evidence are inspectable only while this authority remains valid. Private reads revalidate authority after asynchronous storage access, validate the frozen digest/revision and current retention/availability, and zero returned buffers on denial and response completion. DTOs omit digests, scanner details and storage paths. There are no public document URLs or binary Parent downloads.

Production `protectedEvidenceRuntime` remains `null`. Upload and content retrieval return sanitized 503 when unconfigured; synthetic clean scanning and private filesystem storage are used only by isolated tests. A trusted deployment must provide private production storage, genuine scanning and approved retention. Medical integration additionally requires explicit `PARENT_LEAVE_EVIDENCE_RETENTION_POLICY_REF` and integer `PARENT_LEAVE_EVIDENCE_RETENTION_DAYS` (1–36500), with no permissive default. This validates access expiry; it does not implement a production retention-deletion scheduler. No provider or retention configuration was provisioned here.

## HTTP contract

All paths below are relative to `/api`, require canonical authentication and no-store responses, and reject unsupported query fields.

| Method/path | Contract |
| --- | --- |
| GET `/parent/me/children/:studentId/leave-applications/:applicationId/medical` | Current authorized references, independent selection revision, safe prior-cycle references |
| POST same path | Raw PDF/PNG/JPEG, maximum 10,000,000 bytes, `Content-Type`, `Idempotency-Key`; returns canonical safe evidence metadata |
| POST same path + `/associations` | Strict `{evidenceId, expectedRevision, applicationRevision, clientOperationId, action?}`; action is `associate` (default) or `remove`; returns selection revision |
| GET `/principal/parent-leave-reviews/:approvalId/medical` | Current application revision and current/prior submitted references after typed review authorization |
| GET same path + `/:evidenceId` | Authenticated bounded private binary inspection, no-store/nosniff, generic filename, current authority and frozen binding |

400 invalid input/parser limits; 401 invalid authentication; 403 wrong role/action where canonical policy returns it; 404 concealed records and missing review grants; 409 revision/operation/lifecycle conflict; 503 unavailable evidence/retention. Unexpected failures remain sanitized. Startup initializes the required association index before listen and retains all existing fail-closed index startup diagnostics.

## Guardian decision notices

The existing canonical Notification collection/inbox is reused. Approved events are `approved`, `rejected`, `changes_requested`, source/deep link `parent_leave_application`. Source revision is the genuine canonical decision revision. Exactly the original requester may receive a notice, subject to current active persisted Parent role, Branch, independently verified link and exact current enrollment matching the application's immutable provenance. No other guardian or Branch audience is added.

Preview text is generic: “A leave request was updated” and “Open the school app to view the decision available to your account.” It contains no Student name, medical reason, reviewer comment, document reference, digest, storage information or document contents. Only minimal exact navigation context is retained.

Persistence uses the source decision transaction, existing durable decision receipts and existing unique recipient/source/revision/event index. Duplicate decision replay returns before producing notices. Concurrent equivalent decisions produce one notice. A genuine later decision revision may produce one further notice. Errors before/after notice persistence roll back the notice and linked decision, approval and receipt. Publication and retrieval use current canonical guardian/enrollment checks with dependency fences. List filtering precedes totals, unread counts and pagination; detail and mark-read reauthorize. Revocation conceals historical notices without deleting audit history.

## Mobile integration and privacy

The existing Parent Leave screen now offers optional selection, bounded raw upload/progress/cancellation, explicit separate scanned-evidence association, editable-cycle removal, current/prior reference metadata and safe error/retry states. Stable upload IDs are bound to selection/content digest; record association has its own payload-bound operation ID and expected revisions. Duplicate uploads/associations are guarded. 409 clears stale association capability until intentional refresh. Current 401/403/404 clears protected metadata, receipts and local selection and disposes private resources; 401 uses the canonical logout lifecycle.

The existing Principal leave detail adds protected supporting-document inspection through the existing private native viewer. Session/account/role/Branch/child/application/revision keys and focus generations prevent stale results crossing scope. Late picker results are disposed, staged files are cleaned in finally, and private viewer resources are disposed on close/blur/unmount. No private evidence is placed in AsyncStorage or public directories. No offline mutation queue was added.

The existing Parent inbox re-reads the protected notice before navigating to the exact application/Student/enrollment. The existing leave screen checks the currently verified child/enrollment and performs the canonical protected application detail read, even when that application is outside the first history page. It does not create a second dashboard or child context.

## Corrections found during implementation

- Registered the new source in both Notification source and deep-link enums; otherwise the first decision transaction was correctly rejected by schema validation.
- Updated three old zero-notification assertions to the newly approved exact one/two-event behavior, preserving all authority/attendance assertions.
- Added strict scalar action and nonnegative revision validation; an isolated regression proves an array cannot masquerade as an association action. The complete final 19-case suite passed after this validation-only correction.
- Fixed attachment UI busy-state recovery after a successful association refresh; fenced and cleaned up late picker/staging/viewer work.
- Preserved generic parser errors for oversized and malformed medical requests.
- The attendance regression cleanup previously called every Mongoose model's guarded collection delete method. The new protected association correctly denied it. Only isolated test cleanup now uses the replica-set test database's raw collection, as existing canonical test helpers do. No production deletion guard was removed.
- Replaced an invalid test attempt to mutate the frozen evidence service with a wrapped isolated test adapter. Missing Principal review grants deliberately return canonical concealed 404, not the new test's initial 403 expectation; the exact assertion was corrected and the complete new suite rerun.

## Validation evidence

All databases were isolated synthetic MongoDB replica sets. No configured development database, Student reconciliation, normal backend startup or real medical data was used.

### Backend runtime

From `backend`:

```cmd
cmd.exe /d /c "node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\parent-leave-completion.security.test.ts tests\parent-leave-draft.security.test.ts tests\parent-leave-lifecycle.security.test.ts tests\parent-leave-review.security.test.ts tests\parent-leave-decision.security.test.ts tests\notification-inbox.security.test.ts tests\attendance-amendment.security.test.ts"
```

The corrected broad run discovered 241: 240 passed, one failed, zero skipped/cancelled, exit 1, 229465.0183 ms. Its only remaining failure was the new HTTP fixture expecting 403 instead of the canonical concealed 404 for a missing review grant. All 222 existing regression cases passed, including independent-process lifecycle races, corrections, attendance coverage and rollback. Production domain behavior was not changed to satisfy this assertion.

After correcting that exact expectation and adding the revoked mark-read assertion, the entire final new suite was executed:

```cmd
cmd.exe /d /c "node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\parent-leave-completion.security.test.ts"
```

**19/19 passed, zero failed/skipped/cancelled, exit 0, 22338.9413 ms.** These are separate executions: 222 existing cases and 19 final new cases cover 241 distinct cases; no claim is made that the earlier combined command exited 0. The earlier fixture/debugging failures are superseded, not hidden. No current runtime failure remains.

New cases cover exact owned upload/association, content-conflicting replay, invalid/quarantined evidence, independent association revision conflict, concurrent duplicate associations, private reviewer retrieval, current authority revocation during scanning/reading, immutable submitted/archive references, corrected resubmission/removal, all three notice events and concurrent replays, privacy and protected inbox counts/detail/read, both notice-write failure and post-write rollback, stale enrollment/foreign Branch, real HTTP authentication/concealment/parser bounds and production 503. Existing regression assertions preserve leave, Parent/Principal authority, routing, receipt, concurrency and attendance behavior.

### Mobile runtime

```cmd
npx jest --runInBand __tests__/leave-medical-panel.test.tsx __tests__/leave-medical-service.test.ts __tests__/parent-leave-applications.test.tsx __tests__/parent-leave-service.test.ts __tests__/principal-parent-leave-review.test.tsx __tests__/notification-inbox.test.tsx __tests__/attendance-amendment.test.tsx
```

**7 suites, 162/162 passed, zero failed/skipped, exit 0, 7.238 s.**

Tests cover exact typed API routes/raw upload headers, separate association revisions, cancellation and file validation feedback, unavailable/quarantined evidence, stable/replaced content retry IDs, duplicate taps, 409, current denials/logout, account/token/Branch/child/application stale results, picker disposal, private viewer disposal, current-cycle removal and exact notification navigation. Native picker/PDF behavior is mocked in Jest and is not device acceptance.

### Static validation

- `node_modules/.bin/tsc.cmd --noEmit` (backend working directory): exit 0.
- `node_modules/.bin/tsc.cmd --ignoreConfig --noEmit --strict --target ES2022 --module NodeNext --moduleResolution NodeNext --esModuleInterop --skipLibCheck --types node tests/parent-leave-completion.security.test.ts` (backend): exit 0.
- Scoped mobile/test TypeScript command below: exit 0 (final recheck recorded below).
- `npx eslint --max-warnings 0` with every changed TS/TSX implementation/test path explicitly enumerated from Git: exit 0 (final recheck recorded below).
- Tracked `git diff --check` plus all new-file whitespace/conflict checks: final result recorded below.

```cmd
npx tsc --noEmit --strict --target ES2022 --module ESNext --moduleResolution bundler --jsx react-native --esModuleInterop --allowSyntheticDefaultImports --allowJs --skipLibCheck --types jest --lib ES2022,DOM src/components/leave/LeaveMedicalPanel.tsx src/screens/parent/ParentLeaveApplicationsScreen.tsx src/screens/principal/PrincipalParentLeaveReviewScreen.tsx src/screens/notifications/NotificationInboxScreen.tsx __tests__/leave-medical-panel.test.tsx __tests__/leave-medical-service.test.ts __tests__/notification-inbox.test.tsx __tests__/parent-leave-applications.test.tsx __tests__/principal-parent-leave-review.test.tsx
```

A broader standalone compile that additionally included the legacy decision worker test exposed inherited import.meta/CommonJS and Node assertion overload diagnostics. A read-only virtual baseline comparison using installed TypeScript 5.9.3 found ten diagnostics in both baseline and current legacy test graphs at the same locations/codes; one message differs only in union ordering `200 | 409` versus `409 | 200`. New focused test source and backend production source compile separately. No compiler suppression, unsafe cast or root configuration change was added. Full root TypeScript PASS is not claimed; inherited root diagnostics remain in the gap register.

### Android JavaScript bundle

PowerShell:

```powershell
$env:SCHOOL_APP_RELEASE_API_ORIGIN='https://synthetic-school.example.org'
npx react-native bundle --platform android --dev false --entry-file index.js --bundle-output "$env:TEMP/parent-leave-completion.bundle" --assets-dest "$env:TEMP/parent-leave-completion-assets"
```

**Exit 0; release Android JavaScript bundle written and 19 assets copied.**

The HTTPS origin is synthetic for bundling only, not a production endpoint. No native dependency/configuration changed. Gradle/native build, emulator and physical-device execution: NOT RUN. Comprehensive Android acceptance remains deferred. No iOS implementation or acceptance is claimed.

## Remaining gates and Phase H handover

Private production storage, genuine malware scanning, approved medical retention and deployment controls, provider outage/recovery, retention deletion, reviewer authority provisioning, actual HTTPS connectivity, release signing and comprehensive Android acceptance remain separate gates. Earlier Windows EPERM symbolic-link coverage still requires a supported environment; no skipped test is relabelled passed. Existing B2-1 history prerequisites for future policy/grant writers remain documented.

Typed delegation, stranded routing cases, transport requirements, independent operational Gate/release policy and configured legacy database recovery remain in the Phase G gap register. Custody, collector, Pickup, Early Exit, QR/OTP, Gate checkout and physical-release eligibility remain unchanged. The existing attendance service alone owns leave coverage and original Teacher marks are preserved.

Phase H handover may proceed only through separately authorized work on the actual reviewed integrated baseline. These two leave-specific development gaps are resolved in this branch and await integration review; this is not full HIRA MVP or operational-school acceptance. No Phase H work began.

## Inventory, fingerprints and final Git state

Exactly 29 changed paths (27 implementation/test files and two reports). No dependency/native/configuration files changed.

- `__tests__/leave-medical-panel.test.tsx`
- `__tests__/leave-medical-service.test.ts`
- `__tests__/notification-inbox.test.tsx`
- `__tests__/parent-leave-applications.test.tsx`
- `__tests__/principal-parent-leave-review.test.tsx`
- `backend/src/app.ts`
- `backend/src/models/notification.ts`
- `backend/src/models/parentLeaveApplication.ts`
- `backend/src/models/parentLeaveMedicalEvidence.ts`
- `backend/src/routes/parent-leave-medical.routes.ts`
- `backend/src/server.ts`
- `backend/src/services/notification.service.ts`
- `backend/src/services/parent-leave-lifecycle.service.ts`
- `backend/src/services/parent-leave-medical.service.ts`
- `backend/src/services/parent-leave-notification.service.ts`
- `backend/src/services/parent-leave-resubmission.service.ts`
- `backend/src/services/parent-leave-review.service.ts`
- `backend/tests/attendance-amendment.security.test.ts`
- `backend/tests/parent-leave-completion.security.test.ts`
- `backend/tests/parent-leave-decision.security.test.ts`
- `docs/integration/phase-g-closure-report.md`
- `docs/integration/pr-g3-parent-leave-completion.md`
- `src/components/leave/LeaveMedicalPanel.tsx`
- `src/navigation/ParentNavigator.tsx`
- `src/screens/notifications/NotificationInboxScreen.tsx`
- `src/screens/parent/ParentLeaveApplicationsScreen.tsx`
- `src/screens/principal/PrincipalParentLeaveReviewScreen.tsx`
- `src/services/notifications/inboxService.ts`
- `src/services/parent/leaveMedicalService.ts`

SHA-256 of final implementation and test bytes; reports excluded to avoid self-reference. No production/mobile source changed after its applicable final validation.

| Path | SHA-256 |
| --- | --- |
| `__tests__/leave-medical-panel.test.tsx` | `e39763715976654a074194fdc0459975e55b1d36693b2afc3ac90c1c13707b56` |
| `__tests__/leave-medical-service.test.ts` | `49096b459b3a4ea6c52503dce7620d4e2fdc7c57fd524bb9b66d0e219bf170dc` |
| `__tests__/notification-inbox.test.tsx` | `a3558b1caafa60aadd44edeba691003fec8c0741f6bd7e21d329b1ffaaef76b8` |
| `__tests__/parent-leave-applications.test.tsx` | `a178efbc43333112b4b6b3251241bf167abf987fc33d704fa02e867048d94e95` |
| `__tests__/principal-parent-leave-review.test.tsx` | `797926137fcfcc395ecf149ce96394cc7c53ccdcc6d4100d041da5cd74a27839` |
| `backend/src/app.ts` | `3f4a53c1efd67c978fd382fc5f6a6bb70553ba0fbf2e221fd18374a4efafced3` |
| `backend/src/models/notification.ts` | `d6660288708b37ad8bf22ebf7aa9a0f8c84ffed1a53b778b6313ec4b748feecc` |
| `backend/src/models/parentLeaveApplication.ts` | `26af06ee3d9f1d0b63bab05f087351bd79b9759107997ac054a033114c576c95` |
| `backend/src/models/parentLeaveMedicalEvidence.ts` | `32716fa5b85ef47e6823dba538c5492ffcb14569ef19ef75531bb38a1fc122e6` |
| `backend/src/routes/parent-leave-medical.routes.ts` | `34cb0047639edaaea6f912ecc1f8182d5b670cf3c744aa3fd2ec42c15ee764ce` |
| `backend/src/server.ts` | `cb82d0b5727a6769dcf016defef5fadac4567bdfa1e65cf6772a55382a982aba` |
| `backend/src/services/notification.service.ts` | `597c2a639b9e9dee7e80127f3ce174e4da2e4f5e21b64856e5ea4ec9cb5beb44` |
| `backend/src/services/parent-leave-lifecycle.service.ts` | `d9ecc0ea9cd9b545ba417b92fd352b6720416ead9b099c5a8f88951ee872b297` |
| `backend/src/services/parent-leave-medical.service.ts` | `e2d4bcc4b99dcd3a439f0b0cd0cfc8794bddac3b69100ad5186cc83fec2145e2` |
| `backend/src/services/parent-leave-notification.service.ts` | `7cc524c1292f79d76f8e9b969c35ccf1294445a7746053b0b593b5572f25779d` |
| `backend/src/services/parent-leave-resubmission.service.ts` | `4f069ca59958dbe049725771b98878623a3cad5092e90e6daa006eaf3263156a` |
| `backend/src/services/parent-leave-review.service.ts` | `dde32b9a93acaf850b59c0072676c74d5cff79e7a67b3269cb0704ba7c1793bb` |
| `backend/tests/attendance-amendment.security.test.ts` | `23344d37304621a2bd84ab443377085ba2f975dea756fe7e9fad1573bc853b54` |
| `backend/tests/parent-leave-completion.security.test.ts` | `b88f1a97d53af1fdb8ac043e7b5e5d81f03c7bfb480d7a3ebfe683415e9cc1ea` |
| `backend/tests/parent-leave-decision.security.test.ts` | `0e628f3397b583c2b9386f5b7807573e7418ff29dd53e46c20b059c9599ed92b` |
| `src/components/leave/LeaveMedicalPanel.tsx` | `2c3c880e50ca214c27ec99dae3069fc764238ad71123644283d02f17ed458f14` |
| `src/navigation/ParentNavigator.tsx` | `1e6d8fefb0c12389d073ee2915894d1b025401cf758911b40a54927c72c21afc` |
| `src/screens/notifications/NotificationInboxScreen.tsx` | `6c51f49bd5aee5aca64abc234119d33e6b331b955c3b603aef13bd047f57f715` |
| `src/screens/parent/ParentLeaveApplicationsScreen.tsx` | `4782194bef03f04b578fe4bdd9dbb86ddcdc2264ef2285be5e375e7d8835b2f0` |
| `src/screens/principal/PrincipalParentLeaveReviewScreen.tsx` | `1be3e98079d94de09754bbda90243673aad0c3f4a0f6c3faff9747ac175165e0` |
| `src/services/notifications/inboxService.ts` | `db0eea12a2825cf75f6fca250e7c4dcfb48c4d476d72aaf309d4657ca10d0821` |
| `src/services/parent/leaveMedicalService.ts` | `5d7827853a4a7c9139cbe5988a6b53ff826a81c19a2452a00701d5cf6db6612f` |

Branch: feature/g3-parent-leave-completion. HEAD: df11ddf6a187927c73382707db87eb96d3c7664d. Exactly 29 unstaged/untracked paths, empty staging index. No commits, pushes, merges or configured database mutations. Deferred stash present, untouched. Initial fetched integration comparison was 0 ahead / 0 behind; no claim of a new live remote fetch at completion.

Final mobile/test scoped TypeScript, new backend test-source TypeScript, strict ESLint and whitespace checks passed (exit 0). Backend production TypeScript passed (exit 0).

**PASS — PARENT LEAVE COMPLETION IMPLEMENTED AND VALIDATED; REVIEWED INTEGRATION AND PRODUCTION ACCEPTANCE PENDING**
