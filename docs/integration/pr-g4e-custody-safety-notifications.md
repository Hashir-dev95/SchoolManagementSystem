# G4e — Custody Notifications and Safety Alerts

## Scope and baseline

- Feature branch: `feature/g4e-custody-safety-notifications`
- Starting HEAD: `33dc6a408ad2e04aabd219830e038a8a3d17bdc6` (the feature branch remains at this source baseline; changes are unstaged).
- Approved policy: Lead Engineer approval in “Approved Product Policy — Custody Notifications and Safety Alerts.”
- No configured database was modified. The deferred B2-6B stash was preserved.

This change reuses the canonical Notification inbox and Principal Safety Alert infrastructure. It does not add a notification collection, external delivery provider, custody decision authority, or operational release behavior.

## Implemented event contract

| Audience | Event | Delivery rule |
| --- | --- | --- |
| Parent | Administrative record changes requested, review completed, revoked, or invalidated | Only the original requester, after current active Parent, same-Branch, verified child link, enrollment, record ownership, and record-read authorization checks. |
| Principal | Student custody or collector identity decision, revocation, or invalidation | Only active same-Branch Principals with explicit current authorization for the exact record and verification category. The initiating actor is excluded. |
| Principal safety overview | Formal Student custody or collector identity revocation or invalidation | Creates one generic `custody_exception` alert. It is an administrative verification exception, not a physical incident, emergency, or location report. Exact record authority is rechecked on list, detail, and action. |

Parent notices are never produced for formal verification outcomes. Notification title and body are fixed generic text. They contain no decision outcome, reason, evidence content, identity detail, or internal storage information.

## Authorization, persistence, and navigation

- Producers run in the source lifecycle transaction. Notification rows and custody exception alerts roll back with the source mutation. External SMS, WhatsApp, push delivery, and other provider work is not started inside that transaction.
- Existing unique notification-event and new custody-alert source indexes make delivery idempotent for recipient, event, record, and revision. Required indexes are initialized before server listen by the existing startup index gate.
- Inbox list filtering, total/unread counts, detail, and mark-read reauthorize custody links against the current persisted account/session and exact current record authority. The list query retains recipient and Branch fields internally for that authorization check, filters unauthorized rows before calculating totals and pagination, and omits those internal fields from the DTO. Revoked access conceals the entry and removes it from protected counts.
- Parent deep links carry record, selected scope, and enrollment references, but the existing Parent screens require the current verified child/proposal and fetch the record through authenticated APIs. Principal links enter the existing scoped custody screen and use its protected detail/verification reads.
- Custody alerts are excluded from Branch-only safety summary counts. The alert list, detail, and action paths check current exact record-level authority.
- A notification, administrative review, formal verification, or alert never grants pickup eligibility, Early Exit approval, Gate checkout, QR/OTP, or physical Student-release authority. The deny-only operational evaluator is unchanged.

## Targeted closure findings

1. The broader regression failure came from an obsolete export inventory: it rejected `hasCollectorModelWriteContext`, although the integrated collector identity model imports that helper for its native collection write guard. Source tracing confirms the helper only reads the service module's private `AsyncLocalStorage` context and checks model name plus an active transaction. It cannot create or return a writer permit. Permit context is created only inside private `persistCollectorDocumentInTransaction` after canonical service authorization; that function is not exported. Model hooks also bind consumption to the exact document, session, model name, and one-time context.
2. The export assertion now includes the intentional read-only predicate. A new regression checks it is false outside and inside a transaction without the private context, attempts a fully shaped direct `CollectorIdentityVerification.save()`, expects the scoped-service-writer rejection, and verifies no decision persisted. Existing service/model API inventory assertions still reject exported factories and permit issuers.
3. The expanded inbox test exposed a real projection defect: `listOwnNotifications` selected the protected source fields but omitted `recipientUserId` and `branchId`, which `authorizeCustodyNotification` requires. Valid protected notifications were therefore hidden from list results (while detail authorization worked). The projection now includes those fields for the internal check only; the DTO remains whitelisted. Tests prove an authorized notice appears, then disappears from list and total/unread counts after ParentStudentLink revocation.

No production change was needed for the collector helper contract. The notification list projection correction is the only additional production correction in this closure.

## Event and security test mapping

| Approved behavior | Direct test evidence |
| --- | --- |
| Parent Student administrative transitions | `all approved Student administrative transitions notify only the current requester`; verifies all four event names and generic payload. |
| Parent collector administrative transitions | `all approved collector administrative and formal events preserve requester and reviewer separation`; verifies all four admin event names. |
| Parent recipient reauthorization and list counts | `Parent administrative transition notification is generic, transactional and concealed after link revocation`; verifies detail and list before revocation, then concealed detail/list and reduced protected totals. |
| Principal Student formal decisions | `all approved formal Student decisions reach only authorized Principals; alerts are limited to revoke and invalidate`; covers decision, revoked, invalidated; verifies no Parent delivery and alerts only for the latter two. |
| Principal collector formal decisions | `all approved collector administrative and formal events preserve requester and reviewer separation`; covers decision, revoked, invalidated with Principal-only delivery and alert rules. |
| Exact Principal access and alert list/detail/actions | `formal Student custody events notify only explicitly authorized Principals and create deduplicated administrative alerts for revocation`; verifies authorized list/detail, then revoked-grant list concealment, 404 detail, and 404 action. |
| Transaction rollback | `rolled back custody mutation publishes no notification or safety alert`; verifies no orphan rows after abort. |
| Deduplication, payload privacy, existing recipient/Branch isolation | Focused tests above plus existing notification foundation/inbox, chat-notification, collector verification, and HTTP integration regressions in the 172-test command below. |
| Protected navigation and safe status language | The unchanged mobile regression suites cover notification inbox, custody record screens, and Principal safety screens; protected targets are fetched through their existing authenticated record services. |

These tests exercise all approved event categories. They do not prove production delivery-provider behavior; no provider is integrated.

## Changed-file inventory

There are 26 changed paths: 25 implementation/test paths and this report:

1. `__tests__/custody-record-screens.test.tsx`
2. `__tests__/notification-inbox.test.tsx`
3. `backend/src/controllers/safety-alert.controller.ts`
4. `backend/src/models/notification.ts`
5. `backend/src/models/safetyAlert.ts`
6. `backend/src/server.ts`
7. `backend/src/services/collector-verification-record.service.ts`
8. `backend/src/services/custody-safety-notification.service.ts`
9. `backend/src/services/notification.service.ts`
10. `backend/src/services/safety-alert.service.ts`
11. `backend/src/services/safety-overview.service.ts`
12. `backend/src/services/student-custody-record.service.ts`
13. `backend/src/services/student-custody-verification.service.ts`
14. `backend/tests/custody-safety-notification.security.test.ts`
15. `backend/tests/collector-verification-record.security.test.ts`
16. `src/navigation/ParentNavigator.tsx`
17. `src/navigation/PrincipalNavigator.tsx`
18. `src/screens/notifications/NotificationInboxScreen.tsx`
19. `src/screens/parent/ParentCollectorRecordsScreen.tsx`
20. `src/screens/parent/ParentCustodyRecordsScreen.tsx`
21. `src/screens/principal/PrincipalCustodyRecordsScreen.tsx`
22. `src/screens/principal/PrincipalSafetyDetailScreen.tsx`
23. `src/screens/principal/PrincipalWorkspaceScreen.tsx`
24. `src/services/notifications/inboxService.ts`
25. `src/services/principal/principalService.ts`
26. `docs/integration/pr-g4e-custody-safety-notifications.md`

## Validation evidence

All runtime persistence tests use isolated synthetic MongoDB replica-set fixtures.

| Check | Command / result | Exit |
| --- | --- | --- |
| Focused custody notification security suite | From `backend`: `node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\custody-safety-notification.security.test.ts` — 6 passed, 0 failed, 0 skipped | 0 |
| Exact broader backend regression group, including collector suite | Same runner with `custody-safety-notification.security.test.ts`, `notification-foundation.security.test.ts`, `notification-inbox.security.test.ts`, `teacher-notification.security.test.ts`, `chat-notification.security.test.ts`, `custody-record-http.integration.test.ts`, and `collector-verification-record.security.test.ts` — 172 passed, 0 failed, 0 skipped | 0 |
| Backend TypeScript | From `backend`: `node_modules\.bin\tsc.cmd --noEmit --pretty false -p tsconfig.json` | 0 |
| Focused test-source TypeScript | From `backend`: strict `tsc --ignoreConfig --noEmit` over `custody-safety-notification.security.test.ts` and `collector-verification-record.security.test.ts` with NodeNext options | 0 |
| Backend strict ESLint | Scoped ESLint with `--max-warnings 0` over changed backend source and both changed security test files | 0 |
| Mobile regressions | `node_modules\.bin\jest.cmd --runInBand --runTestsByPath __tests__/notification-inbox.test.tsx __tests__/custody-record-screens.test.tsx __tests__/principal-safety.test.tsx __tests__/principal-safety-service.test.ts` — 4 suites, 106 tests passed | 0 |
| Mobile strict ESLint | Scoped ESLint with `--max-warnings 0` over changed mobile source and test files | 0 |
| Root TypeScript | Prior run: `node_modules\.bin\tsc.cmd --noEmit --pretty false` — 92 diagnostics in existing files and none in changed application files. The final closure changes beyond that run were backend test assertions/coverage and a single source projection field; scoped backend and focused test-source TypeScript both pass. Root check exits 2 and is not a project-wide TypeScript pass. | 2 |
| Android JavaScript bundle | `SCHOOL_APP_RELEASE_API_ORIGIN=https://api.example.com` (synthetic build input only), then React Native CLI Android release bundle to a temporary directory — bundle and 19 assets written successfully. This is not a deployed endpoint or device test. | 0 |
| Git whitespace | `git diff --check`, plus explicit trailing-whitespace scan of untracked implementation/test/report files | 0 |

The sandboxed Node attempt failed before test discovery with `uv_os_get_passwd returned ENOMEM`. The same focused and regression commands then passed using supported Windows CMD execution.

Android physical-device acceptance, production notification delivery, production storage/scanning/retention, and school-specific policy/authority provisioning remain separate acceptance or deployment gates. No iOS implementation or validation was undertaken.

## Source fingerprints

SHA-256 of each changed implementation/test file at report completion. The report itself is excluded.

```text
__tests__/custody-record-screens.test.tsx 136b9ee79839bde6ba629c356dabec95f29086fccb849cef50181fafd40a8e47
__tests__/notification-inbox.test.tsx bdec5d8aea682c8594b108839d56f8c4b6634ee86f6cd7fb3eeb8ee5762b6ebd
backend/src/controllers/safety-alert.controller.ts 940b22e902f5f2824f8082fac833798674724a4dfdfe95de8aca26de3f81996d
backend/src/models/notification.ts b307518fd137ed9605d0a0470c2640ecb0766c37b335fc9f91f53ad7cc0ed76b
backend/src/models/safetyAlert.ts 9d5080db0099b657b234c5e55a606ff4b4f65b15df62dce20ee2cb1a314ad207
backend/src/server.ts 32128ff02d5f7c20d9bdcee70b16d5f9465746a847fe4dc3da5bc47a7f72da18
backend/src/services/collector-verification-record.service.ts e881bb7a679cda7b030406caa35a94764e2b5149d43cce16c8744773f99c1d9f
backend/src/services/custody-safety-notification.service.ts 66b387e933cd76f8b80544806ebaa490db1d70005c3c501ab6cc30af9fbf8685
backend/src/services/notification.service.ts cec5efb0425df2b3fc64cb3a45c955cb15550f0ffb01f94a561af154c1af91f5
backend/src/services/safety-alert.service.ts baa4cdf93a7fae763a5fe11ccc3730e7c4e63dfa5cc7babb20992a0afe8a6c53
backend/src/services/safety-overview.service.ts d1f5fe260f20dd6f330c86b2d3977e94613884dabf4ac8ca082445407ae897df
backend/src/services/student-custody-record.service.ts e7c726ce19101145d33fce030326bf930e8c0dd484c0f6ac94ac1dd011ddb0a5
backend/src/services/student-custody-verification.service.ts ebeb97b284107252dfdf90bdffdd8418b5a4b0b85f48d0770cd61ad61a782fb7
backend/tests/custody-safety-notification.security.test.ts aeed10452feb0284d69bc2404ad7b35a183b0ffc4c6680cf8acc95bfd92a9dd0
backend/tests/collector-verification-record.security.test.ts 1323b33b427466e3e82c9b8891372f9ebc53dccdec6a26df474560a29505f783
src/navigation/ParentNavigator.tsx e0e98dd55c77f5a839d4919c0e2ee4b4c9852482031560501bfad1aee111fb5f
src/navigation/PrincipalNavigator.tsx 16cd0d2375924ad110999f3dacb427a43497867e355e77ecfa81bdde759b7868
src/screens/notifications/NotificationInboxScreen.tsx 16121839b3faa4f1313e12160480a74ae1f863f8c4c32a0027172284b054f5bd
src/screens/parent/ParentCollectorRecordsScreen.tsx f136a9828cde0af9c17ec23fed38d956de73a12a230b40a40eda8f1c6cffc06b
src/screens/parent/ParentCustodyRecordsScreen.tsx 1c94fa3ac5ce1c9317436f755ccc3da72be4914c74a07c0b7f8ceb5a6f235814
src/screens/principal/PrincipalCustodyRecordsScreen.tsx fca04f9ea2ce1cd8813cd83b54faf8d3ae0568ab2bf0ace9707cbc06788f1537
src/screens/principal/PrincipalSafetyDetailScreen.tsx 9f5aa02c9f0a574687debfe008db1d6836c676dcabdc5d7ef786e213a87fa110
src/screens/principal/PrincipalWorkspaceScreen.tsx 10d89640ed425ad1cce91d32da252ebe0a26dd08c87c6790801c84fae5f1a33a
src/services/notifications/inboxService.ts c493a4dd59c2dfc27aa2a1da0d6004838288b6d477b868e32548d05634a8fc71
src/services/principal/principalService.ts c86cf17bd16913d790df9c6261c63536e9f487c4e955c90a5a0734987a7ce348
```

## Git status

- Branch: `feature/g4e-custody-safety-notifications`
- HEAD: `33dc6a408ad2e04aabd219830e038a8a3d17bdc6`
- Index: empty.
- Changes: 25 implementation/test paths plus this report; all unstaged.
- No commit, push, merge, branch switch, database mutation, or stash operation was performed.
