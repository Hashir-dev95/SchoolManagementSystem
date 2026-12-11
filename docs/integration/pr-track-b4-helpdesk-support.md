# TRACK-B4 — Helpdesk, Complaints and Lost & Found

**Status: Backend Helpdesk runtime accepted by Lead Engineer after Parent scope correction; Android live connectivity and device acceptance remain pending.**

## Baseline and scope

TRACK-B3 is integrated in `origin/integration/team-merge` at `a0b7a2399577b7f83eac32064ce12cdae128f2d3` (merge PR #28). The B3 commit `df26abe1757990d7262d895357bb10d322bd38ea` is an ancestor. Work is isolated on `feature/track-b4-helpdesk-support`; the branch started clean at the synchronized integration baseline. No database, preserved branch, or stash was changed.

The HIRA specification PDF was not present in this repository checkout; page references 11, 50, 69 and 73 were taken from the task instructions. No AI categorization, SLA automation, external messaging, mobile evidence upload, or new notification producer was added. Existing notification infrastructure remains unchanged; users refresh the ticket screen to see updates. Existing Principal task assignment and Teacher assigned-task screens/contracts are reused; Helpdesk ticket assignment is separately Branch-scoped and visible in the staff queue.

## Implemented workflows

- Parent creates, lists, opens, and replies to tickets only under the currently verified selected child. Current relationship and exact active enrollment are rechecked on reads and writes; revoked or replaced scope conceals the record.
- Student creates, lists, opens, and replies only within the current self identity and active enrollment.
- `helpdesk`, `complaint`, and `lost_found` ticket categories are supported. Lost/found reports have separate report kinds; active Parent/Student users in the same Branch can see open found-item reports and submit a claim for staff review.
- Principal queue access is explicitly permission-gated and Branch-scoped. A Principal may manually assign a ticket to an active same-Branch Principal/Teacher, respond, resolve, reopen, and review claims. A Teacher can act only on tickets assigned to that Teacher and only under the explicit assigned-response permission.
- Ticket writes use MongoDB transactions, current session/account/Branch fences, immutable requester/record scope, optimistic document concurrency, and expected business revision. Lifecycle actions append server-attributed history. DTOs omit Branch, Student, requester, and actor identity IDs. Found-item list summaries omit conversation/history.
- Existing generic Principal tasks and Teacher assigned-work remain intact. No new role was introduced.

## Authenticated API contracts

Mounted beneath `/api/helpdesk`:

- `GET/POST /parent/children/:studentId/tickets`
- `GET /parent/children/:studentId/tickets/:ticketId`
- `POST /parent/children/:studentId/tickets/:ticketId/replies`
- `GET/POST /student/tickets`
- `GET /student/tickets/:ticketId`
- `POST /student/tickets/:ticketId/replies`
- `GET /parent/children/:studentId/lost-found` and `GET /student/lost-found`
- `POST /parent/children/:studentId/lost-found/:ticketId/claims` and `POST /student/lost-found/:ticketId/claims`
- `GET /staff/tickets`, `GET /staff/tickets/:ticketId`, and `PATCH /staff/tickets/:ticketId`

Create accepts only `category`, `reportKind` (only for `lost_found`), `subject`, and `description`. Replies require `message` and `expectedRevision`. Staff mutations accept only the enumerated action, `expectedRevision`, and action-specific `message`/`assignedTo`. Actor, role, Branch, requester, status, and history attribution are server-derived. Stale revisions return 409; concealed records return 404; malformed fields return 400; unauthenticated requests return 401; insufficient authority returns 403.

## Exact changed paths

1. `backend/src/app.ts`
2. `backend/src/constants/permissions.ts`
3. `backend/src/constants/rolePermissions.ts`
4. `backend/src/models/helpdeskTicket.ts`
5. `backend/src/routes/helpdesk.routes.ts`
6. `backend/src/server.ts`
7. `backend/src/services/helpdesk-ticket.service.ts`
8. `backend/tests/helpdesk.security.test.ts`
9. `backend/tests/helpers/student-workspace.fixture.ts`
10. `src/constants/permissions.ts`
11. `src/navigation/ParentNavigator.tsx`
12. `src/navigation/PrincipalNavigator.tsx`
13. `src/navigation/StudentNavigator.tsx`
14. `src/navigation/TeacherNavigator.tsx`
15. `src/screens/helpdesk/HelpdeskStaffScreen.tsx`
16. `src/screens/helpdesk/HelpdeskTicketsScreen.tsx`
17. `src/screens/parent/ParentWorkspaceScreen.tsx`
18. `src/screens/principal/PrincipalWorkspaceScreen.tsx`
19. `src/screens/student/StudentWorkspaceScreen.tsx`
20. `src/screens/teacher/TeacherWorkspaceScreen.tsx`
21. `src/services/helpdesk/helpdeskService.ts`
22. `__tests__/helpdesk-service.test.ts`
23. `docs/integration/deferred-work-register.md`
24. `docs/integration/pr-track-b4-helpdesk-support.md`

## Validation evidence

- Backend source TypeScript: `backend/node_modules/.bin/tsc.cmd --noEmit` — PASS, exit 0.
- Focused backend test-source TypeScript: `backend/node_modules/.bin/tsc.cmd --ignoreConfig --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext --esModuleInterop --strict --skipLibCheck --types node tests\helpdesk.security.test.ts` from `backend` — PASS, exit 0.
- Strict scoped ESLint: `node_modules\.bin\eslint.cmd --max-warnings 0` over all changed implementation, test, route, permission, and navigation files — PASS, exit 0.
- Mobile API contract tests: `node_modules\.bin\jest.cmd --runInBand --runTestsByPath __tests__/helpdesk-service.test.ts` — PASS, 5/5, exit 0.
- Android JavaScript bundle: `yarn react-native bundle --platform android --dev true --entry-file index.js --bundle-output %TEMP%\track-b4-main.android.bundle --assets-dest %TEMP%\track-b4-android-assets`, with process-local `SCHOOL_APP_DEV_API_ORIGIN=http://10.0.2.2:5000` — PASS, exit 0. This validates bundling/navigation imports, not a device run or live API connection.
- A separate `--dev false` bundle attempt failed with the configuration error because `SCHOOL_APP_RELEASE_API_ORIGIN` was not configured. No release endpoint was invented or added.
- Git whitespace: `git diff --check` for tracked changes plus a trailing-whitespace/conflict-marker scan across changed untracked source and docs — PASS, exit 0.
- Full mobile `tsc --noEmit --pretty false` — FAIL, exit 2, 74 TypeScript diagnostic lines. The filtered output contained no diagnostics naming the changed B4 source, test, permission, or navigation paths. No same-commit baseline comparison was run, so the other diagnostics are not asserted here to be inherited.
- Isolated backend runtime: attempted `node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests\helpdesk.security.test.ts` from `backend`; failed during Node 24/tsx initialization with `uv_os_get_passwd returned ENOMEM` before test discovery. This is an environment startup failure, not an application test result. **No backend runtime cases are claimed as passed.**

Manual Windows CMD command for runtime acceptance:

```cmd
cd /d D:\SchoolManagementSystem-MVP\backend
node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests\helpdesk.security.test.ts
```

The manual suite contains four isolated MongoDB HTTP cases covering Student create/read/reply and stale revision; Parent verified-child scope and relationship revocation; Principal Branch queue/assignment, assigned Teacher restriction, resolution/reopen; and Lost & Found discovery, claim, staff review and history.

## Remaining acceptance items

- Execute the four-case isolated backend HTTP suite in normal Windows CMD; runtime outcome is unknown until run.
- Verify live Android-to-backend connectivity and role-specific screens on an Android emulator/device. The bundle used the emulator host `10.0.2.2:5000`, but no backend listener/device session was available during this run.
- HIRA PDF page-level reconciliation remains unavailable because the referenced PDF was absent from this checkout.
- No new ticket push/inbox notification events or protected Helpdesk evidence attachment flow are included; these need product requirements if required for this MVP slice.
- No Android physical-device acceptance, deployment provider setup, Web/Desktop/iOS, AI/automation, or production-readiness claim is made.

## Git state

Feature branch remains `feature/track-b4-helpdesk-support`, based on `a0b7a2399577b7f83eac32064ce12cdae128f2d3`. Changes are uncommitted and unstaged; no commit, push, or merge was performed.



## Targeted Parent authorization regression — 2026-12-11

Lead Engineer manual runtime evidence: `helpdesk.security.test.ts` produced 4 tests, 3 passed, 1 failed, exit 1. The failure is the Parent own-ticket list request immediately after successful creation: expected HTTP 200, received HTTP 403. The supplied evidence does not include the response body.

Source trace: `GET /parent/children/:studentId/tickets` has the same `authenticateToken` and `requireRole('parent')` gate as the passing create route. `listOwnHelpdeskTickets` first calls `requesterScope`, then `validateParent` using the route child ID, queries by the authenticated requester, Branch and Student, and revalidates each returned record through `validateRequester` against the current verified Parent-child relationship and enrollment. The successful preceding create exercises the same canonical relationship resolver and also repeats it inside its transaction. This confirms the failure is downstream of the basic authentication/role gate, but without the 403 response body or a runnable reproduction it does not distinguish the scope call, persisted-row scope comparison, or another response-layer cause.

No implementation or test assertion was changed: the precise defect is not yet confirmed, and changing the expected status or bypassing a canonical scope check would risk weakening authorization. The regular sandbox runtime attempt again stopped before test discovery with `uv_os_get_passwd returned ENOMEM`. A supported execution retry did not return test output within 60 seconds and was stopped. Required Windows CMD reproduction:

```cmd
cd /d D:\SchoolManagementSystem-MVP\backend
node_modules\.bin\tsx.cmd --test --test-name-pattern="Parent tickets require exact current verified child scope" --test-concurrency=1 tests\helpdesk.security.test.ts
```

Current targeted static checks: backend TypeScript PASS (exit 0); focused backend test-source TypeScript PASS (exit 0); strict scoped ESLint PASS (exit 0); `git diff --check` PASS (exit 0). Runtime correction remains open pending the response message or a successful local reproduction. Existing unrelated Student, staff and Lost & Found results are not reclassified by this targeted failure.

## Parent-list denial diagnostic follow-up — 2026-12-11

Compared the successful Parent create request and failing list request. Both use the same `/helpdesk/parent/children/{studentId}/tickets` path and Bearer session; create is POST with the allowed JSON payload, while list is GET with no query or body. The mobile `helpdeskService.list` builds the same path and passes the current token. The list route applies `authenticateToken` and `requireRole('parent')`, then the service checks the exact verified child and current enrollment. This matches the established Parent authorization boundary; source inspection does not establish a request-contract mismatch or identify which canonical scope check returns the 403.

Changed only `backend/tests/helpdesk.security.test.ts` at the Parent list assertion: failure output now includes the HTTP status, sanitized response `code` (or `HTTP_<status>`), and bounded sanitized response message. The diagnostic removes Bearer values, ObjectId-shaped strings and email addresses; it does not print request headers, tokens, or request data. The expected status remains 200. No production authorization or fixture behavior changed.

Validation after this diagnostic-only test edit: backend TypeScript PASS (exit 0); focused test-source TypeScript PASS (exit 0); strict scoped ESLint PASS (exit 0); whitespace checks PASS (exit 0). The diagnostic-enabled runtime assertion has not yet executed in this environment; the prior reported 3/4 runtime result remains the latest actual runtime evidence. Run in Windows CMD:

```cmd
cd /d D:\SchoolManagementSystem-MVP\backend
node_modules\.bin\tsx.cmd --test --test-name-pattern="Parent tickets require exact current verified child scope" --test-concurrency=1 tests\helpdesk.security.test.ts
```

This is a diagnostic checkpoint, not a claimed correction. Keep the Parent verified-child, current-enrollment and revocation checks unchanged until the response identifies the exact denial. The changed-path count remains 24; the only newly edited path in this correction cycle is the existing security test file. Index remains empty; no commit, push, merge, synchronization, or B5 work occurred.

## Parent verified-child ID normalization correction — 2026-12-11

Root cause confirmed from the exact denial path: `validateRequester` passed `row.studentId` (a Mongoose `ObjectId`) to Helpdesk `validateParent`, which forwards the value to the shared `resolveVerifiedParentChild` resolver. That canonical resolver accepts a string identifier through `objectIdField`; its parse rejection is intentionally concealed as HTTP 403, `Verified child access is unavailable`. Parent creation passed the URL parameter as a string, so the same Parent and relationship succeeded during creation but failed during list/detail/reply revalidation when the persisted ObjectId was reused without normalization. No request query or mobile route mismatch exists; the mobile service supplies the child ID in the URL as required.

Correction: the Helpdesk `validateRequester` caller now converts the persisted Student ObjectId to its canonical string form before calling `validateParent`. The shared resolver and its validation were not changed. The security test now exercises successful Parent list, detail and reply, continues to assert unrelated-child denial, and continues to assert denial after relationship revocation. Cross-Branch and current-enrollment checks remain in the shared resolver.

Validation after correction: backend TypeScript `tsc --noEmit` PASS, exit 0; focused test-source TypeScript PASS, exit 0; strict scoped ESLint PASS, exit 0; whitespace checks PASS, exit 0. The full focused runtime command was attempted but the sandbox Node 24/tsx process again failed before test discovery with `uv_os_get_passwd returned ENOMEM`; this is not an application test result. Manual Windows CMD command:

```cmd
cd /d D:\SchoolManagementSystem-MVP\backend
node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests\helpdesk.security.test.ts
```

Correction-cycle files: `backend/src/services/helpdesk-ticket.service.ts`, `backend/tests/helpdesk.security.test.ts`, and this report. The overall B4 inventory remains the same 24 paths; no new path was added. Runtime acceptance remains pending manual execution. Git remains on `feature/track-b4-helpdesk-support` at baseline `a0b7a2399577b7f83eac32064ce12cdae128f2d3`; changes are unstaged, index empty, with no commit, push, merge, or B5 work.

## Final runtime acceptance — 2026-12-11

The Lead Engineer confirms successful manual Windows CMD execution after the Parent verified-child ObjectId normalization correction. The previously supplied command targeted the complete `tests\helpdesk.security.test.ts` file, not only the filtered Parent test. The suite contains Student, Parent, Principal/Teacher, and Lost & Found cases. The Lead did not provide an actual test count, so this report records the confirmed successful full-file execution without stating a count. This evidence supersedes the earlier 3/4 failure and sandbox startup failure for runtime acceptance; those remain historical records.

The Parent correction converts the persisted Mongoose Student ObjectId to the canonical string expected by `resolveVerifiedParentChild`. The shared resolver, verified relationship requirements, current enrollment check, Branch restrictions, unrelated-child denial, and relationship-revocation assertions remain unchanged. The full B4 suite exercises Parent creation/list/detail/reply, unrelated-child denial and revocation, plus Student, staff Branch/assignment, and Lost & Found flows. The integrated Parent authorization implementation was not modified.

Final-source static evidence after the correction: backend TypeScript PASS (exit 0); focused backend test-source TypeScript PASS (exit 0); strict scoped ESLint PASS (exit 0); whitespace checks PASS (exit 0). Existing mobile API contract tests (5/5) and Android development bundle passed before the backend-only correction; mobile source was unchanged. Android live API connectivity and physical-device acceptance remain pending. Existing root mobile TypeScript diagnostics and release-bundle configuration limitation remain recorded above and are not represented as passing.

The deferred-work register remains accurate: B4 Helpdesk implementation/runtime is complete; Android connectivity/device acceptance, HIRA PDF page-level confirmation, provider-dependent production gates and separately owned AI/automation remain deferred or pending as listed.
