# Phase G — Authenticated reviewer evidence access

## Baseline and scope

- Branch: `feature/g4e-protected-evidence-access`; parent and current HEAD: `71deb9d6b6e341e96a24e34d6afe9fd27a717f8b`.
- `integration/team-merge` and `origin/integration/team-merge` pointed to that same commit after fetch. It includes verifier grant administration PR #15 (`cef00304`).
- The deferred B2-6B stash `b4a9849fe7f547c9a1531a6bcb4c3ea90b6cb1ae` was left untouched. No configured development database was changed.
- This checkpoint adds administrative document inspection only. Student custody verification, collector verification, Pickup/Early Exit approval, Gate checkout, QR/OTP and physical release remain disabled.

## Authority and API contract

- `GET /api/principal/custody-records/:recordId/evidence/:evidenceId` and `GET /api/principal/collector-verification-records/:recordId/evidence/:evidenceId` are authenticated, record-scoped routes (`backend/src/routes/custody-record.routes.ts:119`, `:282`, `:299`). They retain the existing Principal role, session and detail-read permission checks.
- Document inspection has a separate, explicit `CUSTODY_EVIDENCE_INSPECTION_AUTHORITY_JSON` configuration. Each strictly parsed row binds one current Principal user and Branch, with independent `studentCustody` and `collectorVerification` booleans (`backend/src/services/custody-evidence-inspection.service.ts:18`). Missing, malformed, duplicate or ungranted configuration denies inspection. Ordinary Principal role, administrative review grants and verifier grants do not imply document inspection permission. Provisioning this configuration is a separate trusted deployment action.
- The service reuses the current typed record read for actor/session, Branch, Student enrollment, Parent relationship and collector proposal/identity/submission-cycle checks. It requires exact persisted evidence association, `custody`/`verification` domain and purpose, Student owner, matching Branch and record, and a current inspection grant. The protected-evidence service performs a bounded private read, scan/digest/content-type check and authorization revalidation; the inspection service checks current metadata, association, configured retention and authority again before returning bytes (`backend/src/services/custody-evidence-inspection.service.ts:60-98`). No generic evidence-by-ID endpoint exists.
- Retention access requires both `CUSTODY_EVIDENCE_RETENTION_POLICY_REF` matching the evidence metadata and a positive `CUSTODY_EVIDENCE_RETENTION_DAYS`. Missing or invalid values fail closed. Audit event TTL requires a separately configured positive `CUSTODY_EVIDENCE_ACCESS_AUDIT_RETENTION_DAYS`. These are deployment inputs, not a claim that a school retention period is approved.
- Responses use only PDF, PNG or JPEG types, a fixed safe filename, `private, no-store` cache controls, and no storage key, filesystem path, token URL or Student personal data. Denied or unavailable responses are sanitized. The endpoint clears its in-memory byte buffer after response finish or close. Authorization is rechecked before response initiation; a revocation after bytes have begun leaving the server cannot retract bytes already delivered.

## Access auditing

- `CustodyEvidenceAccessAudit` stores actor, Branch, domain record, evidence ID, request ID, time and outcome; it stores no file content, token, path or storage key (`backend/src/models/custodyEvidenceAccessAudit.ts:3-31`). The required indexes are initialized before server listen (`backend/src/server.ts:87`). The application model rejects its supported update, delete, bulk and insert-many mutation paths; this is not database-level immutability or cryptographic tamper evidence.
- The `authorized_attempt` event is durably written before bytes are handed to the response (`backend/src/services/custody-evidence-inspection.service.ts:95`). `response_finished` and `connection_closed` are best-effort asynchronous events. A finished HTTP response is not proof of human inspection. Denial/unavailability audit writes are also best effort; unauthorized requests without a validated actor/record are not attributed to a person. Deployment must configure audit retention and monitor audit write failures.

## Android client

- The existing authenticated API client downloads to a dedicated app-private cache directory with bearer header, redirect rejection, progress/cancellation, a 10 MB final size check, MIME check and scoped cleanup (`src/services/api/apiClient.ts:29-40`, `:125-151`). The canonical server read is bounded at 10 MB. Native progress cancels an over-limit transfer; a compromised server may still transmit some extra bytes before native cancellation, so the final file is rejected and removed. No permanent copy, public Downloads location, token-bearing URL or AsyncStorage copy is used.
- The Principal record screen adds Supporting Documents to existing typed review detail, retaining its role and record scope (`src/screens/principal/PrincipalCustodyRecordsScreen.tsx:9-29`). Its modal shows PNG/JPEG in-app and PDF pages through Android `PdfRenderer` (`android/app/src/main/java/com/schoolmanagementsystem/ProtectedDocumentRendererModule.kt:19`). The native renderer accepts only bounded files in the dedicated canonical app-private directory and does not grant a URI to another application. It returns a bounded bitmap page as base64; a rendered page remains in transient React Native memory until the viewer closes or scope changes.
- Blur, unmount, record switch, session/actor/Branch key change, viewer close, cancellation and 401/403/404 concealment abort or invalidate work, clear the visible page and remove the temporary file. A late response is discarded and disposed. Startup cleanup removes only files matching this feature's dedicated filename pattern (`App.tsx:6`). The Android-only guard prevents this feature from presenting a working viewer on other platforms (`src/services/custody/reviewerDocumentService.ts:10-20`). This milestone does not implement iOS viewing.
- A successful administrative review or document display never changes custody or collector status and never creates operational release authority. Production evidence runtime is still `null` (`backend/src/services/protected-evidence-runtime.ts:9`); deployed retrieval correctly remains unavailable until a private provider, real malware scanner and approved retention are supplied.

## Exact changed-file inventory

| Area | Paths |
| --- | --- |
| Backend implementation (4) | `backend/src/models/custodyEvidenceAccessAudit.ts`; `backend/src/services/custody-evidence-inspection.service.ts`; `backend/src/routes/custody-record.routes.ts`; `backend/src/server.ts` |
| Backend test (1) | `backend/tests/custody-record-http.integration.test.ts` |
| Mobile implementation (5) | `App.tsx`; `src/services/api/apiClient.ts`; `src/services/custody/reviewerDocumentService.ts`; `src/screens/principal/PrincipalCustodyRecordsScreen.tsx`; `android/app/src/main/java/com/schoolmanagementsystem/MainApplication.kt` |
| Native implementation (1) | `android/app/src/main/java/com/schoolmanagementsystem/ProtectedDocumentRendererModule.kt` |
| Mobile tests (2) | `__tests__/reviewer-document-service.test.ts`; `__tests__/custody-record-screens.test.tsx` |
| Completion report (1) | `docs/integration/pr-g4e-protected-evidence-access.md` |

Total: 14 paths, including this report. No dependency, permission, unrelated role or configured database changes.

## Validation evidence

| Check | Result |
| --- | --- |
| Isolated backend HTTP and protected evidence/custody/collector affected suites, Windows Node test runner, four test files | Exit 0; 97 total, 96 passed, 0 failed, 1 skipped. The skip is the inherited Windows EPERM symbolic-link test. |
| Focused backend HTTP suite after the last audit-model guard and test coverage changes | The sandbox Node runner first failed before test discovery with `uv_os_get_passwd returned ENOMEM` (exit 1). The identical command with supported execution permission then exited 0: 12/12 passed, 0 failed/skipped. The other production services tested by the earlier 97-case run were unchanged by the audit-model guard and test additions. |
| Affected mobile Jest suites: reviewer document service, custody screens/service, API client | Exit 0; 4 suites, 48/48 tests passed after the final Android-only guard and screen tests. JavaScript mocks do not establish native device behavior. |
| Backend project TypeScript: `backend/node_modules/.bin/tsc.cmd --noEmit -p tsconfig.json` | Exit 0. |
| Focused mobile and test-source TypeScript: root `tsc.cmd --noEmit --allowJs --target ES2022 --module ESNext --moduleResolution Bundler --jsx react-native --strict --esModuleInterop --skipLibCheck --types jest,react-native` with the six changed mobile and test files | Exit 0 after the final Android-only guard. |
| Strict scoped ESLint on changed TS/TSX/backend test files | Exit 0, zero warnings. |
| Android native `android/gradlew.bat :app:compileDebugKotlin --no-daemon` | Exit 0; BUILD SUCCESSFUL, 136 tasks, one executed. No device run. |
| Android development JavaScript bundle with synthetic `SCHOOL_APP_DEV_API_ORIGIN=http://127.0.0.1:3000` | Exit 0 after final mobile change. Synthetic origin was used only for build validation. |
| Root TypeScript baseline | Exit 2; 96 inherited diagnostic lines, none referencing changed paths. The root project is not TypeScript clean. |
| Git whitespace | `git diff --check` and `git diff --cached --check` exit 0; the untracked paths are checked separately at closure. |

The successful retrieval tests use isolated replica-set persistence and synthetic private storage/scanner composition. They verify original bytes, record binding, separate inspection authority, session/Branch/enrollment/collector fences, retention/digest denial, authority revocation and evidence deletion during a blocked storage read. They do not prove a production scanner or storage deployment. The focused backend command, also usable from normal Windows CMD when the sandbox Node startup fails, is `cd /d D:\SchoolManagementSystem\backend && node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\custody-record-http.integration.test.ts`.

## Source SHA-256 fingerprints

These hashes cover the final implementation/test/native files, excluding this report:

```text
App.tsx c026fe7d6e61cd0de520728757191c6acef4c074356bfcc97deb700304857dd7
__tests__/custody-record-screens.test.tsx 53453234e4b16712cfeb075d06e6e11b5ab867da632cb56d54c8d94bc94d62a8
__tests__/reviewer-document-service.test.ts 7386f776db19e8361c7587f16834008782c599e26b7d15ed84249216fca792e9
android/app/src/main/java/com/schoolmanagementsystem/MainApplication.kt 2e1c9f424bd4a0892ac1c511488280da55bbc0b7f556dc496b28307ec197f5df
android/app/src/main/java/com/schoolmanagementsystem/ProtectedDocumentRendererModule.kt ee889e6f106309c7d79f5bb81b164ab4be28ff94cab2e280aeafa4b0f9ae567a
backend/src/models/custodyEvidenceAccessAudit.ts 6dd6a926be6cd70b41a956259c2ec6ed9eab4b0d0e5aad65cbfc2ed8143def12
backend/src/routes/custody-record.routes.ts d4961726e02fddac945a7c329037256c6b1366e0013baeb27785e538fcd65b1f
backend/src/server.ts 19df2f914bf444ca667e978cb2140cb1e4ed7b0c2c940295b85d35c545c97dfe
backend/src/services/custody-evidence-inspection.service.ts ff053e17af35dae6fd4ec314375f5f191905688e257f913acfe49d49b330418e
backend/tests/custody-record-http.integration.test.ts d74ec5ecf3fe8e00bf2c5d0f5f841692a45437dc0a6142e6de0500676ea09731
src/screens/principal/PrincipalCustodyRecordsScreen.tsx 58f5908cbe2e29621f644f3cd965c401c6afe90310cb276f7a766ea2c479bf9e
src/services/api/apiClient.ts b5ce07ff6c82519356f741d1f51457291f195c1059c3d297ca3b5451fdd50259
src/services/custody/reviewerDocumentService.ts ee832ecd9fa31c16dfd4f8a6b4925aeb4759b2679773263354fee31dae1a012a
```

## Remaining acceptance and deployment work

- Configure an approved private production storage provider, real malware scanner, retention policy reference/duration, audit retention, and the specific Principal document-inspection grants. The current production runtime is intentionally unavailable; no development filesystem fallback was added.
- Verify Android PDF and image rendering, lifecycle cleanup and accessibility on a real device in consolidated Android acceptance. Android Kotlin compilation and mocked Jest tests do not prove device behavior. No physical-device viewer test was performed here.
- iOS implementation/build/device validation was not performed and is outside this Android milestone.
- Execute the inherited symbolic-link security test in a supported OS environment; the Windows EPERM skip is not a pass.
- Monitor best-effort transfer-outcome audit failures and define operational review of the durable authorized-attempt events. No claim of human inspection or tamper-evident audit history is made.

## Git state at report creation

The feature branch remained at its integration parent; 13 implementation/test/native paths and this report were unstaged. The index was empty. No commit, push or merge was performed.
