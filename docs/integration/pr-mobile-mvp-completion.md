# Consolidated Mobile MVP Completion — Active Checkpoint

**Status: PARTIAL — H-FIN-1 implemented and focused validation passed; remaining policy, provider, and acceptance gates remain open.**

## Git checkpoint

- Synchronized B7 integration baseline: `fda848cc703d856b07ac11b2df9c5d151752a0ef` (B7 PR #36 is in the local `integration/team-merge` ancestry; the branch was fast-forward synchronized with 0/0 divergence before feature work).
- Active branch: `feature/mobile-mvp-completion`.
- Logical checkpoint commits: `6c617a64` (`feat(finance): resume scoped employment payroll and payslips`), `2c8a79cc` (`fix(finance): reuse staff self-service for payroll statements`), `7f5f984a` and `d5136a73` (documentation/build and device-acceptance evidence). At the start of this continuation, HEAD was `d5136a7304b1eb7478eb89e67f97148be2f0ceda`, tracking origin, with a clean worktree. The earlier claim that the final build report was unstaged was stale; it is committed. Track A, Faraz Reference, configured Atlas data, isolated database records, detached worktrees, and checkpoint stashes were preserved.

## Completed in this checkpoint: H-FIN-1 employment, compensation, payroll liability, and own payslip

The compatible H-FIN-1 implementation was selectively carried from the preserved Track A checkpoint into this branch; the Track A checkout itself was not changed. It adds canonical User/Branch/session-bound employment and compensation lifecycle endpoints, bounded monthly payroll preparation and approval into immutable liability records, owner payslip reads, capability discovery, and the required index initialization before backend listen. The mobile screen is integrated with Finance, Principal, and selected-Branch Super Admin workspaces. The owner-only salary-statement projection is integrated into the existing Teacher Staff Self-Service → Payslips tab, alongside its protected payslip document flow.

The H-FIN implementation keeps schemas and protected model instances private to its service module. Runtime tests cover isolated synthetic lifecycle operations, write guards, capability denial, owner payslip access, idempotent replay, and zero-net liability behavior. No payment or payout is sent or recorded. No real employee, compensation, payroll, or financial records were accessed.

### Confirmed defects corrected

1. Transaction-time authorization passed an ObjectId into the strict canonical Branch ID parser; it now passes its canonical hex string without relaxing validation.
2. Several mutations supplied payroll/employment record IDs to the helper that locks affected User identities. Those incorrect locks were removed; the service resolves and locks the employee User inside the transaction.
3. Own-payslip list/detail reads lacked the explicit persisted `staff.payslip.viewOwn` capability check. Both now enforce it, and retain exact authenticated-user ownership.
4. Legacy payslip collision detection was Branch-local. The compatibility check now detects a same-User/same-period legacy record across Branch history; isolated regression asserts the rejected approval creates no liability items.
5. Payroll validation now appends a distinct `validated` history event rather than mislabeling validation as submission.
6. A Mongoose v9 collection-hook callback mismatch caused a `next is not a function` failure; the guard now uses supported synchronous pre-hooks.
7. Two negative authorization fixtures failed request validation before reaching authorization; valid synthetic reasons now ensure those cases exercise their intended 403 contract.
8. Writable model exports were removed; isolated tests verify model write attempts outside the authorized service transaction are rejected.
9. The H-FIN payslip projection was initially added as a separate Teacher route. Review found an existing canonical Staff Self-Service payslip tab and protected file opener, so the duplicate route was removed. The H-FIN statement projection now appears in that existing tab after server capability discovery; it shows period and amounts, omits internal identifiers, states that payment is not recorded, and discards stale responses. Existing protected document opening remains unchanged.

## Actual validation

| Check | Result |
| --- | --- |
| Backend runtime: `cmd.exe /d /c "node --import tsx --test --test-concurrency=1 tests\hfin1-payroll.security.test.ts"` from `backend` | **5 passed, 0 failed, 0 skipped, exit 0**; isolated MongoDB replica-set fixtures |
| H-FIN mobile Jest: `npm test -- --runInBand __tests__/hfin1-payroll-screen.test.tsx __tests__/hfin1-payroll-service.test.ts` | **2 suites, 6 tests passed, exit 0** |
| Teacher navigation/workspace Jest: `npm test -- --runInBand __tests__/teacher-screens.test.tsx __tests__/teacher-navigation.test.tsx` | **2 suites, 22 tests passed, exit 0** |
| Existing Finance and Principal regression Jest: `npm test -- --runInBand __tests__/finance-workspace.test.tsx __tests__/finance-service.test.ts` and `npm test -- --runInBand __tests__/principal-approval-context.test.tsx` | **3 suites, 70 tests passed, exit 0** (61 Finance; 9 Principal). Principal route inventory was updated for the newly registered `Hfin1Payroll` screen. |
| Existing Staff Self-Service plus H-FIN owner payslip integration: `npm test -- --runInBand __tests__/hfin1-owner-payslips-panel.test.tsx __tests__/staff-self-service.test.tsx` | **2 suites, 25 tests passed, exit 0**; focused TypeScript and strict ESLint for the panel, host screen, and focused test both exit 0 |
| Backend TypeScript: `backend\node_modules\.bin\tsc.cmd --noEmit --pretty false` | **exit 0** |
| Focused backend test-source TypeScript | **exit 0** using `backend\node_modules\.bin\tsc.cmd --ignoreConfig --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext --types node --strict --esModuleInterop --skipLibCheck tests\hfin1-payroll.security.test.ts` |
| Scoped strict ESLint for changed H-FIN backend/mobile sources and tests | **exit 0** using the workspace ESLint executable for backend paths and strict zero-warning lint for mobile paths |
| `git diff --check` | **exit 0** |
| Full root TypeScript | **exit 2, 338 output lines**; no diagnostic matched an H-FIN/Teacher changed-source-path filter |
| Earlier focused mobile TypeScript attempt | **exit 1** from transitive repository diagnostics at `AuthNavigator.tsx:14`, `CounselorNavigator.tsx:13`, `FinanceNavigator.tsx:12`, `GateStaffNavigator.tsx:19`, `PrincipalNavigator.tsx:83`, `StudentNavigator.tsx:52`, `SuperAdminNavigator.tsx:44` (required navigation `id` props), and `TimetableAdminScreen.tsx:323` (`beforeRemove` event typing). The final changed payslip panel, host screen and focused test now type-check together with exit 0. |

The sandbox Node runner first failed before loading tests with `uv_os_get_passwd returned ENOMEM`. The same suite then executed through the supported Windows CMD path and passed; the ENOMEM attempt is not counted as a test failure or success.

### Consolidated Android build validation

- Development Metro bundle: PowerShell command `$env:SCHOOL_APP_DEV_API_ORIGIN='http://127.0.0.1:5000'; $bundle=Join-Path $env:TEMP 'mobile-mvp-completion.android.bundle'; $assets=Join-Path $env:TEMP 'mobile-mvp-completion-assets'; & .\node_modules\.bin\react-native.cmd bundle --platform android --dev true --entry-file index.js --bundle-output $bundle --assets-dest $assets` — **exit 0**. The origin was process-scoped; the bundle and assets are temporary build artifacts, not committed.
- Native debug build: PowerShell set `GRADLE_USER_HOME` to `%TEMP%\hira-mobile-mvp-gradle`, `ANDROID_USER_HOME` to `%TEMP%\hira-mobile-mvp-android`, and both `ANDROID_HOME`/`ANDROID_SDK_ROOT` to `D:\AndroidSdk`, then ran `android\gradlew.bat assembleDebug` — **BUILD SUCCESSFUL, exit 0**, Gradle 9.3.1. Build emitted Android SDK XML version 4 compatibility warnings and Gradle deprecation warnings; no source or package versions were changed.
- Verified debug APK: `android\app\build\outputs\apk\debug\app-debug.apk`, 237,392,167 bytes; SHA-256 `FDEB1C0F7AB11AE96ED9FD50710F5C13D852FB6376289B69DDE77BAEBD3D5072`. This debug artifact relies on Metro and a development backend configuration; it is not a standalone or production release.
- Device access: ADB enumeration could not run in this execution context. The configured `D:\AndroidSdk\platform-tools\adb.exe` attempted to create `\\.android` and returned permission denied because the process had no authorized Windows user-home context. No device was enumerated, APK installed, application launched, or live device-to-backend call verified. No new ADB key, OS setting or persistent user profile was changed.

The previous Teacher/Student/Principal/Super Admin device smoke evidence is historical and remains limited to the prior checkpoint. This final debug build and temporary bundle are not physical-device acceptance. Parent/Finance, H-FIN payslips, all other remaining workflows, localization/RTL/accessibility device checks and production release validation remain pending.

An additional unchanged Parent pickup-navigation regression suite was included as a compatibility probe. Its two Parent workspace actions fail because the test mocks `parentService.children()` as an empty list and never selects a verified child; the current workspace correctly exposes child-scoped actions only after selection. No Parent source was changed. This stale-fixture test issue remains outside the H-FIN checkpoint and is not represented as a passing test. The suite’s other assertions passed. The Principal route-inventory assertion was updated for `Hfin1Payroll`; its focused suite then passed 9/9.

## Reused / already integrated requirements

- TRACK-B1 through B7 learning, localization, accessibility, Helpdesk, study-tool, appointment, library, and service workflows remain integrated; no completed module was rebuilt.
- Existing Finance fee, collection, manual payment and reconciliation screens/services remain the canonical fee subsystem. Existing Parent fees/checkout APIs remain the payment path. This checkpoint did not add installment, discount, refund, expense, or payout writers.
- Existing Principal approvals, Branch scoping, current persisted actor/session validation, authenticated API client, and role navigation are reused.
- Existing live-classroom session APIs and RTC client are present. Recording publication/playback and authenticated recording storage are absent; the live provider has configuration requirements. These are recorded as deployment/policy gates rather than simulated.
- Existing Principal task assignment and Gate task foundations remain the task workflows. Transport assignments and Student travel APIs were not found in the current canonical surface; no client-side substitute or inferred location was added.

## Explicit blockers and limits

- **Finance/Parent account provisioning:** the earlier checkpoint lacked authenticated creation. The current provisioning path creates only Parent or Finance logins through the canonical password-hashing service. Parent creation does not establish a verified child relationship. Finance creation requires an explicit deployment-approved Super Admin/Branch pair and is denied without it. The independent guardian verification contract and Finance provisioning approval remain outstanding for school use.
- **H-FIN-1 policy/deployment:** compensation component allow-list and action grants require trusted deployment configuration. Payslip PDF/download compatibility, payroll release semantics beyond the implemented approved owner statement, and adult financial engineering review remain outstanding. The code creates no payout.
- **H-FIN-2 through H-FIN-4:** expense category/payee/approval policy, disbursement recovery and provider contracts remain gated by the preserved Phase H architecture; no expense/payout/provider workflow was invented.
- **Fees:** real online payment provider remains unconfigured; no client redirect or screenshot can confirm payment. Installment, discount, and refund request/review flows are absent and need their typed, approved financial request contracts.
- **Account recovery:** configured Atlas `students.userId_1` reconciliation remains blocked on authoritative identity mapping, backup, reviewed manifest, dry run, and explicit approval. No Atlas access or mutation occurred.
- **Consent/offline:** guardian digital consent, B6 participation finalization, encrypted offline attendance, and persistent offline learning remain disabled pending approved policy and supported Parent provisioning.
- **Transport/travel:** no canonical transport/hostel assignment or Student travel timeline contract is available. Do not infer physical location from schedules or academic status.
- **Live recordings / providers:** approved recording policy, publication/storage controls and provider configuration are not present. No fake recording or playback success is presented.
- **Other acceptance:** physical Android acceptance for every role/workflow, Parent and Finance workflows, all Urdu strings, RTL after restart, accessibility/text scaling, and final release-origin/signing checks remain for consolidated final acceptance. The root TypeScript check was subsequently corrected in the fixture checkpoint below. Debug execution would not establish production readiness.
- **Out of scope:** Web, Desktop, iOS, AI, business automation and real financial execution remain assigned or excluded as specified in the master prompt.

## Exact changed-file inventory

### Backend

- `backend/src/app.ts`
- `backend/src/server.ts`
- `backend/src/routes/hfin1-payroll.routes.ts`
- `backend/src/services/hfin1-payroll.service.ts`
- `backend/tests/hfin1-payroll.security.test.ts`

### Mobile source

- `src/navigation/FinanceNavigator.tsx`
- `src/navigation/PrincipalNavigator.tsx`
- `src/navigation/SuperAdminNavigator.tsx`
- `src/screens/finance/FinanceWorkspaceScreen.tsx`
- `src/screens/finance/Hfin1PayrollScreen.tsx`
- `src/screens/principal/PrincipalWorkspaceScreen.tsx`
- `src/screens/superAdmin/SuperAdminBranchDetailsScreen.tsx`
- `src/screens/teacher/TeacherSelfServiceScreen.tsx`
- `src/screens/teacher/Hfin1OwnerPayslipsPanel.tsx`
- `src/services/finance/hfin1PayrollService.ts`

### Tests

- `__tests__/hfin1-payroll-screen.test.tsx`
- `__tests__/hfin1-payroll-service.test.ts`
- `__tests__/principal-approval-context.test.tsx`
- `__tests__/hfin1-owner-payslips-panel.test.tsx`

### Documentation

- `docs/integration/deferred-work-register.md`
- `docs/integration/pr-mobile-mvp-completion.md`

**Historical H-FIN inventory:** the initial implementation and follow-up were committed in `6c617a64` and `2c8a79cc`; subsequent documentation checkpoints are `7f5f984a` and `d5136a73`. The prior statement that follow-up/report changes were still unstaged is superseded by the clean branch state verified at `d5136a73`.

## Checkpoint disposition

H-FIN-1 is implemented in this consolidated feature branch and its focused backend/mobile regressions and applicable backend static checks pass. This does not close Phase H, financial implementation/review approval, full HIRA functional coverage, native Android acceptance, configured Atlas recovery, or production readiness. Continue only with requirements whose canonical contracts and authority are already established; retain the blocked rows in the deferred-work register.

**PARTIAL — CONSOLIDATED MOBILE MVP WORK REMAINS**

## Consolidated continuation checkpoint — Principal and Super Admin usability

**Baseline:** `d5136a7304b1eb7478eb89e67f97148be2f0ceda` on `feature/mobile-mvp-completion`, tracking `origin/feature/mobile-mvp-completion`; index was empty. This slice addresses the confirmed navigation and directory gaps without changing Principal review authority.

- Added authenticated `GET /api/admin/principals?branchId=...&search=...&status=all|active|inactive&beforeId=...`. The route requires the existing Super Admin role and `PRINCIPALS_MANAGE`; the service independently checks the current persisted active global Super Admin, validates the selected Branch, returns only that Branch's Principal accounts, escapes literal search, bounds pages to 50, and projects only safe identity/status fields. No provisioning or other write operation was added.
- Added a Principal directory under Super Admin → Administration. Branch selection precedes requests; search/status filters and cursor paging call the server API. Home no longer carries the long Branch list. Principal create, Branch permission gates and existing Branch details remain on their canonical flows.
- Reordered the Principal overview to put active student, class/section, attendance, outstanding fee and approval summaries first. Moved crowded module shortcuts into permission-filtered, searchable navigation; added explicit tab accessibility labels. Existing dashboard and approval APIs remain authoritative.
- Focused runtime: `admin-principal-directory.security.test.ts` **4/4 passed**; `principal-authorization.security.test.ts` **50/50 passed**, including Branch isolation, permission gating, dashboard/inbox authority and non-disclosure. Focused Jest: **7 suites / 65 tests passed**, covering directory, navigation, dashboard summaries, custody-policy navigation, existing Principal approval context/attendance and Teacher provisioning. No physical-device test was performed for this slice.
- Static validation: backend source TypeScript **exit 0**; focused TypeScript for the new backend test **exit 0**; strict scoped ESLint **exit 0**; `git diff --check` **exit 0**. Focused TypeScript over the pre-existing `principal-authorization.security.test.ts` reports 15 Mongoose ObjectId/`never` diagnostics in fixture lines 87–109; compiling the unchanged HEAD copy produced the identical diagnostics. The current one-line addition to the expected zero-count approval categories introduces no TypeScript diagnostic. This is inherited test-source debt, not a production-source failure.

Exact source/test paths in this slice: `backend/src/routes/admin.routes.ts`, `backend/src/services/principal.service.ts`, `backend/tests/admin-principal-directory.security.test.ts`, `backend/tests/principal-authorization.security.test.ts`, `src/navigation/SuperAdminNavigator.tsx`, `src/screens/principal/PrincipalDashboardScreen.tsx`, `src/screens/principal/PrincipalWorkspaceScreen.tsx`, `src/screens/superAdmin/PrincipalDirectoryScreen.tsx`, `src/screens/superAdmin/SuperAdminDashboardScreen.tsx`, `src/services/admin/adminService.ts`, `src/services/principal/principalService.ts`, `__tests__/custody-policy-navigation.test.tsx`, `__tests__/principal-attendance.test.tsx`, `__tests__/principal-dashboard-summary.test.tsx`, `__tests__/principal-directory.test.tsx`, and `__tests__/principal-workspace-navigation.test.tsx`. The 18-path Principal/Super Admin slice, including this report and deferred register, was committed as `18a5c14` (`feat(admin): improve Principal and Super Admin workspaces`).

The underlying Principal APIs already cover the previously unobservable inbox/detail path using isolated valid fixtures; the authenticated Principal security suite and existing `principal-approval-context` mobile suite passed. An empty real inbox is not reported as a defect, and no pending approval data was manufactured. Remaining account provisioning, consent, production providers, Atlas identity recovery, device-wide workflow acceptance and other listed gates remain deferred.
## Consolidated continuation checkpoint — assigned Teacher school-support tasks

This checkpoint adds the applicable assigned-staff support-task flow using the existing `PrincipalTask` model, assignment service, status vocabulary and immutable-attribution history. The Teacher enters it from Tasks → Assigned school support tasks.

- Added `GET /api/teacher/assigned-support-tasks`, `GET /api/teacher/assigned-support-tasks/:taskId`, and `PATCH /api/teacher/assigned-support-tasks/:taskId`. Only an authenticated, active Teacher with a current session and Branch can read; list/detail require an exact current `assignedTo` match and Branch. Foreign or reassigned tasks are concealed. Filters are strict. The staff response DTO omits internal Branch/creator/assignee/database revision identifiers while returning title, status, timing, action history, assigned-by display name and server-derived capabilities.
- Assigned Teachers may only `start` or `complete` their own active task. Existing Principal assignment, detail and `cancel` behavior remains unchanged. Mutations reuse the existing replica-set transaction and Branch/actor/session fences with task state/revision CAS; stale or duplicate actions conflict. Completion is confirmed in the UI and duplicate in-flight actions are guarded. The UI refreshes server state on conflicts, never replays the action, and drops responses across screen focus/account changes. No maintenance-worker role or assignment authority is present in the canonical model, so no maintenance role was invented.
- A 128-case backend regression command initially identified one stale expected permission snapshot: the test expected Super Admin to inherit Gate operational, Principal custody-review and Counselor permissions which the current canonical backend role policy intentionally excludes. The regression now asserts those exclusions and compares the full Super Admin list with the current explicit Gate allowlist and existing exclusions. No production permission was expanded or removed.
- Validation: assigned-task isolated MongoDB runtime **5/5 passed**; affected Principal write/commit-authority plus assigned-task group **128/128 passed, zero failed/skipped, exit 0**; focused mobile **11 suites / 91 tests passed**; backend TypeScript **exit 0**; focused TypeScript for the new backend security suite **exit 0**; focused mobile TypeScript over the new screen, service, navigation and Principal permission mirror **exit 0**; strict scoped ESLint **exit 0**; final staged whitespace check **exit 0**. The changed existing `principal-write.security.test.ts` has one inherited focused TypeScript diagnostic at line 722; compiling the unchanged HEAD copy produces the identical diagnostic. The final-source permission-snapshot regression was rerun and passed 1/1. No physical Android test or native build was run in this slice.
- The preceding Principal/Super Admin UI/API checkpoint is committed as `18a5c14`. This assigned-task slice is committed as `feat(teacher): add assigned school support task queue`.

Package 2 source/test paths: `backend/src/app.ts`, `backend/src/routes/teacher-assigned-support-task.routes.ts`, `backend/src/controllers/principal-task.controller.ts`, `backend/src/services/principal-task.service.ts`, `backend/src/utils/principal-write.validation.ts`, `backend/tests/teacher-assigned-support-tasks.security.test.ts`, `backend/tests/principal-write.security.test.ts`, `src/constants/permissions.ts`, `src/navigation/TeacherNavigator.tsx`, `src/screens/teacher/TeacherWorkspaceScreen.tsx`, `src/screens/teacher/TeacherTasksScreen.tsx`, `src/screens/teacher/TeacherSupportTasksScreen.tsx`, `src/services/teacher/assignedSupportTaskService.ts`, `__tests__/teacher-navigation.test.tsx`, `__tests__/teacher-support-tasks.test.tsx`, and `__tests__/teacher-support-task-service.test.ts`. The Principal workspace permission-filtered shortcut surface was part of the preceding committed slice; this package only added the corresponding client permission constants and Teacher task integration.

## Remaining eligible work-package disposition

- **Account provisioning:** Parent/Finance remains blocked on school-authorized provisioning and verified Parent-child relationship establishment; no link, OTP authority or account was fabricated.
- **Academic/manual workflows:** existing TRACK-B1–B7 features, class/roster, Teacher timetable/substitute acknowledgment, lessons, homework/quizzes, review, results, study tools, appointments, Helpdesk, library/services, settings and canonical Principal task assignment are reused. The focused Principal and Teacher navigation/regression checks above pass.
- **Live recordings, published exam calendar, transport/hostel, Parent travel timeline and maintenance-role queue:** no approved recording provider/policy, canonical published exam schedule, transport assignment/travel contract, or maintenance role/assignment authority exists in the integrated interfaces. These stay unavailable and are not simulated.
- **Manual finance:** existing fee/payment/manual reconciliation and the H-FIN-1 checkpoint remain as documented; installments, discounts/refunds, expenses, payout and provider operations stay blocked on their approved contract, H-FIN engineering review or provider dependencies.
- **Final acceptance only:** production providers, configured Atlas identity recovery, Parent/Finance account provisioning, all-role physical Android workflows, RTL/accessibility/device checks, bundle/APK/release origin and root TypeScript debt remain open. No native device acceptance is inferred from Jest or static validation.

## Teacher Android exploratory findings — targeted source correction (2026-12-14)

The engineer's exploratory physical-device report was **4 PASS, 5 FAIL, 10 unverified/N/A**. The tested Metro/backend source was not established as the latest checkpoint, so the findings were traced against the current committed source. This correction was validated in automated UI tests only; the phone was not available for a new device run.

- **Attendance editor and correction navigation:** both were already implemented and authorized: Home's pending queue opens an assigned occurrence; Timetable → period detail opens attendance; each student row opens the existing attendance review/correction screen. Home now links directly to assigned classes, timetable and attendance sessions, and the per-student control is labeled `Review attendance and correction options`. The correction remains subject to server capability and approval; attendance marks are not made editable by this navigation change.
- **Homework and quiz creation:** existing lesson-linked screens and APIs were present. A teacher selects Class Academics → Lessons and opens an existing lesson; a new lesson requires the published syllabus. The Class Academics landing panel now states those prerequisites and offers a direct Lessons/Homework/Quizzes action. No lesson-independent create API or fabricated syllabus was added.
- **Notice audience deselection:** confirmed defect. Tapping the selected class now clears the audience, visibly labels selected/deselectable state, invalidates any preview, and requires a new valid audience before preview or send. Source inspection found a second defect in the same flow: with no selected audience, the handler returned before displaying validation. The guard was corrected to report the missing class and keep the request unsent. Regression covers deselect, denied preview without context, then explicit reselection and successful preview.
- **Appointment slot feedback:** server-confirmed success and validation/conflict errors already existed, but success appeared only in the general page banner, which may be offscreen after closing the form. Success is now repeated in the Slots & meetings section. Existing service behavior still determines the result; tests cover successful confirmation and 409 without success.
- **Live classroom and recording library:** the live route, provider preview, authorization errors and unavailable-media feedback already exist. A missing current/next period disables Go Live with an explicit empty state; configured provider/permission failures are displayed after navigation. The reported device click failure could not be reproduced from source alone, so no live-start behavior was weakened or rewritten. The API has no recording library/read contract, and approved recording-provider prerequisites remain absent; recordings remain unavailable.
- **Reported empty academic records:** current screens distinguish empty timetable, syllabus, lesson, homework/review, catch-up and result data from loading/error states. No current isolated-runtime record inventory was examined because the exploratory device/runtime was not reattached and the shared backend/Metro were left undisturbed. Therefore the reported empty data is not claimed as a passed end-to-end workflow or attributed to a specific fixture/context/auth defect. Isolated synthetic fixtures remain required for final data-backed acceptance.
- **Other Teacher findings:** existing roster has name/admission search; Marks, timetable, lesson plans, attendance, notification category/quiet-hour preferences and the H-FIN-1 own-payslip panel remain wired to their existing scoped services. Payslips continue to state payment status is not recorded and availability does not establish payment. New static Teacher guidance and actions use the existing English/Urdu exact-label catalog; no localization framework or account-specific preference change was added. No new staff authority, payment behavior, recording, attendance, appointment or academic record producer was added.

**Validation:** after the final source and localization edits, focused Jest for Teacher Home, academics, communications and attendance: **4 suites / 91 tests passed**; Staff Self-Service: **1 suite / 23 tests passed** (114 passing tests total across the two invocations). Scoped TypeScript with `--allowJs`, modern target and all changed mobile source/test paths including `src/localization/catalog.ts`: **exit 0**. Strict scoped ESLint (`--max-warnings 0`) for the same changed source/test set: **exit 0**. Final `git diff --check`: **exit 0**. The first combined five-suite run timed out its first Staff Self-Service test at 5 seconds; the isolated rerun of that complete suite passed **23/23**. No Android build or physical-device retest was performed.

**Changed paths in this correction:** `src/localization/catalog.ts`, `src/screens/teacher/TeacherHomeScreen.tsx`, `src/screens/teacher/TeacherWorkspaceScreen.tsx`, `src/screens/teacher/TeacherClassesScreen.tsx`, `src/screens/teacher/TeacherAcademicScreen.tsx`, `src/screens/teacher/TeacherAttendanceScreen.tsx`, `src/screens/teacher/TeacherNoticeScreen.tsx`, `src/screens/teacher/TeacherSelfServiceScreen.tsx`, `__tests__/teacher-home.test.tsx`, `__tests__/teacher-academic.test.tsx`, `__tests__/teacher-attendance.test.tsx`, and `__tests__/teacher-communications.test.tsx`. `__tests__/staff-self-service.test.tsx` was run but not changed. Native/device acceptance remains in the final consolidated gate.

## HIRA page 70 — account device-session self-service (2026-12-14)

Added authenticated `GET /api/account/device-sessions` and `POST /api/account/device-sessions/:sessionId/revoke`, reusing the canonical `Session` records. Each request revalidates the active persisted account, role and current session. Queries are scoped to the authenticated User and role; a foreign session returns a concealed 404. The current session cannot be revoked through this endpoint and must be ended through Sign out. Secondary-session revocation is transactional and idempotent. DTOs exclude tokens, user identity, revocation actor and Branch information; the model has no hardware/device identifier. The API returns an opaque owned-session ID needed for revocation, but the UI does not display it. Cache is disabled. Unsupported query/body fields and malformed IDs are rejected.

The existing shared Settings screen now lists the signed-in account's app sessions, provides explicit confirmation before revocation, refreshes from the server afterward and fences stale responses across account/token changes. Because the canonical session model has no hardware identifier, the screen describes sign-ins and revokes a session token rather than claiming to identify a physical device. It does not expose raw session IDs in the display. The existing English/Urdu catalog is reused.

**Validation:** isolated backend device-session security suite **6/6 passed**, including eight supported account roles, inactive/unauthenticated access, foreign-session concealment, current-session protection, idempotent revocation and invalidation on the next request. Existing Teacher notification/session security regression **33/33 passed**. Mobile Settings and localization tests **2/2 passed**. Backend source TypeScript, focused backend test-source TypeScript, scoped mobile TypeScript, strict ESLint and whitespace checks all exited 0. The backend tests ran against `MongoMemoryReplSet`; no configured database or external provider was used.

**Remaining page-70 requirements:** verified Parent contact correction/change review is still unavailable because the repository has no established contact-verification and review-authority contract; no contact fields were changed. Parent notification channel/quiet-hour delivery remains unavailable until supported delivery providers and their policy are configured. This checkpoint does not claim full HIRA page-70 acceptance or physical Android acceptance.

**Changed paths in this checkpoint:** `backend/src/app.ts`, `backend/src/routes/account-device-session.routes.ts`, `backend/src/services/account-device-session.service.ts`, `backend/tests/account-device-session.security.test.ts`, `src/components/settings/LanguageSettingsScreen.tsx`, `src/components/settings/DeviceSessionsSection.tsx`, `src/services/deviceSessionService.ts`, `src/localization/catalog.ts`, `__tests__/device-sessions-settings.test.tsx`, `docs/integration/deferred-work-register.md`, and this report.

## Account provisioning and delivery recovery

The Super Admin workspace now creates Parent and Finance logins through authenticated, strict, Branch-scoped endpoints. Parent creation uses the existing password hashing and User service and creates no guardian link. The isolated runtime verified a synthetic Parent login, an empty verified-child list and a 403 for Finance provisioning. The private credentials file is outside Git. No configured Atlas connection was used.

Finance creation is disabled unless `FINANCE_ACCOUNT_PROVISIONERS_JSON` contains an approved array of `{ "userId": "<global-super-admin-id>", "branchId": "<active-branch-id>" }` pairs. Invalid, duplicate or absent entries deny access. School management must approve each pair and the existing Finance role capabilities `finance.view`, `finance.fees.manage`, `finance.payments.record` and `finance.payments.verify`. This setting grants account provisioning only; it does not establish any Phase H action grant. Synthetic tests exercised an approved pair in an owned in-memory replica set. No persistent Finance account was created without approval.

Run `node scripts/mobile-isolated-backend.cjs --check` to verify the existing local `rsMobileDev` primary at `127.0.0.1:27018`. Set a private `MOBILE_DEV_JWT_SECRET` of at least 32 bytes in the process environment and run `node scripts/mobile-isolated-backend.cjs` to start the isolated backend on loopback port 5000. The wrapper overrides the database target, skips `.env` and verifies the replica-set identity before startup. Restarting with a different secret invalidates existing sessions. The documented local MongoDB startup prerequisites remain in the deferred register.

The original B8 definition was not found in the available roadmap documents or Git documentation history. Its scope remains unverified. The Phase H master architecture and implementation roadmap identify approval gates for expense types/payees, categories, budget and evidence thresholds, scoped action/amount grants, separation of duties, payout-channel and partial-success rules, uncertain outcomes, returns/reopening, retention and provider recovery. School finance/product owners must approve those decisions before the dependent writes. H-FIN-3 also requires accepted H-FIN-1/2 liabilities, and H-FIN-4 requires synthetic recovery evidence. No provider, payment or payout was enabled. Guardian verification, consent, transport/hostel assignment authority and operational release remain independently gated.

Provisioning commit `e39056202c3abcce8be4cefd79e95cccf18acb12` contains `backend/src/constants/permissions.ts`, `backend/src/routes/admin.routes.ts`, `backend/src/services/account-provisioning.service.ts`, `backend/src/services/teacher-provisioning.service.ts`, `backend/tests/account-provisioning.security.test.ts`, `src/constants/permissions.ts`, `src/localization/catalog.ts`, `src/navigation/SuperAdminNavigator.tsx`, `src/screens/superAdmin/AccountProvisioningScreen.tsx`, `src/screens/superAdmin/SuperAdminDashboardScreen.tsx`, `src/services/admin/adminService.ts`, and `__tests__/account-provisioning.test.tsx`.

Focused validation passed 3/3 provisioning security tests, 2/2 provider timeout tests, 3/3 affected Gate/timetable tests, and 5/5 mobile provisioning/Principal directory tests. Backend TypeScript, focused backend test TypeScript, scoped mobile TypeScript and strict scoped ESLint passed. The initial root TypeScript command exited 2 with 67 diagnostics in eight existing backend test files. A subsequent fixture correction resolved those diagnostics and the unchanged root TypeScript configuration now exits 0. No compiler exclusions were added.

The Windows Android arm64 debug build initially failed because Ninja could not stat React Android headers beyond 260 characters. A temporary drive mapping still resolved to the long physical path. The opt-in `scripts/android-build-short-path.ps1` now uses a short physical Gradle cache and `scripts/android-short-cmake.init.gradle` to stage native builds outside the shared dependency junctions. After preserving the app-local generated CMake state, `:app:assembleDebug -PreactNativeArchitectures=arm64-v8a` completed successfully with exit 0. The existing Gradle cache was copied without lock files. This is native compilation only. No device installation or physical acceptance was performed in this checkpoint.

The delivery changes are `scripts/android-build-short-path.ps1`, `scripts/android-short-cmake.init.gradle`, `scripts/mobile-isolated-backend.cjs`, `backend/src/server.ts`, `.eslintrc.js`, `backend/src/services/rtc/zego-room-control.ts`, `backend/tests/helpers/live-lesson-worker.ts`, `backend/tests/gate-foundation.security.test.ts`, `backend/tests/teacher-timetable.security.test.ts`, and `__tests__/principal-directory.test.tsx`. The provider timeout retains a five-second abort and clears its timer. The test fixture corrections preserve the original assertions. The scoped server option binds the isolated runtime to loopback. The register and this report record the remaining gates.

## Final synthetic academic and delivery checkpoint

The guarded `scripts/mobile-academic-acceptance.cjs` uses the existing synthetic Super Admin, Principal, Teacher and Student accounts and the isolated `hira_mobile_dev_isolated` / `rsMobileDev` replica set. It checks the local database identity, synthetic account labels and Branch, exact Teacher assignment and single-Student enrollment before using authenticated canonical APIs. It creates or resumes a timetable, submitted attendance, published syllabus, approved lesson and delivery, published homework and quiz, Student submissions, Teacher review and a Principal-published result. No Parent link or Finance account is created. The temporary worker uses its own JWT and a synthetic Principal grant scoped to the verified Branch and `lesson_plan` / `result` categories. It never changes persistent policy configuration. The optional backend flag applies the same synthetic grant to the isolated runtime only.

The first attempt exposed an occurrence-linked review write defect. The transaction helper was passed a Mongoose ObjectId and rejected it with `Invalid period ID`; it now receives the already-validated period DTO string. The substitute security test now exercises both the denied original Teacher and successful assigned substitute write.

Validation on the final source passed the isolated academic evidence suite **50/50**, zero failures/skips, backend and root TypeScript **exit 0**, strict scoped ESLint **exit 0**, and both script syntax checks. The guarded fixture command completed with **exit 0** on repeated execution. The running isolated backend returned health 200, all four synthetic logins 200, Principal result and lesson-review histories 200 with one record each, scoped Teacher lessons and attendance 200, Student work 200 with two items and results 200 with one item, and Student access to Principal results 403. Logouts were issued. A Teacher lessons request without its required scope returned 400; the scoped request succeeded.

The Android development Metro bundle and `:app:assembleDebug -PreactNativeArchitectures=arm64-v8a` via the short-path script both exited 0. The debug APK is `android/app/build/outputs/apk/debug/app-debug.apk`, SHA-256 `D49CF20609B8394C7F58CC207035FE2ED0CA05A9152ED80C3686EEC6A1ADC542`. The APK depends on Metro and the development backend. No device installation or physical acceptance was performed in this checkpoint.

### Reproduction and acceptance sequence

Use the existing local replica set described in the deferred register. In PowerShell, from the repository root, with the private synthetic credentials file already provisioned outside Git

```powershell
$credentials = Join-Path $env:LOCALAPPDATA 'SchoolManagementSystem-MVP\mobile-acceptance-credentials-0af6e7cf59.json'
node scripts/mobile-isolated-backend.cjs --check
node --import ./backend/node_modules/tsx/dist/loader.mjs scripts/mobile-academic-acceptance.cjs --credentials $credentials --apply-synthetic
```

The fixture uses a school-date-bound timetable and quiz window. It refuses to replace existing schedules or reuse an earlier-date fixture automatically. On a later date, the academic owner should review the synthetic schedule and fixture scope before authorizing a new version. The current run created a one-day timetable; its historical records remain available. Preserve existing records when arranging a new acceptance window.

With port 5000 free, start the isolated backend in a separate PowerShell window. The optional flag explicitly enables only the verified synthetic Principal’s academic approval categories for this process. Omit it for normal fail-closed operation.

```powershell
$credentials = Join-Path $env:LOCALAPPDATA 'SchoolManagementSystem-MVP\mobile-acceptance-credentials-0af6e7cf59.json'
$env:MOBILE_DEV_JWT_SECRET = [Convert]::ToBase64String([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
node scripts/mobile-isolated-backend.cjs --synthetic-academic-approvals $credentials
```

The secret is process-scoped and should be removed from the shell after stopping the server. A changed secret invalidates old sessions. The wrapper verifies the replica set before starting, overrides the database target, skips `.env`, and binds to loopback.

```powershell
$env:SCHOOL_APP_DEV_API_ORIGIN = 'http://127.0.0.1:5000'
$env:ANDROID_HOME = 'D:\AndroidSdk'
$env:ANDROID_SDK_ROOT = 'D:\AndroidSdk'
& .\scripts\android-build-short-path.ps1 -ShortGradleHome D:\hg -Architecture arm64-v8a
```

For a USB device, use the existing supported Android launch command and reverse ports 5000 and 8081. Sign in with the private synthetic accounts. Check Principal academic-review history and published results, Teacher timetable/attendance/lessons and homework/quiz review, then Student work, submissions and published results. Check logout and account switching between roles. The fixture already contains submitted and reviewed work, so use a separately authorized new fixture for testing fresh writes. Parent child-scoped testing still requires independently verified guardian provisioning. Finance and provider workflows remain gated by school-approved authority. Device results require separate human confirmation.

**Delivery status** remains partial for full HIRA compliance and production. H-FIN-2–4 need approved finance contracts and provider recovery rules; guardian consent and verification, transport/hostel assignment, published exam scheduling, contact verification, recording/provider and offline policies remain open. B8 scope remains unverified. Configured Atlas identity recovery requires authoritative mappings, backup, dry run and explicit approval. Release configuration, physical Android workflows, RTL/accessibility and operational acceptance remain outstanding.

## Root TypeScript fixture closure

The root `tsc --noEmit --pretty false` now exits 0 with the original compiler configuration and full project coverage. The 67 prior diagnostics came from eight backend test files. Single-document fixture creation now uses Mongoose document saves with the same validation and middleware, including the original transaction session where applicable. The race tests use a small void-promise helper, optional assertion messages have explicit fallbacks, and the worker URL is passed as a string. The pickup test compares persisted operation receipts before and after a denied approval. The Fee query retains its exact Student filter.

The affected isolated backend suite ran **427 tests, 427 passed, zero failed or skipped, exit 0**. Strict scoped ESLint and whitespace checks passed. No configured database or live provider was used. The additional paths are `backend/tests/helpers/deferred.ts`, `backend/tests/live-lesson.security.test.ts`, `backend/tests/parent-application-authority.security.test.ts`, `backend/tests/parent-leave-decision.security.test.ts`, `backend/tests/parent-leave-draft.security.test.ts`, `backend/tests/pickup-authorization.security.test.ts`, `backend/tests/principal-authorization.security.test.ts`, `backend/tests/principal-write.security.test.ts`, and `backend/tests/student-enrollment.security.test.ts`, plus this report.
