# Canonical Gate Event Functionality

## Baseline and delivery scope

- Verified clean integration/team-merge baseline: 5804405119cb96dd4e569279e322759103ad593c.
- Fetched origin through supported elevated execution after ordinary Git encountered FETCH_HEAD permission denial. Local integration and fetched origin/integration/team-merge were equal (0 ahead, 0 behind).
- Created the single authorized branch: feature/g4e-gate-event-functionality. HEAD remains the baseline; implementation is uncommitted and unstaged.
- Preserved deferred B2-6B stash b4a9849fe7f547c9a1531a6bcb4c3ea90b6cb1ae.
- Tests use the existing isolated MongoDB replica-set helpers. The configured development database was not accessed or changed.

## Canonical contract and reused authority

GateEvent is a separate append-only observation record. It stores canonical Student, current enrollment, Branch, Gate, assignment, server-derived operator, server recording timestamp, explicit event type, operation fingerprint and operation identity. It permits only entry_observed and entry_retracted. A correction links to the original event, requires a 10–500 character reason, and retains the original. The operator must currently hold entry_record duty at the same Gate and may correct only their own original observation. This is an audit of what the operator reported; software does not independently prove the physical observation.

The Gate Staff permission map now grants only gate.entry.record. A role alone is insufficient: every Gate operation also uses withGateAssignmentContext, registered current session/account checks, active Branch and Gate, the exact current assignment, its interval/revocation, and explicit entry_record duty. The old requireGateDuty operational helper and requireAutomatedReleaseAuthority remain deny-only. No pickup verification or checkout grant was added.

The service resolves Student placement through resolveStudentReadScope, requires the exact current enrollment, and fences Student, Student User and enrollment dependencies. It reuses the academic catalog transaction lock, current operator/session/Gate/assignment fences and final assignment checks. Equivalent concurrent requests serialize and reuse the same event ID; a different fingerprint for the same operator/operation returns 409. Authorization runs before receipt replay. Failures roll back the event with its embedded operation receipt.

Model and collection mutation protections are reused from custodyPolicyHistoryIntegrity. The save permit issuer is private to gate-event.service.ts; the exported consume predicate can only consume an existing exact-document, one-use, active-transaction context. Public model save/query/collection operations cannot create their own permit. Corrections append new events rather than updating records. These are supported application writer guarantees, not database-level immutability, cryptographic tamper evidence, or a defense against privileged direct-driver access.

Parent history uses the existing withParentApplicationWriteAuthority scope and its current registered session, verified ParentStudentLink, exact Student/enrollment/Branch proofs and dependency fences. History is concealed after relationship/enrollment loss and retained in storage. No other guardian identity or correction reason is returned. The last confirmed observation excludes retracted entries independently of the bounded history page. No observation yields Unknown.

Principal safety reads require an active persisted Principal in its current Branch, registered session and principal.safety.view. The existing withPrincipalWriteAuthority boundary fences actor/session/Branch at transaction completion. Each entry is checked against current canonical Student/enrollment scope before its minimal DTO is returned. The authorized Principal DTO adds only the Student display name. No protected count/total is exposed.

Key source evidence:

- backend/src/services/gate-event.service.ts:33 — consuming a private exact-document permit.
- backend/src/services/gate-event.service.ts:49 — current canonical Student/enrollment validation and fences.
- backend/src/services/gate-event.service.ts:86 — strict observation/correction writer and replay.
- backend/src/services/gate-event.service.ts:197 — retained history and last non-retracted observation.
- backend/src/models/gateEvent.ts:41 — operation and correction uniqueness indexes.
- backend/src/models/gateEvent.ts:53 — shared mutation guards and protected saves.
- backend/src/server.ts:89 — required GateEvent indexes initialized by the existing startup pattern before listen.

## HTTP contracts

All endpoints return success/data or sanitized errors and Cache-Control: no-store. Authentication middleware is scoped to these paths; unrelated routes retain their original middleware behavior.

| Method / path | Contract |
| --- | --- |
| GET /api/gate/observations | Current operator's applicable entry-recording assignments; at most 50 candidates, reauthorized individually |
| GET /api/gate/observations?gateId=…&assignmentId=… | Canonical eligible Student roster for the exact assignment, with Student ID, current enrollment ID and display name |
| POST /api/gate/observations/:gateId/:assignmentId | Strict body: studentId, enrollmentId, type, clientOperationId; a retraction also requires correctsEventId and reason |
| GET /api/gate/observations/:gateId/:assignmentId/students/:studentId?enrollmentId=… | Current operator's own observations at this Gate, exact current enrollment |
| GET /api/parent/me/children/:studentId/gate-events | Current verified-child history and lastConfirmedEvent |
| GET /api/principal/gate-events | Current Branch safety-authorized observations, with canonical current Student names |

Unknown body/query fields and unsupported event types are rejected. The client cannot set Branch, operator attribution or timestamp. Errors follow 400 invalid input, 401 invalid account/session, 403 missing capability, 404 concealed context and 409 replay/correction conflicts. Unexpected errors are generic 500 responses.

Read DTOs contain event ID, canonical Student/enrollment IDs, explicit type, server recording timestamp and correction reference. Parent DTOs omit operator, correction reasons, operation fingerprint and confidential custody data. All read envelopes explicitly keep physicalReleaseAllowed false.

## Android mobile integration

- Extended the existing GateFoundationScreen. Server-authorized assignments and canonical Student roster provide all mutation identifiers. There is no arbitrary ID or second identity form.
- The operator explicitly confirms an observed entry. A later retraction is separately attributed, requires a reason, and references the original record. Own history can be reopened after navigation/refresh.
- Duplicate taps are fenced. An uncertain retry retains the same content-bound operation ID. A 409 requires refreshing/reselection rather than silently replacing server state.
- ParentWorkspaceScreen reuses its current verified-child selector and enrollment context and adds a Gate events pane; it does not create another child-selection context.
- PrincipalSafetyOverviewScreen reuses its existing safety workspace and adds the scoped observation panel.
- Shared GateEventHistory is keyed by account, role, Branch, token, Student and enrollment. Focus cleanup and generation fences suppress old data/denials after switching, logout or blur. Current denial clears protected information; 401 uses the existing logout lifecycle.
- Historical observations are explicitly labelled as such. Unknown current physical location, unavailable checkout and physical-release restrictions are stated on screen. A recorded entry is not a live location signal.

## Notification decision

No new notification producer is enabled. The approved audience contract in docs/integration/pr-g4e-custody-safety-notifications.md:14 covers administrative record transitions, formal custody/collector verification lifecycle events and custody exceptions. It does not approve Gate entry observation recipients or disclosures. Searches of the notification producers found no approved entry-observed audience contract. The current task explicitly requires leaving a new producer disabled in this situation. Existing inbox, safety alerts and custody notifications were not modified. Tests assert no Notification or StudentCustodyState record is created by an entry or rolled-back observation.

## Actual validation

Package scripts were inspected. The backend generic npm test script is a placeholder, so the installed Node/tsx test runner was used directly.

Backend working directory: D:\SchoolManagementSystem\backend

    cmd.exe /d /c "node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\gate-event.security.test.ts tests\gate-foundation.security.test.ts tests\bootstrap.security.test.ts"

Final result: 57 tests, 57 passed, 0 failed, 0 skipped, 0 cancelled; exit 0; 43862.5066 ms. This includes 13 new Gate-event cases, 27 existing foundation cases and 17 existing bootstrap cases. The bootstrap suite was included after self-review corrected initially over-broad authentication middleware scope on the new router.

Earlier directly applicable result: 40/40 combined Gate-event/foundation cases passed. After the Mongoose query typing correction, the isolated new suite also passed 13/13, exit 0, 22366.198 ms. These are overlapping executions, not additional unique tests.

Root working directory: D:\SchoolManagementSystem

    npx jest __tests__/gate-events.test.tsx __tests__/gate-event-api.test.ts __tests__/gate-foundation.test.tsx __tests__/parent-workspace.test.tsx __tests__/principal-safety.test.tsx __tests__/principal-safety-service.test.ts --runInBand

Final mobile result: 65 tests passed in 6 suites; 0 failed; exit 0; 6.064 seconds. Coverage includes exact API paths/payloads, canonical roster selection, separate corrections, stable retry IDs, simultaneous-tap fencing, 401/403/404 concealment, Parent Unknown state, child/account/token/Branch/logout stale-response isolation, Principal safety presentation, and existing Parent/safety behavior.

Backend static commands (backend directory):

    npx tsc --noEmit
    npx tsc --ignoreConfig --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --esModuleInterop --skipLibCheck --types node tests/gate-event.security.test.ts

Both passed, exit 0. A Mongoose typed-filter overload in the new operator-history query was corrected with typed where/equals chaining; no authorization condition was removed.

Focused mobile and test-source TypeScript (root):

    npx tsc --noEmit --strict --target ES2022 --module ESNext --moduleResolution bundler --jsx react-native --esModuleInterop --allowSyntheticDefaultImports --allowJs --skipLibCheck --types jest --lib ES2022,DOM src/services/gate/gateEventService.ts src/components/gate/GateEventHistory.tsx src/screens/gate/GateFoundationScreen.tsx src/screens/parent/ParentWorkspaceScreen.tsx src/screens/principal/PrincipalSafetyOverviewScreen.tsx __tests__/gate-events.test.tsx __tests__/gate-event-api.test.ts __tests__/gate-foundation.test.tsx

Passed, exit 0. The first ad hoc invocation omitted allowJs and reported the pre-existing JavaScript API-origin module; the corrected invocation includes existing JavaScript imports, without weakening strict TypeScript checks or modifying compiler configuration.

Strict ESLint, root (all 17 source/test paths listed below), with --max-warnings=0: passed, exit 0. The final route-only recheck also passed after narrowing middleware scope. Git diff --check and explicit whitespace checks include tracked and untracked paths.

Whole-repository npx tsc --noEmit remains non-green (exit 2). A current filtered run found zero diagnostics in the changed Gate, ParentWorkspace and PrincipalSafetyOverview paths. No exact historical root diagnostic count or unchanged-baseline comparison is claimed; scoped backend/mobile checks above pass. No root compiler setting was changed.

Android JavaScript bundle, root:

    $env:SCHOOL_APP_RELEASE_API_ORIGIN='https://synthetic-school.example.org'; npx react-native bundle --platform android --dev false --entry-file index.js --bundle-output (Join-Path $env:TEMP 'gate-events.bundle') --assets-dest (Join-Path $env:TEMP 'gate-events-assets')

Passed, exit 0. Synthetic HTTPS origin used solely for bundling; no deployed API connectivity claimed. Output and 19 assets were written under the OS temporary directory. No native dependency or native build configuration changed. Android native build/device, emulator and comprehensive physical-device acceptance were NOT RUN. No iOS work was performed.

## Corrections found during implementation

- The first model-mutation regression incorrectly awaited an entry point that synchronously throws. It now asserts that exact guard and reloads the unchanged event. Production mutation protection was retained.
- The shared Jest native UUID mock returned a constant; the correction test now supplies distinct deterministic operation IDs to prove new logical operations differ while uncertain retry IDs remain stable.
- The legacy Gate screen test now selects Sign out by its explicit title because the workspace also contains Refresh assignments; release-denial assertions remain intact.
- Final self-review narrowed new authentication middleware to the new paths so public/bootstrap and existing unrelated routes remain independent.

## Bounds, remaining MVP gaps and deployment dependencies

- This implementation returns recent history/Principal observations and eligible Gate roster in bounded lists of 100, plus up to 50 assignment candidates. Full archive browsing and larger roster pagination/search are not implemented; those limits are shown on screen. Last-confirmed Parent state is independently derived and does not become Unknown merely because an older observation lies outside the displayed history page.
- Entry-observation notification audiences require explicit school/product approval; no recipient rule was invented.
- Operators and active duty assignments must be genuinely provisioned by authorized school administrators. All test accounts/data are synthetic.
- Native Android device acceptance remains pending. Bundle/Jest success is not physical-device acceptance or operational Gate readiness.
- Operational checkout, physical Student release, pickup activation, QR/OTP release and automatic custody clearance remain independently disabled. No location collection, attendance mutation, custody verification or Early Exit operational approval was introduced.
- Existing database identity-recovery, production storage/scanning/retention and school operational-policy dependencies are not resolved by this feature.

## Exact changed files

- __tests__/gate-event-api.test.ts
- __tests__/gate-events.test.tsx
- __tests__/gate-foundation.test.tsx
- backend/src/app.ts
- backend/src/constants/rolePermissions.ts
- backend/src/models/gateEvent.ts
- backend/src/routes/gate-event.routes.ts
- backend/src/server.ts
- backend/src/services/gate-authority.service.ts
- backend/src/services/gate-event.service.ts
- backend/tests/gate-event.security.test.ts
- backend/tests/gate-foundation.security.test.ts
- src/components/gate/GateEventHistory.tsx
- src/screens/gate/GateFoundationScreen.tsx
- src/screens/parent/ParentWorkspaceScreen.tsx
- src/screens/principal/PrincipalSafetyOverviewScreen.tsx
- src/services/gate/gateEventService.ts

- docs/integration/pr-g4e-gate-event-functionality.md

## SHA-256 source fingerprints

These hashes cover the validated source/test files; this report is excluded from its own fingerprint list.

    f405cd9cb9687b72303716ed5ae32c03e97f957bded2856da2a3da7700df0532  __tests__/gate-event-api.test.ts
    cbaec7cad17a4c713000032f1b526e50eb757d4508dcaff81cab3f4e0a425969  __tests__/gate-events.test.tsx
    3a3929d3d0bd98a10042fd8cad209046ec5ec92646dbfbc23ea9aeecaef16be4  __tests__/gate-foundation.test.tsx
    ef14aa8a5995d89dd1f3d7a012be4bcdc5524177fc7ae81757525ac2dd420d78  backend/src/app.ts
    041ab37e2a63ca55867637ac9ad4134b8927d957c8453584673e6f2f423ff2fc  backend/src/constants/rolePermissions.ts
    137dfcaf6e28fcfd16d1e73f93f22bedfd32e8eb9e5934f1fa91ecdeb06ccf5c  backend/src/models/gateEvent.ts
    81e455b90a5c71d471077ec3cb678bbcf87cd2c86e943fc215859adf08489743  backend/src/routes/gate-event.routes.ts
    94c5f63b06891f0f7c69403e80150334e25e83b2e924e21cbd731d420fb270c2  backend/src/server.ts
    5dffcb2007ed0d7ddbad80575d78fb89fa1d1ab9554cb7c0a085408d3bf21673  backend/src/services/gate-authority.service.ts
    d92e99047ef43dc75615c261e6b11ecf9fa2b3ca2aad07015d97354668c5a364  backend/src/services/gate-event.service.ts
    5dc3705ac20857c1d716fbefd1eae194dbf9868ff252afbc689aea89880454f5  backend/tests/gate-event.security.test.ts
    1355c16e7b716e6149865e06c4aa2d9c0f7a3bd1ffdc07de6298a02ed460f225  backend/tests/gate-foundation.security.test.ts
    0f0df7026f5ce5aef6a67f075275f2657fca7587d62f29f0ccf2d81d8bebfa02  src/components/gate/GateEventHistory.tsx
    cab6d506576f885e010e1584664173e5bfe51aaceef709893f36dda74b607703  src/screens/gate/GateFoundationScreen.tsx
    b261a8c6f225a47ce0012a93ff4aebc931c647f5f811739969c7325432747ed1  src/screens/parent/ParentWorkspaceScreen.tsx
    da41daa4ef7463d37d08c78698caa7b6f451e37698d105b124fd551924580731  src/screens/principal/PrincipalSafetyOverviewScreen.tsx
    424e4a87c9178109e600f2ed3f18fc84233bdc2b29d2d37a84a318d0c092bf9b  src/services/gate/gateEventService.ts

## Final Git state and verdict

Feature branch: feature/g4e-gate-event-functionality. HEAD: 5804405119cb96dd4e569279e322759103ad593c. The index is empty; all implementation and report changes are unstaged. No commit, push, merge or stash operation was performed. Protected branches and the deferred stash remain preserved.

PASS — Confirmed entry-observation recording, scoped recent history and mobile safety presentation implemented and validated within the documented bounds. This is not approval for operational release or complete Phase G/device acceptance.
