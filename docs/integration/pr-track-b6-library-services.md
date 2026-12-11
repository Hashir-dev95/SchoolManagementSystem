# TRACK-B6 — Library, Clubs and Student Services

## Checkpoint

- Repository: `D:\SchoolManagementSystem-MVP`
- Verified integration baseline: `9fc2d067763fa0edf12d01d680edc4f3fe750971`
- Feature branch: `feature/track-b6-library-services`
- Initial feature-branch worktree and index were clean. No staging, commit, push or merge was performed.
- The feature was built on the synchronized TRACK-B5 integration checkpoint. The deferred B2-6B stash was not applied or changed.

## Delivered

- Added Branch-bound physical library catalog and reservation records. Students browse/search the active catalog, request and cancel their own eligible reservations, and read their own reservation and loan history.
- Added Principal-only, explicitly permissioned Branch-scoped catalog creation and maintenance, reservation review/rejection, manual issue and return, with due dates entered by staff. The API and UI do not prescribe a loan period.
- Inventory counters are updated transactionally. Approval checks capacity in the same transaction; issue, return and approved-reservation cancellation update counters atomically. Revision checks and unique active-reservation indexes prevent duplicate active requests and stale transitions. Catalog updates cannot reduce copies below reserved plus loaned inventory.
- Added Branch-bound activities with bounded capacity, staff creation/maintenance and review. Student registrations are unique while active, reserve capacity atomically, and can be withdrawn. Staff review records `reviewed_pending_consent`; rejection releases reserved capacity.
- No guardian-consent model or API exists in the integrated baseline. All activity registrations remain `pending_consent` or `reviewed_pending_consent`; neither route nor UI exposes a participation-ready state. This conservatively blocks both activities that require guardian consent and activities that might not require it: consent-free registration is not currently supported because the canonical rule is undefined. Student acceptance is not treated as guardian authorization.
- Added the Student Services entry point in Student navigation. Request Help opens the existing TRACK-B4 Helpdesk workflow. Transport and Hostel cards explicitly state that assignments are not connected; no assignment was fabricated or duplicated.
- No digital licensed content, fines, overdue reminders, purchasing, accounting, operational task queue, AI, Web, Desktop, iOS or new Librarian role was added.

## Security and scope

- Student endpoints require the existing authenticated Student role and resolve the persisted active actor, Branch, Student identity and unique current enrollment on every operation. Reads and mutations are restricted to that Student. Historical records remain readable to their owner; actions against stale enrollment records remain unavailable except safe cancellation/withdrawal by the same current Student identity.
- Staff endpoints require an authenticated active Principal, the new `studentServices.manage` permission, Branch middleware and a fresh service-level actor/active-Branch check. Records are queried by the persisted Branch. Cross-Branch reads are concealed.
- Capacity and inventory-changing transitions run in MongoDB transactions. Index initialization is awaited in backend server startup before listen.
- UI screens fence stale in-flight responses after scope/screen changes and prevent duplicate local submissions. UI visibility does not replace server authorization.
- The source does not enable physical release, Gate checkout, pickup activation, QR/OTP release, attendance changes or automatic custody-state clearance.

## Validation

- Backend isolated runtime command, from `backend`: `tsx --test --test-concurrency=1 tests\student-services.security.test.ts tests\student-enrollment.security.test.ts tests\helpdesk.security.test.ts tests\student-academic-read.security.test.ts`
- Result: 77 tests passed, 0 failed, 0 skipped; exit code 0. The four B6 tests cover authorized circulation, own-record privacy, one-copy concurrent approval, event capacity, consent-pending behavior, staff permission and Branch isolation. The same command includes the Student enrollment, Helpdesk and academic-read regressions.
- Mobile client contract: `npx jest __tests__/student-services-api.test.ts --runInBand` — 1 suite, 3 tests passed; exit code 0.
- Backend TypeScript: `npm run build` from `backend` — exit code 0.
- Focused backend test-source TypeScript: strict TypeScript 7 check of `tests\student-services.security.test.ts` — exit code 0.
- Strict scoped ESLint: `npx eslint --max-warnings=0` over all changed source and test paths — exit code 0, zero warnings.
- `git diff --check` — exit code 0. An explicit tracked/untracked whitespace check is included in final checkpoint validation.
- Root `npx tsc --noEmit --pretty false` — exit code 2 with 74 diagnostics in paths outside B6's changed source/test files; the filtered diagnostic check found zero B6-path diagnostics. This is not a claim that repository-wide TypeScript passes.
- Android production bundle attempt: `npx react-native bundle --platform android --dev false --entry-file index.js ...` — blocked before bundling because `SCHOOL_APP_RELEASE_API_ORIGIN` is unset and Metro requires a real HTTPS public DNS origin. No sample/fake origin was injected or persisted. No device/API connectivity or native Android build is claimed.

## Remaining acceptance requirements

- Approve and implement canonical guardian-consent and consent-requirement rules before any activity registration can become participation-ready. Until then, all activities remain pending; activities that would not require consent are also blocked because no supported consent-free contract exists.
- The Android development-mode JavaScript bundle passed using the repository-supported loopback configuration `http://127.0.0.1:5000`, supplied only to the bundle process as `SCHOOL_APP_DEV_API_ORIGIN`; exit code 0. Establish a real approved release API origin before production-mode bundle validation, then verify Android API connectivity and native acceptance in the supported environment.
- Integrate transport/hostel assignment reads only after canonical Branch/current-enrollment assignment contracts exist. Until then, the Student Services UI reports them unavailable.
- Complete focused acceptance review of this feature branch before any integration. Do not treat this report as production or school-readiness approval.

## Changed-file inventory

1. `backend/src/app.ts`
2. `backend/src/constants/permissions.ts`
3. `backend/src/constants/rolePermissions.ts`
4. `backend/src/models/libraryService.ts`
5. `backend/src/routes/student-services.routes.ts`
6. `backend/src/server.ts`
7. `backend/src/services/library-services.service.ts`
8. `backend/tests/student-services.security.test.ts`
9. `__tests__/student-services-api.test.ts`
10. `src/constants/permissions.ts`
11. `src/navigation/PrincipalNavigator.tsx`
12. `src/navigation/StudentNavigator.tsx`
13. `src/screens/principal/PrincipalStudentServicesScreen.tsx`
14. `src/screens/principal/PrincipalWorkspaceScreen.tsx`
15. `src/screens/student/StudentServicesScreen.tsx`
16. `src/screens/student/StudentWorkspaceScreen.tsx`
17. `src/services/admin/studentServices.ts`
18. `src/services/student/studentServices.ts`
19. `docs/integration/deferred-work-register.md`
20. `docs/integration/pr-track-b6-library-services.md`

## Final Git state

Branch remains `feature/track-b6-library-services`. No files were staged or committed, and nothing was pushed or merged. Final worktree status is recorded in the delivery response.

## Final checkpoint verification

- Verified branch: `feature/track-b6-library-services`; HEAD: `9fc2d067763fa0edf12d01d680edc4f3fe750971`.
- Verified 20 changed paths, with an empty index. No commit, push or merge was performed.
- Tracked and untracked whitespace check: 0 issues; `git diff --check` passed.
- The previously recorded affected backend group result remains 77 passed, 0 failed, 0 skipped. A repeat attempt in the current Codex environment stopped before test discovery because Node failed during startup with `uv_os_get_passwd returned ENOMEM`; this was an environment initialization failure, not an application test result. Manual command from `backend`:
  `node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests\student-services.security.test.ts tests\student-enrollment.security.test.ts tests\helpdesk.security.test.ts tests\student-academic-read.security.test.ts`
- The Android production bundle remains blocked until an approved real HTTPS release API origin is configured. Device and native Android acceptance remain outstanding.
- Earlier checkpoint verdict before the final source review: **PARTIAL — runtime repeat and Android/native acceptance remained environment-gated.** Superseded by the final acceptance review below.

### Initial acceptance record before the P2 correction (historical; superseded below)

- At the initial acceptance checkpoint, the Lead Engineer reported backend regression group 77/77 passed and mobile API contract suite 3/3 passed. That evidence predates the later P2 source and test correction recorded below and does not validate the corrected source. A repeat backend launch from the Codex environment failed before discovery with `uv_os_get_passwd returned ENOMEM`.
- Development Android JavaScript bundle: `npx.cmd react-native bundle --platform android --dev true --entry-file index.js --bundle-output <temporary-file> --assets-dest <temporary-directory>` — exit code 0. The process used the existing normal development loopback origin `http://127.0.0.1:5000`; no origin was persisted. This does not establish native build, installation, live API connectivity or device acceptance.
- Consent-free activities are not currently supported: all registrations remain pending consent/review, since the canonical policy for whether consent is required is absent.
## Pre-correction acceptance review — 2026-12-12 (historical; superseded below)

- At that pre-correction checkpoint, the Lead Engineer reported the four-suite backend group passed 77/77 with no skips, and the mobile API contract suite passed 3/3. The targeted production/test correction below changes the applicability of that backend result; 77/77 is historical and does not validate the corrected source. A fresh backend launch from this Codex environment failed before test discovery with `uv_os_get_passwd returned ENOMEM` and is not an application test result.
- Development-mode Android JavaScript bundle passed (exit 0) using the repository's documented normal development loopback origin `http://127.0.0.1:5000`, scoped to the bundle process only. No release origin was set or persisted. Production bundle validation, native build, device installation, live API connectivity, and physical-device acceptance remain outstanding.
- Guardian consent: the model/service support only `pending_consent` and `reviewed_pending_consent` registration states. No registration can become participation-ready. Activities that might not require consent are also blocked; there is no canonical consent-requirement or consent-free finalization contract.
- **Historical P2 finding — current enrollment was not revalidated when staff issued an approved reservation; corrected below.** In `backend/src/services/library-services.service.ts:500-518`, `manageLibraryReservation` verifies the current Student/enrollment for `approve` only. The `issue` path checks the approved status and Branch-scoped book counters but does not re-resolve the Student's current enrollment. A Student enrollment can therefore cease to be current after approval and before issue, while the Principal can still create an issued loan against the stale enrollment. Add the same exact Student/enrollment revalidation at issue time and a regression that changes enrollment between approval and issue; verify denial leaves reservation status/revision/history and inventory counters unchanged. This was an in-scope acceptance blocker at that checkpoint; see the targeted correction and current validation status below.
- Focused final inventory remains the documented 20 paths. Index is empty; no files were staged, committed, pushed or merged. Verdict: **BLOCKED — CONFIRMED MATERIAL IMPLEMENTATION DEFECT REMAINS**.

## Targeted P2 enrollment-scoping correction — 2026-12-12

- `manageLibraryReservation` now revalidates the exact Student, Branch and reservation-recorded current enrollment inside the issue transaction. It writes transaction fences to the persisted User, Branch, Student and StudentEnrollment documents, then re-resolves the scope before updating inventory or reservation state. Concurrent enrollment changes serialize through these fences; a stale scope raises the existing conflict response and the transaction makes no loan or inventory changes.
- Added `Library issue revalidates the exact current enrollment and preserves the approved reservation when enrollment changes` to `backend/tests/student-services.security.test.ts`. It creates a reservation, approves it, transfers the Student through the canonical enrollment API, attempts issue, and asserts denial plus unchanged approved reservation history/revision and reserved/loaned counters, with no issued record.
- Static checks after the correction: backend TypeScript `tsc --noEmit` exit 0; focused test-source TypeScript exit 0; strict scoped ESLint exit 0; tracked/untracked whitespace check and `git diff --check` exit 0.
- Runtime attempt: the complete four-suite backend command exited before test discovery with `uv_os_get_passwd returned ENOMEM`. The previously reported 77/77 result predates this production-source correction and is historical only. One focused B6 test was added, so the suite is expected to discover 78 cases based on that prior count, but the updated actual discovered/pass count is unavailable until the manual execution succeeds.
- Manual Windows CMD command, run from `D:\SchoolManagementSystem-MVP\backend`:
  `node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests\student-services.security.test.ts tests\student-enrollment.security.test.ts tests\helpdesk.security.test.ts tests\student-academic-read.security.test.ts`
- Prior consent limitation remains: consent-required and potentially consent-free activities both remain pending; no canonical consent-requirement rule or participation finalization exists. Production release API configuration, production bundle, native build, live API connectivity, and physical Android acceptance also remain outstanding.
- Historical pre-final-runtime state: `feature/track-b6-library-services` at `9fc2d067763fa0edf12d01d680edc4f3fe750971`; 20 changed paths; empty index. Nothing staged, committed, pushed or merged at that checkpoint. The later 78/78 runtime result is recorded below.

## Enrollment fixture failure correction — 2026-12-12

- The Lead Engineer's 78-case manual run had 77 passes and one failure. The failure was at the canonical enrollment transfer setup assertion, before the attempted library issue. The endpoint returned its sanitized 500 response (`Student enrollment operation failed; refresh and retry`).
- Root cause: the shared Student workspace helper seeds its initial enrollment with a raw isolated insert. That fixture omitted `createdBy`, which is required by `StudentEnrollment` (`studentEnrollment.ts`, `createdBy: ref('User')`, with `ref` requiring the value). The new test had normalized revision, reason, and updatedBy but omitted createdBy. The passing enrollment regression constructs the source through the canonical enrollment API, which supplies provenance.
- Correction: the new test now asserts the raw fixture lacks createdBy, normalizes that synthetic fixture with a valid Principal provenance reference plus required reason/revision fields, then still performs the enrollment change only through the canonical transfer API. No production source or enrollment transition behavior changed.
- Test count remains 78; the previous actual run was 77 passed / 1 failed. Post-correction focused execution was attempted but failed before test discovery with `uv_os_get_passwd returned ENOMEM`; the full group was not rerun. Therefore no post-correction runtime pass is claimed.
- Post-correction static validation: backend TypeScript exit 0; focused test-source TypeScript exit 0; strict scoped ESLint exit 0; tracked/untracked whitespace and `git diff --check` exit 0.
- Focused Windows CMD command from `D:\SchoolManagementSystem-MVP\backend`:
  `node_modules\.bin\tsx.cmd --test --test-name-pattern="Library issue revalidates the exact current enrollment" --test-concurrency=1 tests\student-services.security.test.ts`
- Complete Windows CMD regression command from `backend`:
  `node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests\student-services.security.test.ts tests\student-enrollment.security.test.ts tests\helpdesk.security.test.ts tests\student-academic-read.security.test.ts`
- Git remains on `feature/track-b6-library-services` at `9fc2d067763fa0edf12d01d680edc4f3fe750971`; exactly 20 changed paths, empty index, no staging/commit/push/merge. Guardian-consent policy, approved production API origin, production bundle, live API connectivity, and native Android acceptance remain outstanding.


## Final acceptance — 2026-12-12

- Final complete affected backend runtime command, from `backend`: `node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests\student-services.security.test.ts tests\student-enrollment.security.test.ts tests\helpdesk.security.test.ts tests\student-academic-read.security.test.ts`.
- Actual result: 78 tests, 78 passed, 0 failed, 0 skipped, 0 cancelled; exit code 0; duration 35917.0091 ms. This run included the corrected synthetic fixture and current production issue-time enrollment fences.
- Confirmed regression behavior: the canonical enrollment transfer succeeds after a reservation is approved; issue against the recorded old enrollment returns conflict; approved reservation status, revision and history and reserved/loaned counters remain unchanged; no issued loan appears. The existing valid issue, return, cancellation, concurrent copy approval, and guardian-consent fail-closed cases also passed.
- Exact fixture root cause: the shared isolated workspace helper raw-inserts an enrollment without required `createdBy`; the canonical transition validates the field and its route sanitizes the ValidationError as HTTP 500. The test now explicitly detects this incomplete synthetic row, normalizes its required provenance/revision/reason fields, then uses the canonical transfer endpoint. Production enrollment transition code was not changed for this fixture failure.
- Backend TypeScript, focused test-source TypeScript, and strict scoped ESLint passed with exit code 0 after the source/test correction. `git diff --check` and tracked/untracked whitespace checks pass. The root project TypeScript baseline remains 74 diagnostics outside changed B6 paths; this is not a project-wide TypeScript pass.
- Android development-mode JavaScript bundle passed earlier (exit 0) with the process-scoped repository-supported loopback development origin. Production release API origin, production bundle, live API connectivity, native build/installation, and physical Android acceptance remain outstanding. Guardian consent/finalization and canonical Transport/Hostel assignments remain deferred; consent-free activities are also blocked until the consent-requirement contract exists.
- The 20-path inventory is unchanged. The runtime evidence corresponds to the final implementation and test source; only completion documentation changed after the run.
- Final acceptance verdict: **PASS — ONLINE TRACK-B6 SCOPE READY FOR COMMIT AND PUSH; PRODUCTION AND NATIVE ACCEPTANCE REMAIN DEFERRED**.
