# TRACK-B3 — Parent-Teacher Meetings and Appointments

## Checkpoint

- Repository: `D:\SchoolManagementSystem-MVP`
- Feature branch: `feature/track-b3-parent-teacher-meetings`
- Original implementation baseline: `286a0ec3cc4fe5f856f3f166b059235d01694648`.
- Reconciled development baseline: `c803db638e4265822686b6ceb37044a4e7dab1e6` on `feature/track-b3-parent-teacher-meetings`.
- The B2-F/B3 `TeacherNavigator.tsx` conflict was resolved semantically: the B2-F `TeacherLessonResources` screen and typed `lessonPlanId` route were retained with B3's optional `appointmentId` parameter and `TeacherNavigator` ID. All existing reconciliation staging was explicitly unstaged afterward. No unmerged paths remain; the index is empty.
- Worktree: intentionally modified. No fetch, pull, commit, push, merge, database change, or stash operation was performed.
- Deferred B2-6B stash object `b4a9849fe7f547c9a1531a6bcb4c3ea90b6cb1ae` still exists and was not applied or dropped.

This is an implementation checkpoint. It is not a production, native-device, or complete HIRA acceptance.

## Reused architecture and delivered scope

The implementation extends the existing `StaffAppointment` model and Teacher self-service lifecycle. Parent identity comes from authenticated persisted session context; a Student identifier only selects the child to revalidate through the canonical verified Parent-child link and current enrollment. The server constrains slots to the current Branch, class, section, active assignment, active subject, and active Teacher.

### B3-A — Backend

New authenticated Parent routes:

- `GET /api/parent/me/children/:studentId/appointments` — returns eligible available slots and that Parent’s records for the exact current child/enrollment.
- `POST /api/parent/me/children/:studentId/appointments/:appointmentId/book` — body is `{ revision, clientOperationId, reason }`; the server moves the existing available slot to `confirmed` and returns its current DTO.
- `POST /api/parent/me/children/:studentId/appointments/:appointmentId/cancel` — body is `{ revision, clientOperationId }`; marks a future confirmed booking cancelled and preserves history.

The route uses Express `mergeParams` so the mounted Student scope reaches its handler. The Teacher route and its availability, confirmation, reschedule, cancellation, completion, and ownership rules remain in the existing self-service service.

Parent booking and cancellation use transaction-scoped session, account, Branch, verified relationship, Student, enrollment, class, section, period, Teacher assignment, and actor fences. A separate immutable Parent operation receipt binds operation ID, payload fingerprint, and result. Replays with the same operation return the original result; changed payload reuse conflicts. A concurrently occupied but still eligible slot returns 409 without disclosing the other Parent; foreign or ineligible slots remain concealed. Parent availability is limited to the next 90 school-local days and at most 500 open slots per response; an over-limit response fails with 409 rather than silently truncating open availability.

Parent rescheduling uses a single authenticated revisioned operation to cancel the old reservation and confirm an eligible replacement in one transaction. The original cancelled appointment and its history remain; a failed replacement leaves the original booking unchanged. Teacher and Principal rescheduling remain revisioned changes to their own appointments.

### B3-B — Parent Android workflow

The Parent workspace now links to a PTM appointments screen. It gets children from the existing verified-child service, supports selecting among those children, displays only server-returned eligible slots and own records, requires a short meeting reason, and asks for explicit booking/cancellation confirmation. A success state appears only after the API confirms the mutation. A 409 refreshes current slots without replaying stale content. Operation IDs remain stable for same-payload retries while the screen’s intent is active; duplicate actions are guarded. Account/token and child changes clear the screen’s private state and stale responses are ignored.

### B3-C — Teacher compatibility

Teacher appointment APIs and screens remain the canonical management surface. The existing appointment roster capability now reports Parent booking support. Assigned Teachers can see the permitted Parent/Student context and Parent-provided reason. A separate `privateFollowUp` field remains `select: false`, appears only in the assigned Teacher DTO, is excluded from Parent reads/history and notification previews, and is written through the existing revisioned Teacher action.

### B3-D — Notifications

The existing notification model, inbox, and notification API are reused. Transactional generic notifications are produced for booking, Parent cancellation, and Teacher cancellation/rescheduling. Recipients are the exact Parent and Teacher parties, revalidated against current Parent-child/enrollment or Teacher-assignment scope. Current authorization is checked on inbox listing before counts/pagination, and again on detail and mark-read. Deep links navigate to the existing Parent appointments or Teacher self-service screen; those screens re-read through the authenticated API. Previews exclude names, meeting reasons, private follow-up, and private contact data.

Immediate appointment notices remain distinct from scheduled reminders. Scheduled reminders use a durable `AppointmentReminder` queue, bounded due-work processing, lease recovery and current recipient/source revalidation. Reminder offsets are configured by `APPOINTMENT_REMINDER_OFFSETS_MINUTES`; an unset value disables reminders. No external push/SMS/WhatsApp provider is used.

### B3-F — Principal, reminders, no-show, and atomic rescheduling

- Authenticated Principal routes are mounted under `/api/principal/appointments`: `GET /` and `GET /:id`; `POST /slots`; and `POST /:id/{cancel,reschedule,complete,no-show,correct-no-show}`. Slot creation accepts `{ title, date, startTime, endTime, clientOperationId }`; lifecycle actions carry the current `revision` and an operation ID, plus `{ date, startTime, endTime }` for reschedule or a required `reason` for no-show/correction. The detail route returns one scoped DTO, not a list envelope.
- Parent replacement uses `POST /api/parent/me/children/:studentId/appointments/:appointmentId/reschedule` with `{ revision, replacementAppointmentId, clientOperationId }`. Teacher no-show actions are exposed only on the existing authenticated Teacher self-service appointment route.
- Principal can publish and manage appointments under explicit Principal appointment permissions, own persisted actor/session checks and active Branch scope. Parents discover and book only the participating Principal's eligible appointments. Principal appointment list and detail reads are Branch/owner scoped; a foreign Branch record is concealed.
- The scoped Principal mobile screen supports publishing availability, current appointment status and history, cancellation, completion, no-show, and correction. Mutations are revisioned and idempotent; retries reuse the operation ID for the same payload. A 409 refreshes authoritative state. Actions require confirmation; account/token changes clear cached rows and late responses are ignored.
- Teacher and Principal may record `no_show` only after the meeting end with a reason. Corrections append `no_show_corrected` history and attribution; prior events are retained. These actions do not update attendance or prove physical presence.
- Durable reminder events are inserted or invalidated in the source transaction and delivered once under concurrent processors. Notices have generic previews; meeting reasons and private follow-up are excluded. Cancelled, rescheduled, stale and currently unauthorized recipients do not receive pending reminders.
- Parent replacement-slot rescheduling atomically releases the original and books a replacement under current child, enrollment, Branch and Teacher/Principal eligibility. Stale revision or unavailable replacement returns a conflict without changing the original.
- TRACK-B3-F5 now adds a canonical Counselor role and narrowly scoped appointment permissions, explicit Super Admin account provisioning, and Principal-managed exact-enrollment appointment assignments. The Counselor uses the existing `StaffAppointment` lifecycle; there is no Counselor access to unrelated Student records. Appointment-only private follow-up is Counselor-scoped and does not create a counseling dossier. No-show, reminder, Parent discovery and booking use the existing lifecycle, notification and reminder infrastructure. Meeting join/video is not implemented or simulated because no compatible approved meeting provider is configured; it remains unavailable pending provider authorization and integration.

### B3-F5 — Canonical Counselor appointments

- `UserRole` now includes `counselor`. Its explicit grants are limited to `counselor.appointments.view` and `counselor.appointments.manageOwn`. Super Admin retains only the explicit `counselors.create` provisioning permission; the role-permission regression verifies Super Admin receives neither Principal assignment authority nor Counselor self-service grants. Counselor accounts are created only by the existing trusted administrative provisioning path at `POST /api/admin/counselors`, with server-fixed role and explicit Branch; public signup, client-selected role, account conversion and implicit cross-Branch access are unavailable.
- Principal assignment APIs under `/api/principal/counselor-appointment-assignments` list Branch-scoped options/history, assign a provisioned active Counselor to the exact current Student enrollment, and revoke that scope. Assignment changes are revisioned, audited, transaction-fenced and require the explicit Principal-only `principal.counselorAppointmentAssignments.manage` permission. This appointment-only relationship does not grant general Student profile access.
- Counselor APIs under `/api/counselor/appointments` provide own list/detail, own slot creation, and revision/operation-bound cancel, reschedule, complete, no-show, no-show correction and private-follow-up actions. Persisted actor, active account, session/token, Branch, assignment and current enrollment checks are revalidated at the service transaction boundary. The existing `StaffAppointment` model remains canonical; no parallel Counselor appointment store was created.
- Parent appointment discovery, booking and atomic replacement rescheduling now include only Counselors assigned to the exact current enrollment. Existing Teacher subject/assignment checks and Principal explicit Branch authority remain separate. One active booking per slot, revisions, idempotent operation receipts, transaction fencing and retained history continue to apply.
- The `privateFollowUp` field is appointment-specific and remains separate from a general student counseling record. It is returned/written only through the assigned Counselor's scoped detail/action and is excluded from Parent DTOs, general Principal appointment lists and generic notification previews. Counselor inbox access is limited to currently authorized appointment reminders/notifications before counts and pagination.
- Counselor appointment and assignment screens are registered only in the canonical role navigation and existing Principal/Super Admin surfaces. The Parent appointment screen uses the existing verified-child context. Logout/account and record scope changes invalidate old requests; stale responses are ignored, conflicts refresh authoritative state, and mutation operation identifiers stay stable for same-payload retries.
- Durable reminders continue to use `AppointmentReminder` and the existing notification flow. `APPOINTMENT_REMINDER_OFFSETS_MINUTES` remains explicit configuration; when unset, no reminders are scheduled. No external push/SMS provider was added. Meeting join/video remains unavailable until a compatible authenticated provider, access contract, meeting-time policy and deployment configuration are approved; no fake room or call is presented.
- Assignment indexes are initialized before the server starts listening. No attendance, location, grade, enrollment, custody, Gate checkout, physical release or operational authority is granted by appointment completion, a no-show event or private follow-up.

## HIRA requirements and remaining gaps

| HIRA source | Implemented | Not implemented / dependency |
|---|---|---|
| Page 31 — Teacher appointment self-service | Existing Teacher slot lifecycle retained and extended with no-show/correction; private follow-up remains Teacher-only. | No join/video capability is present. |
| Page 59 — Parent timetable/calendar and booking | Existing verified-child appointment list and Parent booking/cancel/reschedule/history; appointment mutations refresh related state and durable reminders are synchronized. | Reminder delivery requires an explicit bounded offset configuration; unset configuration disables it. |
| Page 67 — Teacher/Principal/Counselor slots, booking, reschedule/cancel, private follow-up, reminders/no-show | Teacher, Principal and Counselor appointment lifecycles; exact-enrollment Counselor assignments; verified Parent discovery/booking; appointment-specific private follow-up; reminders; no-show and correction history. | Meeting join/video remains unavailable pending an approved compatible provider. No physical attendance/presence is inferred. |

The former Counselor identity, authority, assignment and appointment gaps are addressed by TRACK-B3-F5. The remaining join/video gap is a provider/deployment dependency, not a fabricated capability. No external messaging provider, school-specific meeting policy or physical presence determination was introduced. No appointment action changes attendance, grades, enrollment, custody or release state.

## Security and transaction evidence

Focused backend tests cover verified-child scope, exact Parent/Student/enrollment binding, active Teacher/subject assignment, Principal-owned availability and booking, Principal wrong-role denial and foreign Branch concealment, Parent replacement-slot reschedule/replay/rollback, stale revision, concurrent booking, capacity conflict, idempotent replay and payload conflict, cancellation history, revoked relationship/session, withdrawn enrollment, notification privacy and current recipient authorization, reminder persistence/recovery/concurrent delivery/cancellation/revocation, no-show timing and correction history, and transaction rollback when a notification identity conflicts. TRACK-B3-F5 adds coverage for explicit Counselor provisioning and role separation, Principal assignment to the exact active enrollment, Parent discovery and booking, foreign Branch and unassigned-record concealment, Counselor availability retry and slot overlap, lifecycle rescheduling/completion/no-show correction/private follow-up, revoked assignment, withdrawn enrollment, revoked Counselor sessions, and reminder policy/delivery. The `approval-authority.security.test.ts` regression explicitly ensures Super Admin can provision Counselor accounts without receiving Principal assignment or Counselor self-service grants.

The corrected route-parameter defect was that Express child routers do not inherit mount parameters by default; `Router({ mergeParams: true })` now preserves the canonical `studentId`. The concurrent slot test also established that an eligible slot already booked by another request should return 409; the second request now checks only its current Branch and Teacher eligibility before returning a generic conflict. Foreign or ineligible identifiers remain 404. Parent discovery and booking now both require an active subject and active Teacher, matching the canonical Teacher scope. A 90-day date bound limits availability reads.

The existing Teacher self-service test cleanup now clears collections through its isolated test database connection instead of calling Mongoose protected collection wrappers directly. Production model protections were not changed or bypassed. A runtime test initially reused an expired Teacher token and expected 403; the fixture now registers a current wrong-role Teacher token. New detail-route testing exposed that Principal `GET /:id` returned a one-item list envelope; it now returns the scoped DTO while preserving the same Branch/owner guard.

## Validation evidence

| Check | Command / scope | Result |
|---|---|---|
| Backend runtime | From `backend`: `node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\parent-appointment.security.test.ts tests\staff-self-service.security.test.ts`, isolated MongoDB replica-set fixtures, normal Windows CMD | **58 passed, 0 failed, 0 skipped; exit 0.** |
| Mobile Jest | `jest --runInBand --testTimeout=30000` for Principal appointment service/screen, Parent appointment service/screen, Teacher self-service, and notification inbox | **87 passed, 0 failed; 6 suites passed; exit 0.** |
| Backend TypeScript | From `backend`: `npm run build -- --noEmit --pretty false` | **Pass, exit 0.** |
| Focused backend test-source TypeScript | `tsc --ignoreConfig --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --esModuleInterop --skipLibCheck --types node tests\parent-appointment.security.test.ts tests\staff-self-service.security.test.ts` | **Pass, exit 0.** |
| Scoped mobile TypeScript | Explicit changed screens/navigation/services/test sources and `metro.config.js`, TypeScript with `--allowJs --checkJs false`, strict/noEmit | **Pass, exit 0.** |
| Strict scoped ESLint | Changed backend, mobile, Metro configuration, and focused test files; `--max-warnings=0` | **Pass, exit 0.** |
| Whitespace/conflict markers | `git diff --check` plus changed-path scan including untracked paths | **Historical B3: pass for 41 paths.** Final F5 status is recorded below. |
| Android JavaScript bundle | React Native CLI Metro development bundle with process-local `SCHOOL_APP_DEV_API_ORIGIN=http://127.0.0.1:5000`, output under `%TEMP%\track-b3-android-bundle`; Metro `watchFolders` includes the real target of the workspace dependency junction | **Pass, exit 0.** First run reproduced `@babel/runtime/helpers/interopRequireDefault` resolution failure; adding the linked dependency target resolved it. No package or lockfile was changed. |
| Android native build/device | Not run. | No Gradle build or device execution is claimed. |
| iOS | Out of scope per TRACK-B3. | Not run. |

The bundle is a JavaScript/Metro check only; it is not an Android Gradle build or physical-device acceptance. The temporary local API origin was process-scoped; no project API configuration was changed.

### TRACK-B3-F5 final validation

These results supersede the prior “Counselor unavailable” status and are tied to the current F5 source:

| Check | Command / scope | Result |
|---|---|---|
| Counselor backend security | From `backend`: `node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\counselor-appointments.security.test.ts` | **7 passed, 0 failed, 0 skipped; exit 0.** Isolated MongoDB replica set. |
| Role and authority regression | From `backend`: same Windows CMD runner for `tests\approval-authority.security.test.ts` | **47 passed, 0 failed, 0 skipped; exit 0.** |
| Parent and staff appointment backend regression | `tests\parent-appointment.security.test.ts` and `tests\staff-self-service.security.test.ts`, executed as separate isolated runs | **19 + 39 passed; no failures or skips.** |
| Teacher provisioning compatibility | `tests\teacher-provisioning.security.test.ts`, isolated test database | **28 passed; exit 0.** Existing Teacher provisioning still creates a Teacher. |
| B2-F academic-evidence regression | `tests\academic-evidence.security.test.ts`, isolated test database | **50 passed, 0 failed, 0 skipped; exit 0.** |
| Focused mobile Jest | Counselor, Parent, Principal and Teacher appointment workflows, notification inbox, Teacher navigation, and B2-F lesson-resource suites; `jest --runInBand --testTimeout=30000 --runTestsByPath ...` | **11 suites, 111 tests passed; exit 0.** |
| Backend TypeScript | From `backend`: `npm run build -- --noEmit --pretty false` | **Pass, exit 0.** |
| Focused backend test-source TypeScript | Backend `tsc --ignoreConfig --noEmit --target ES2022 --module esnext --moduleResolution bundler --strict --esModuleInterop --skipLibCheck --types node` over Counselor, Parent, staff, Teacher provisioning, approval-authority and B2-F test sources | **Pass, exit 0.** |
| Scoped mobile TypeScript | Strict/no-emit `tsc` using the installed React Native config conditions over changed role/navigation/screens/services and the focused mobile tests | **Pass, exit 0.** |
| Strict scoped ESLint | All changed or untracked `.ts`, `.tsx` and `.js` paths, `eslint --max-warnings=0` | **Pass, exit 0; no warnings.** |
| Android JavaScript bundle | React Native CLI `bundle --platform android --dev --entry-file index.js`, process-local API origin, output in a unique `%TEMP%` directory | **Pass, exit 0.** Metro resolved the linked dependency tree. |
| Whitespace/conflict scan | `git diff --check` plus explicit scan of all tracked and untracked changed paths | **Pass, exit 0; 66 paths, no trailing whitespace or conflict markers.** |
| Android native/device and iOS | No Gradle build, physical device run, or iOS validation | **Not run.** The Metro bundle does not establish native or device acceptance. iOS remains out of scope. |

The F5 run initially exposed a stale role-permission test expectation and scoped lint/type issues; the test now verifies that Super Admin provisioning remains available while Principal assignment and Counselor self-service grants stay role-specific. The `IUser.branchId` type now represents the documented branchless global Super Admin (`null`) state. Unused imports/helpers, test fixture typing and unsupported React Native `accessibilityRole="status"` props were corrected; status feedback uses the supported polite live-region property. One initial Counselor test run used an omitted `branchId` where the fixture needed explicit `null`, so it did not represent the global Super Admin contract; the corrected isolated fixture passes all seven tests. A first Jest invocation used Windows backslash test paths and discovered no tests; the corrected `--runTestsByPath` invocation passed all 11 suites. These corrections did not broaden authorization.

## Exact changed-file inventory

The current inventory is 66 paths: 35 modified tracked paths and 31 untracked paths. This includes the previously completed B3/B3-F work and the Counselor extension; no files were staged. Exact Git inventory:

1. `__tests__/notification-inbox.test.tsx`
2. `__tests__/staff-self-service.test.tsx`
3. `__tests__/teacher-navigation.test.tsx`
4. `__tests__/counselor-appointment-service.test.ts`
5. `__tests__/counselor-appointments.test.tsx`
6. `__tests__/parent-appointment-service.test.ts`
7. `__tests__/parent-appointments.test.tsx`
8. `__tests__/principal-appointment-service.test.ts`
9. `__tests__/principal-appointments.test.tsx`
10. `backend/src/app.ts`
11. `backend/src/constants/permissions.ts`
12. `backend/src/constants/rolePermissions.ts`
13. `backend/src/models/appointmentReminder.ts`
14. `backend/src/models/counselorAppointmentAssignment.ts`
15. `backend/src/models/notification.ts`
16. `backend/src/models/staffSelfService.ts`
17. `backend/src/models/user.ts`
18. `backend/src/routes/admin.routes.ts`
19. `backend/src/routes/counselor-appointment.routes.ts`
20. `backend/src/routes/parent-appointment.routes.ts`
21. `backend/src/routes/principal-counselor-appointment-assignment.routes.ts`
22. `backend/src/routes/principal-appointment.routes.ts`
23. `backend/src/routes/principal.routes.ts`
24. `backend/src/routes/staff-self-service.routes.ts`
25. `backend/src/server.ts`
26. `backend/src/services/appointment-notification.policy.ts`
27. `backend/src/services/appointment-reminders.service.ts`
28. `backend/src/services/counselor-appointment-assignment.service.ts`
29. `backend/src/services/counselor-appointment.service.ts`
30. `backend/src/services/notification.service.ts`
31. `backend/src/services/parent-appointment.service.ts`
32. `backend/src/services/principal-appointment.service.ts`
33. `backend/src/services/staff-self-service.service.ts`
34. `backend/src/services/teacher-provisioning.service.ts`
35. `backend/tests/approval-authority.security.test.ts`
36. `backend/tests/counselor-appointments.security.test.ts`
37. `backend/tests/parent-appointment.security.test.ts`
38. `backend/tests/staff-self-service.security.test.ts`
39. `backend/tests/teacher-provisioning.security.test.ts`
40. `docs/integration/pr-track-b3-parent-teacher-meetings.md`
41. `metro.config.js`
42. `src/constants/permissions.ts`
43. `src/constants/roles.ts`
44. `src/navigation/AppNavigator.tsx`
45. `src/navigation/CounselorNavigator.tsx`
46. `src/navigation/ParentNavigator.tsx`
47. `src/navigation/PrincipalNavigator.tsx`
48. `src/navigation/SuperAdminNavigator.tsx`
49. `src/navigation/TeacherNavigator.tsx`
50. `src/screens/counselor/CounselorAppointmentsScreen.tsx`
51. `src/screens/notifications/NotificationInboxScreen.tsx`
52. `src/screens/parent/ParentAppointmentsScreen.tsx`
53. `src/screens/parent/ParentWorkspaceScreen.tsx`
54. `src/screens/principal/CounselorAppointmentAssignmentsScreen.tsx`
55. `src/screens/principal/PrincipalAppointmentsScreen.tsx`
56. `src/screens/principal/PrincipalWorkspaceScreen.tsx`
57. `src/screens/superAdmin/CreateCounselorScreen.tsx`
58. `src/screens/superAdmin/SuperAdminDashboardScreen.tsx`
59. `src/screens/teacher/TeacherSelfServiceScreen.tsx`
60. `src/services/admin/adminService.ts`
61. `src/services/counselor/appointmentService.ts`
62. `src/services/notifications/inboxService.ts`
63. `src/services/parent/appointmentService.ts`
64. `src/services/principal/appointmentService.ts`
65. `src/services/principal/counselorAppointmentAssignments.ts`
66. `src/services/teacher/staffSelfService.ts`

No package manifest, lockfile, native Android/iOS configuration, configured database, unrelated financial workflow, Faraz Reference file, or B2-6B deferred stash content was changed.

## Handover and status

The Counselor identity, explicit appointment authority and exact-enrollment assignment contract are now implemented. Remaining gates are an approved compatible meeting/join provider (if school policy requires it), configured reminder offsets, Android Gradle/physical-device acceptance, and production deployment review. Persistent offline access remains disabled. iOS, web and desktop work are outside this Track B3 scope.

Final local Git state: branch `feature/track-b3-parent-teacher-meetings`, HEAD `c803db638e4265822686b6ceb37044a4e7dab1e6`, 66 paths modified or untracked (35 tracked modifications and 31 untracked paths), index empty, no unmerged paths. No fetch or remote synchronization was attempted. Both checkpoint stashes remain present and untouched; the configured database was not accessed or changed. No package manifest, lockfile, native dependency or Android/iOS project configuration was changed.

## Verdict

**PARTIAL — COUNSELOR APPOINTMENTS IMPLEMENTED; MEETING JOIN/VIDEO PROVIDER AND NATIVE ACCEPTANCE REMAIN PENDING**

## TRACK-B3-G final pre-integration review

### Git state

- Branch: `feature/track-b3-parent-teacher-meetings`.
- HEAD: `c803db638e4265822686bceb37044a4e7dab1e6`.
- Changed inventory: 66 paths (35 tracked modifications, 31 untracked paths).
- Index: empty; no unmerged paths.
- `origin/integration/team-merge` local tracking ref is an ancestor of HEAD. No fetch was performed, so current remote synchronization was not independently checked.
- Both preserved stashes remain present: `77aaa913a300226754b82fc46614227de15319d2` (B3 reconciliation checkpoint) and `b4a9849fe7f547c9a1531a6bcb4c3ea90b6cb1ae` (deferred B2-6B). Neither was applied or dropped.
- No configured database was accessed. No staging, commit, push, merge, branch switch, fetch, pull, or cleanup was performed.

### Review findings

| Severity | Finding | Evidence and impact | Required action |
|---|---|---|---|
| P0 | None confirmed. | No reviewed path enables physical presence, attendance, custody, Gate checkout, or student-release authority. | None. |
| P1 | None confirmed. | Counselor access is role- and Branch-scoped; student-specific counselor access requires an active exact-enrollment assignment. Parent appointment operations use the existing verified-child scope. | None. |
| P2 | Appointment lifecycle history has no application-level capacity bound. | `backend/src/models/staffSelfService.ts` defines `StaffAppointment.history` as an unbounded array (lines 71–120). `backend/src/services/counselor-appointment.service.ts` accepts repeatable authorized `private-follow-up` updates for completed appointments (lines 191–209); each update appends a history entry. `backend/src/services/staff-self-service.service.ts` likewise permits repeated private-follow-up updates while a Parent appointment is confirmed (lines 681–704). These actions can grow one document until MongoDB rejects writes at the BSON document-size limit, which can prevent later updates to that appointment. Operation receipts are stored separately and do not provide a per-appointment history bound; no independent receipt-retention blocker was confirmed in this review. | Before PR integration, add a bounded history strategy that preserves immutable history and reserves capacity for required terminal transitions, or provide an equivalent safe archival design. Add a boundary test proving repeated notes cannot consume the capacity needed to cancel/complete an appointment. Do not truncate existing history. |
| P3 | Runtime test total is inconsistent across the supplied summary and the report’s itemized suite evidence. | The latest summary says 180 backend cases passed. The report’s individual component counts are 7 Counselor + 47 role/authority + 19 Parent + 39 staff + 28 Teacher provisioning + 50 B2-F = 190. No single consolidated log was available in this review to reconcile those totals. The mobile report remains 111 tests across 11 suites. | Preserve the itemized suite results as previously reported and attach/reconcile the consolidated runner output before publishing a single backend or combined total. No runtime suite was rerun for this read-only review. |

### Security and compatibility review

- Counselor accounts are created through the authenticated Super Admin provisioning route with a server-fixed Counselor role; public registration continues to assign only the Student role. Role permission maps give Counselors only appointment view/manage-own permissions, and Super Admin does not receive Counselor self-service or Principal assignment authority.
- Principal assignment records bind the active Counselor, Student, Branch, and exact active enrollment. Appointment detail and writes recheck the current assignment and enrollment. Private follow-up is only in the assigned staff workflow and is omitted from Parent appointment DTOs, history DTOs, and generic notification previews.
- Parent booking/rescheduling is verified-child scoped and transaction-fenced; slot conflicts, revisions, operation fingerprints, and receipts are used to prevent duplicate or stale mutations. Existing Teacher appointment handling remains on the canonical `StaffAppointment` model.
- Appointment inbox authorization is applied before totals/pagination and is rechecked for detail and mark-read. Notifications use generic text; recipient-specific Parent link/enrollment, Teacher assignment, Principal role/Branch, or Counselor assignment/enrollment checks are present. Reminder work is bounded per worker tick, claimed atomically with expiry, tied to appointment revision, and reauthorized before transactional delivery. Required appointment indexes are initialized before the HTTP listener starts.
- The B2-F `TeacherLessonResources` route and its typed `lessonPlanId` navigation remain registered in `TeacherNavigator`; B3’s `appointmentId` parameter and navigator ID are also present. Metro resolves the actual `node_modules` target through `realpathSync` rather than a developer-specific absolute dependency path. The development checkout still requires its dependency directory to exist at Metro startup.
- No positive student-presence or release behavior was found in the reviewed appointment surface.

### HIRA meeting join/video classification

The HIRA specification classifies join as conditional, not a mandatory baseline appointment capability. Page 31 describes Teacher appointment slots and meetings without a join control; page 59 describes Parent timetable/calendar and booking without join; page 67 lists “Join if supported.” The implementation correctly leaves join/video unavailable while no approved compatible provider is configured. This does not block the implemented appointment scope. If the school later enables the conditional capability, provider authorization, authenticated access, and deployment configuration remain prerequisites. No provider was added or simulated.

### Validation evidence and gates

- Existing accepted runtime evidence remains historical and was not rerun because no implementation or test source changed: backend suite results are individually listed above; mobile Jest is reported as 111/111 across 11 suites. The backend aggregate is not reconciled as described in the P3 finding.
- Backend TypeScript, focused backend test-source TypeScript, scoped strict ESLint, scoped mobile TypeScript, and the Android JavaScript bundle are recorded as passing for the current source in the validation sections above. These are prior accepted results, not fresh executions in this review.
- Fresh `git diff --check` and an explicit scan of the 66 modified/untracked paths found no trailing whitespace or conflict markers (exit 0).
- Android Gradle/native and physical-device acceptance were not run. iOS remains out of scope. Reminder offsets remain disabled unless explicitly configured. Production deployment review and persistent-offline acceptance remain outstanding as documented.

### Final review verdict

**FAIL — TARGETED CORRECTIONS REQUIRED**

The unbounded append-only appointment history is a confirmed P2 availability/integrity blocker for PR readiness. The P3 aggregate test-count discrepancy also needs transparent reconciliation in the integration evidence. No implementation changes were made during this review.

## TRACK-B3-G targeted P2/P3 correction checkpoint

### P2 correction and implementation

The root cause was that `StaffAppointment.history` had no shared write-time bound while Teacher, Principal, Counselor and Parent services appended lifecycle events to the same embedded array. Repeatable private follow-up and rescheduling could continue increasing a document, eventually making later appointment writes fail at MongoDB's BSON document limit. A separate defect in Counselor history construction also reused `row.status` as an event action; rescheduling an available slot could therefore try to persist the unsupported action `available`.

One shared guard now defines a 64-event nominal capacity, a 62-event ordinary-operation limit and an individual serialized new-event limit of 1,024 UTF-8 bytes. Existing `reason` validation remains capped at 500 characters. Ordinary events include rescheduling, confirmation, booking and repeatable private follow-up. The two reserved positions cover the permitted `no_show` then one `no_show_corrected` sequence; correction does not reopen the appointment and cannot be repeated. Cancellation and completion remain available as finite terminal transitions after ordinary capacity is reached. Operation fingerprints, current-revision checks, transaction-scoped receipts, notification/reminder writes and immutable pre-existing history remain in their existing service transactions.

The guard is used by all supported `StaffAppointment` history writers: `backend/src/services/staff-self-service.service.ts`, `backend/src/services/counselor-appointment.service.ts`, `backend/src/services/principal-appointment.service.ts`, and `backend/src/services/parent-appointment.service.ts`. New offer events pass through the same size check. The Counselor event mapper now records the semantic `rescheduled` action for both an available slot and a confirmed appointment rather than copying the appointment status.

Existing records with history at or above 62 are grandfathered without truncation. Ordinary writes are rejected; only finite state-authorized terminal actions may append the bounded event(s) required to cancel, complete, or record and correct a no-show. This is a deliberate compatibility exception, so a legacy record may remain above the nominal count after those required actions. No configured database was read. Before production rollout, run a read-only inventory of history counts and BSON document sizes. If a legacy appointment is near MongoDB's BSON ceiling, use a separately reviewed transactional archive migration: preserve the full ordered history and a verified backup, fence concurrent writers, make the migration idempotent, and validate historical reads from the archive plus the live suffix before deploying the new writer. The migration is not implemented or claimed here.

### Added focused boundary tests

The following regression cases were added, but have **not** executed because the sandbox test runner fails during Node startup:

- `appointment history bounds ordinary updates, reserves terminal paths, and bounds event payloads`
- `Teacher appointment writers deny ordinary mutations at capacity but preserve cancel, complete, and no-show correction`
- `concurrent Teacher ordinary actions cannot consume reserved terminal history capacity`
- `Parent booking, cancellation and replacement rescheduling honor shared history capacity atomically`
- `Principal rescheduling is blocked at ordinary history capacity while authorized cancellation remains available`
- `Counselor capacity rejects repeatable notes but preserves no-show correction and grandfathered history`

Coverage also checks authorized replay at the cap, changed-payload conflict, unchanged status/revision/history after rejection, no receipt or notification from rejected Parent booking, unauthorized terminal denial, Parent replacement reschedule, Principal staff reschedule denial, no-show correction exactly once, and append-only handling of a synthetic legacy history already above the nominal limit. Existing successful Teacher rescheduling, notification/reminder and Counselor lifecycle tests remain in the affected suites. Tests use isolated synthetic MongoDB fixtures and direct database setup only to construct boundary/legacy rows.

### P3 arithmetic correction

The historical itemized backend suite results sum to **190** (`7 + 47 + 19 + 39 + 28 + 50`), not 180. Adding the separately reported **111** mobile tests gives an arithmetic sum of **301**. These are sums of previously reported individual suite results, not a single independently verified combined run. The earlier individual results remain historical evidence. The new boundary cases are not included in those counts and are not reported as passing.

### Current validation

Fresh static validation after the correction:

- Backend TypeScript: `node_modules/.bin/tsc.cmd --noEmit -p tsconfig.json` from `backend` — **PASS, exit 0**.
- Focused test-source TypeScript: `node_modules/.bin/tsc.cmd --ignoreConfig --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --esModuleInterop --skipLibCheck --types node tests\staff-self-service.security.test.ts tests\parent-appointment.security.test.ts tests\counselor-appointments.security.test.ts` from `backend` — **PASS, exit 0**.
- Strict scoped ESLint: `node_modules/.bin/eslint.cmd --max-warnings=0` on the five changed backend implementation/model paths and three focused test paths — **PASS, exit 0, zero warnings**.
- `git diff --check` — **PASS, exit 0**. Explicit scoped scan of modified and untracked sources found no trailing whitespace or conflict markers — **PASS, exit 0**.

The affected runtime suites were attempted once with this command from the backend directory:

```cmd
node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\staff-self-service.security.test.ts tests\parent-appointment.security.test.ts tests\counselor-appointments.security.test.ts
```

The runner stopped before test discovery with `uv_os_get_passwd returned ENOMEM` (Node.js 24.19.0); no application test executed and no application failure is inferred. Run the same command in normal Windows CMD from `D:\SchoolManagementSystem-MVP\backend` for runtime acceptance. No mobile source or API contract changed, so mobile Jest and Android bundle validation were not repeated.

### Corrected checkpoint state and gates

- Current branch: `feature/track-b3-parent-teacher-meetings`; HEAD remains `c803db638e4265822686bceb37044a4e7dab1e6`.
- Changed-path inventory remains 66 paths: 35 tracked modifications and 31 untracked paths. The three affected test files and the existing completion report are already within that inventory; no new path was added for this correction.
- Index remains empty; no unmerged paths. Both checkpoint stashes remain untouched. The configured development database was not accessed. No fetch, synchronization, staging, commit, push, merge, branch switch or cleanup occurred.
- The conditional meeting provider remains unimplemented as intended. Reminder configuration, production deployment review, native Android and physical-device acceptance remain outstanding gates.
- The P2 code correction and P3 arithmetic are documented, but the required affected runtime suites have not run. The legacy BSON-size inventory/migration gate is also not assessed against configured data.

### Current verdict

**FAIL/BLOCKED — affected runtime validation remains required in normal Windows CMD; production legacy BSON-size inventory remains a deployment gate.**

## TRACK-B3-G final two runtime assertion corrections

### Accepted pre-correction runtime evidence

The Lead Engineer executed the three affected backend suites in normal Windows CMD: **71 total, 69 passed, 2 failed, 0 skipped, exit 1** (52,051.1977 ms). The runner reached the tests; the earlier sandbox `uv_os_get_passwd returned ENOMEM` was an environment startup failure from a separate attempt and is not the cause of these two assertions. Four of the six newly added capacity tests passed in that execution. This evidence is historical for the pre-correction test source.

### Root causes and test-only corrections

1. `Counselor capacity rejects repeatable notes but preserves no-show correction and grandfathered history` incorrectly expected the API DTO to show 62 history items after a successful private-follow-up update. The isolated fixture did begin with 61 persisted events, and the service appended the 62nd. The Counselor DTO deliberately filters `private_followup_updated` events, so the public history correctly remained at 61. The test now asserts the 62-event persisted history and new event action, separately asserts the sanitized 61-item DTO, and verifies replay leaves persisted history unchanged, conflicting replay remains rejected, and actor/private fields remain absent from the DTO. No production behavior changed.

2. `Teacher appointment writers deny ordinary mutations at capacity but preserve cancel, complete, and no-show correction` compared the sanitized Teacher API history against full persisted Mongoose history. The DTO intentionally omits `actorUserId` and private `reason`. The test now compares full persisted history before and after the correction with `history.reason` explicitly selected, including actor attribution and event ordering; it separately compares the API’s approved public projection and asserts actor/reason fields are absent. It also verifies a repeated correction leaves revision, status, history, receipts, notifications and reminders unchanged. Rejected ordinary operations now explicitly preserve side-effect counts as well. No production behavior changed.

The two corrections affect only `backend/tests/counselor-appointments.security.test.ts` and `backend/tests/staff-self-service.security.test.ts`; this preserves the existing six-test boundary coverage and does not change the 62-event ordinary threshold, 64-event nominal capacity, event-size/reason limits, lifecycle behavior, or private history contract.

### Validation status and manual CMD commands

Fresh static validation after the two corrections passed:

- Backend TypeScript: `node_modules/.bin/tsc.cmd --noEmit -p tsconfig.json` from `backend` — **PASS, exit 0**.
- Focused test-source TypeScript: `node_modules/.bin/tsc.cmd --ignoreConfig --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --esModuleInterop --skipLibCheck --types node tests\counselor-appointments.security.test.ts tests\staff-self-service.security.test.ts` from `backend` — **PASS, exit 0**.
- Strict scoped ESLint: `node_modules/.bin/eslint.cmd --max-warnings=0 backend/tests/counselor-appointments.security.test.ts backend/tests/staff-self-service.security.test.ts` — **PASS, exit 0**.
- `git diff --check` plus explicit trailing-whitespace/conflict-marker scan over both test files and this report — **PASS, exit 0**.

The sandbox runtime will not be launched again after the earlier ENOMEM initialization failure. The Lead Engineer can run each corrected test from `D:\SchoolManagementSystem-MVP\backend`:

```cmd
node --experimental-test-module-mocks --import tsx --test --test-name-pattern="Counselor capacity rejects repeatable notes but preserves no-show correction and grandfathered history" --test-concurrency=1 tests\counselor-appointments.security.test.ts
```

```cmd
node --experimental-test-module-mocks --import tsx --test --test-name-pattern="Teacher appointment writers deny ordinary mutations at capacity but preserve cancel, complete, and no-show correction" --test-concurrency=1 tests\staff-self-service.security.test.ts
```

These commands are required before reporting runtime PASS. The accepted 69/71 result is not a result for the corrected test source. No service/model production source was changed in this correction cycle.

### Current Git state

Branch and HEAD remain `feature/track-b3-parent-teacher-meetings` / `c803db638e4265822686bceb37044a4e7dab1e6`; the 66-path overall inventory remains unchanged, the index is empty, and there are no unmerged paths. Both preserved stashes remain present. The configured database was not accessed. No staging, commit, push, merge, switch or cleanup occurred.

### Current verdict

**FAIL/BLOCKED — the two test-only corrections require fresh runtime execution; the 69/71 evidence predates them.**

## TRACK-B3 final acceptance and checkpoint closure

### Runtime evidence reconciliation

The Lead Engineer confirms that the full affected three-suite command covering `tests\staff-self-service.security.test.ts`, `tests\parent-appointment.security.test.ts`, and `tests\counselor-appointments.security.test.ts` was executed in normal Windows CMD after the two assertion corrections and exited **0**. No implementation or test source changed after that successful execution. The confirmation did not include a test total or duration, so this report does not infer or claim a final count. The prior count-bearing run remains historical: 71 total, 69 passed, 2 failed, 0 skipped, exit 1, before the test-only corrections.

The two earlier failures are resolved as follows: the Counselor test had compared a DTO count that intentionally filters `private_followup_updated` with the persisted event count; it now separately asserts 62 persisted events and the 61-event privacy-filtered DTO, including stable replay. The Teacher test compared API DTO history against complete persisted history even though the DTO omits `actorUserId` and private `reason`; it now verifies the full persisted actor-attributed history and separately checks the sanitized DTO projection. Neither correction changed production code or exposed private fields.

### P2/P3 closure and validation

- P2 bounded history correction: one shared guard enforces a 62-event ordinary limit within the nominal 64-event capacity, reserves the no-show/correction lifecycle, limits new event serialization to 1,024 bytes, and preserves the existing 500-character reason bound. It is applied to Teacher, Parent, Principal and Counselor writers. The complete affected three-suite runtime command is Lead Engineer-confirmed passing, exit 0. The final count was not supplied; no aggregate is claimed.
- P3 arithmetic correction: historical itemized results sum to 190 backend tests and 111 mobile tests, an arithmetic sum of 301—not a consolidated execution. This reconciliation remains an arithmetic correction only.
- Final-source backend TypeScript and focused test-source TypeScript passed (exit 0); strict scoped ESLint passed with zero warnings (exit 0); whitespace/conflict checks passed (exit 0). These checks correspond to the final implementation and test source; only this completion report changed afterward.
- The earlier Node `uv_os_get_passwd returned ENOMEM` startup failure and the pre-correction 69/71 result remain historical evidence, superseded for acceptance by the user-confirmed complete three-suite exit-0 run.

### Remaining gates and final state

Conditional meeting join/video remains unavailable pending an approved provider and deployment configuration. Reminder delivery requires explicit offsets. Android Gradle/physical-device acceptance and production deployment review remain outstanding; iOS is outside this Track B3 scope. Persistent offline access remains disabled. No configured database access occurred. Legacy appointment histories near the BSON document ceiling still require a read-only inventory and, if needed, a separately reviewed transactional archive migration; no such data assessment or migration is claimed.

The approved inventory remains exactly 66 paths listed in “Exact changed-file inventory” above (35 tracked modifications and 31 untracked files). Runtime and test sources did not change after the Lead Engineer’s successful manual execution. The current branch and baseline before checkpoint commit remain `feature/track-b3-parent-teacher-meetings` and `c803db638e4265822686bceb37044a4e7dab1e6`; no files outside that inventory were introduced. Track A, integrated B2-F, both checkpoint stashes and the configured database remain preserved. Persistent offline access remains deferred.

**Final implementation verdict: PASS — TRACK-B3 READY FOR PR REVIEW; documented deployment and native acceptance gates remain.**
