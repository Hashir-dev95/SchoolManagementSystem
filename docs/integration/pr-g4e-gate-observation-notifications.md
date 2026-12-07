# Gate Observation Notifications

## Baseline

Clean integration/team-merge baseline b964d1af0d56a3b1e9eb1b5c7e170ef7a50ebb96. Fetched origin/integration/team-merge and confirmed 0 ahead/0 behind before creating feature/g4e-gate-observation-notifications. The deferred stash b4a9849fe7f547c9a1531a6bcb4c3ea90b6cb1ae remains untouched. No configured database access or mutation; runtime tests use isolated synthetic replica sets.

## Approved event and recipient contract

Only canonical entry_observed and entry_retracted GateEvents produce notices. Eligible recipients are active same-Branch Parents whose current canonical verified ParentStudentLink authorizes this exact Student and enrollment through resolveVerifiedParentChild. Multiple link candidates are deduplicated by Parent identity; ambiguous/invalid proofs deny delivery. No Principal, unrelated guardian, or Branch-wide audience was introduced.

The producer in gate-notification.service.ts runs after the event save inside the source Gate transaction. Existing Notification event-recipient uniqueness is reused. The immutable GateEvent is the operation receipt: duplicate/replayed operations return before publication, while conflicting payloads remain rejected. Retractions retain the original event and create their own distinct notice. No external delivery providers are invoked.

Preview title: A school observation was updated.

Preview body: Open the school app to view information available to your account.

These fixed fields contain no Student names, timestamp, precise location, Gate/operator identifiers or correction reasons. The sourceType and deepLinkType are gate_event, sourceRevision is 1 for each immutable event, and protected link context binds event ID, Student ID and exact enrollment. Existing startup initialization already creates Notification's unique event-recipient index; no new collection or startup index path was needed.

## Protected inbox authorization

Notification list, detail and mark-read now compose the existing custody authorization predicate with the new Gate predicate. The custody producer and its authorization function were not changed. The Gate predicate checks the persisted source event and reciprocal Branch, event type, revision and link IDs, then reuses current Parent-child/enrollment authority. Parent, link/verifier and enrollment fences protect against concurrent revocation. List filtering runs before total, unread, status filtering and pagination. Loss of access conceals retained notifications rather than deleting history.

Existing authenticated inbox routes still enforce current account/session identity, ownership and Branch. Forged source or link context fails closed. Notification delivery never establishes location, custody or release authority.

## Mobile behavior

The existing Parent inbox re-fetches an authorized notification detail before navigating. A typed Gate link selects the existing ParentWorkspace Gate events pane with Student/enrollment/event context. Canonical verified children are fetched again; a missing or replacement enrollment does not fall back to a different child. The existing protected Gate history API is then called again. If the target is not present in the permitted recent history, the panel shows unavailable instead of presenting another event as the linked observation.

History remains keyed/fenced across account, role, token, Branch, Student and enrollment changes; its load also depends on the target event. Denied responses clear data and 401 invokes existing logout behavior. The pane describes historical observations, unknown current location, and unavailable physical release. A retraction remains an attributed correction, never a confirmed departure.

## Actual validation

Backend directory D:\SchoolManagementSystem\backend:

    cmd.exe /d /c "node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\gate-event.security.test.ts tests\custody-safety-notification.security.test.ts tests\notification-inbox.security.test.ts"

Final result: 55 tests passed, 0 failed, 0 skipped, 0 cancelled; exit 0; 36803.6137 ms. Includes real transactional Gate creation/replay/concurrency, Parent and Branch isolation, relationship/enrollment revocation, generic payload exclusion, count/pagination concealment, detail/mark-read denial, rollback after event write and rollback after notification write, retained retractions, existing custody delivery matrix and canonical inbox regressions. Existing operational release denials remain asserted.

Backend TypeScript: npx tsc --noEmit — exit 0.

Focused test-source TypeScript:

    npx tsc --ignoreConfig --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --esModuleInterop --skipLibCheck --types node tests/gate-event.security.test.ts

Exit 0.

Root D:\SchoolManagementSystem:

    npx jest __tests__/notification-inbox.test.tsx __tests__/notification-inbox-service.test.ts __tests__/gate-events.test.tsx __tests__/parent-workspace.test.tsx --runInBand

Final result: 80 passed, 4 suites passed, exit 0, 9.264 seconds. New navigation assertion verifies current authenticated notification detail is re-read before exact Parent workspace navigation. Existing denial, stale-response, account/child switching and safe history tests remain included.

Focused mobile TypeScript:

    npx tsc --noEmit --strict --target ES2022 --module ESNext --moduleResolution bundler --jsx react-native --esModuleInterop --allowSyntheticDefaultImports --allowJs --skipLibCheck --types jest --lib ES2022,DOM src/screens/notifications/NotificationInboxScreen.tsx src/screens/parent/ParentWorkspaceScreen.tsx src/components/gate/GateEventHistory.tsx

Exit 0. No root TypeScript configuration change or full-project TypeScript pass is claimed.

Scoped ESLint over all changed source/test paths, --max-warnings=0: exit 0. Git diff --check and explicit untracked whitespace checks are required in the final closure check.

Android JavaScript bundle:

    $env:SCHOOL_APP_RELEASE_API_ORIGIN='https://synthetic-school.example.org'; npx react-native bundle --platform android --dev false --entry-file index.js --bundle-output (Join-Path $env:TEMP 'gate-notifications.bundle') --assets-dest (Join-Path $env:TEMP 'gate-notifications-assets')

Exit 0; 19 assets copied under OS temporary storage. Synthetic origin only; no production connectivity asserted. No Android native/device or comprehensive acceptance run, no iOS work, no dependency change.

## Remaining limits and safety boundaries

The existing Gate history API shows a bounded recent 100 entries. An older deep-linked event outside that page displays unavailable; full historical archive paging is not implemented by this bounded notification change. Notices are in-app only. Production delivery operations and Android physical-device acceptance remain separate.

Physical Student release, operational checkout, pickup activation, QR/OTP and automatic custody clearance remain disabled. No attendance mutation, GPS/background collection, SMS/WhatsApp or push provider was added. No school operational procedure or school authorization evidence was invented.

## Exact changed files

- __tests__/notification-inbox.test.tsx
- backend/src/models/notification.ts
- backend/src/services/gate-event.service.ts
- backend/src/services/gate-notification.service.ts
- backend/src/services/notification.service.ts
- backend/tests/gate-event.security.test.ts
- src/components/gate/GateEventHistory.tsx
- src/navigation/ParentNavigator.tsx
- src/screens/notifications/NotificationInboxScreen.tsx
- src/screens/parent/ParentWorkspaceScreen.tsx
- src/services/notifications/inboxService.ts

- docs/integration/pr-g4e-gate-observation-notifications.md

## SHA-256 fingerprints

The report itself is excluded.

    edb15ad581b7482127b40dcd8260ae756db63008031ca007b357a9e8de40be0b  __tests__/notification-inbox.test.tsx
    d9527797c945ac65b2010447fdceb5d20cb38dc6bea2772249f53b65ae6054f9  backend/src/models/notification.ts
    6a9aafe1a9d3c8c981f5fc8aecb2c4e07b96dddcda1b6495a37cfbd1d7e95d57  backend/src/services/gate-event.service.ts
    d184f5003ce7598dbc8a7432e731b9b99836f03ce6ea5306f0f01cb1df26e940  backend/src/services/gate-notification.service.ts
    2644598cdaa430acc4bb1c8607b9120681edb05b4cecd7d0238005469171f3ba  backend/src/services/notification.service.ts
    dc028fce6ae3d34b1e516545e173e9ec853c80396d0802fc65f41d932cdade66  backend/tests/gate-event.security.test.ts
    fc055437f96ea6513af30d52069ecc071d224272b4b61b8bb5140d92ef0143c7  src/components/gate/GateEventHistory.tsx
    6e6c8b6b374c764439085e699d071ec9d95dccf2e802bf959911c1a672d506cc  src/navigation/ParentNavigator.tsx
    fee7bb167097a1129dd12ef8b214c458a9d1e09acd39f7b14f718273d6c6197a  src/screens/notifications/NotificationInboxScreen.tsx
    0230631452392eb08978f7f3fa7a4a4c979ce4065eb5df87240e353a70cc0870  src/screens/parent/ParentWorkspaceScreen.tsx
    33b6f616dea430c1caf7b6b604c6881eaf66a1f67c1df533ec7d32f9de7c2290  src/services/notifications/inboxService.ts

## Final state

HEAD remains b964d1af0d56a3b1e9eb1b5c7e170ef7a50ebb96 on feature/g4e-gate-observation-notifications. All changes remain unstaged, index empty; no commit, push, merge or stash operation. Main, feture, Faraz Reference and the deferred stash are preserved.

PASS — Gate observation notifications implemented and validated within the existing recent-history bounds; operational release remains unavailable.
