# G4e-2B2-6A — Full-Stack Automated Acceptance

## Result

The B2-5B Parent and Principal custody/collector service adapters were exercised through the shared mobile API client, real HTTP requests, the actual Express application, persisted JWT/session and domain authorization, a MongoDB replica-set transaction, and an isolated test-only evidence runtime. No production backend runtime, domain authorization or operational state was mocked.

The test composes an isolated `protectedEvidenceRuntime` from the actual evidence service with private temporary storage and a synthetic scanner. The other substituted boundaries are the mobile build-time API origin (pointed at the ephemeral local Express listener) and the React Native BlobUtil file bridge (host shim reading a synthetic staged file and forwarding its bytes through real `fetch`). The API client, Parent/Principal trusted authorization and domain services remain real. The picker/native URI behavior is not established by that host shim.

## Baseline and scope

- Feature branch: `feature/g4e-2b2-6a-full-stack-e2e`
- Base HEAD: `bc2bb47c28346ebad5b03c485b46f516c1bbfa2e` (verified synchronized `origin/integration/team-merge`; contains the integrated B2-5A ancestry and B2-5B commit `ccfc7623`).
- The branch was created from that clean integration baseline. No implementation, configuration or dependency manifest changes were required.
- Changed paths: the existing backend HTTP integration test, one Principal navigation inventory expectation, three safe synthetic evidence files, and this report.
- No staged changes, commit, push, merge, or switch away from this feature branch.

## Reused integration and authority

- Reused the existing Parent verified-child API (`parentService.children`) and existing Parent pickup proposal service to obtain the collector proposal scope. The test creates and submits that pickup proposal using the canonical mobile API before creating a collector record.
- Reused `custodyRecordService`, `pickupAuthorizationService`, `parentService`, `apiClient`, and actual role-specific API routes. No parallel mobile client or test-only authorization shortcut was introduced.
- The Express app listens on an ephemeral loopback HTTP port. A one-node MongoDB replica set is used so actual transaction behavior is exercised. JWTs, persisted active users/sessions, Branch, StudentEnrollment, verified ParentStudentLink, pickup identity/proposal, typed reviewer category grants, service authorization and current record revisions are persisted and checked.
- Installed native packages are `@react-native-documents/picker@12.1.0` and `react-native-blob-util@1.2.0` (`npm ls ... --depth=0`, exit 0). The lockfiles were unchanged. Android Gradle autolinking/codegen tasks resolved and built both modules; that does not prove native picker behavior on a device.
- The test-only protected-evidence runtime uses private temporary storage and a synthetic scanner. Production `protectedEvidenceRuntime` remains unavailable (`null`); no scanner or production storage was added.
- Temporary database and storage files are removed by test teardown. Evidence contains synthetic text only.

## End-to-end coverage

The new Parent custody test exercises verified-child/enrollment discovery, draft create, same-operation/same-payload replay, conflicting replay rejection, scoped list/detail, edit, raw native-file bridge upload, evidence digest verification, separate evidence association, submit, Principal authorization concealment, current grant enablement, request changes, Parent correction/resubmission, and Principal administrative review completion. It checks persisted scope, revision, event, evidence and receipt state. It also verifies real HTTP 401/403/404/409/503 handling and confirms failed/stale operations do not change persisted state.

The new collector test creates and submits a pickup proposal through the existing Parent pickup mobile service, reads it back through the actual proposal list, then exercises collector draft/edit/upload/association/submit, Principal scoped list/detail/request-changes, Parent correction/resubmission and Principal review completion. It verifies persisted Branch, Student, enrollment, proposal, collector identity and cycle bindings, plus events, evidence and operation receipts.

Both flows assert that administrative review does not create `StudentCustodyState`; collector review leaves the pickup proposal operational status `inactive` and `PickupPerson.verificationState` `proposed`. No approval, custody verification, Gate, checkout, QR/OTP, attendance, transport or physical-release authority is enabled.

The Principal navigation regression inventory was updated to include the already-registered `CustodyRecords` route. No navigation implementation changed.

## Synthetic device handoff files

Use only these synthetic files for a future authorized device smoke test; they contain no student or personal data:

- `test-fixtures/g4e-2b2-6a/synthetic-evidence.pdf`
- `test-fixtures/g4e-2b2-6a/synthetic-evidence.png`
- `test-fixtures/g4e-2b2-6a/synthetic-evidence.jpg`

Suggested device sequence, using an isolated test Branch and test accounts provisioned with the required Parent and Principal authorities:

1. Sign in as the test Parent, select the linked synthetic child, open the custody records screen, create a draft, select each fixture through the native picker, and confirm file name/type/size feedback. Try picker cancellation and confirm no draft evidence association is created.
2. With the isolated test evidence runtime available, upload, associate, submit, and confirm the displayed administrative status. If using the integrated production runtime, expect the supported 503 unavailable state; do not treat it as upload success or bypass it.
3. Sign in as the configured test Principal, open the matching scoped custody or collector record, request changes, then complete an administrative review after the Parent correction/resubmission. Confirm labels do not imply legal custody or release approval.
4. Switch child/account or log out and confirm prior protected data is cleared. Verify pickup remains inactive and no Gate/attendance/transport action appears.

The Android device step is not yet runnable here: `adb devices -l` exits with an ADB error, `Cannot mkdir '\.android': Permission denied`. No OS security setting was changed. The report does not claim an emulator or physical device run. iOS native build and device validation are not run on this Windows host.

## Validation evidence

| Check | Command | Result |
|---|---|---|
| Full-stack replica-set HTTP suite | From `backend`: `cmd.exe /d /c "node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\custody-record-http.integration.test.ts"` | Exit 0; 6 tests passed, 0 failed/skipped. Includes the two mobile-adapter workflows and four existing real HTTP security cases. |
| Full mobile regression | From repo root: `$env:SCHOOL_APP_DEV_API_ORIGIN = 'http://127.0.0.1:4100'; npm test -- --runInBand; exit $LASTEXITCODE` | Exit 0; 95 suites, 1,380 tests passed, 0 failed. |
| Principal navigation regression | From repo root: `$env:SCHOOL_APP_DEV_API_ORIGIN = 'http://127.0.0.1:4100'; npm test -- --runInBand __tests__/principal-approval-context.test.tsx; exit $LASTEXITCODE` | Exit 0; 1 suite, 9 tests passed. |
| Backend TypeScript | From `backend`: `npx tsc --noEmit -p tsconfig.json` | Exit 0. |
| Changed mobile test TypeScript | `npx tsc --noEmit --jsx react-jsx --target ES2022 --module ESNext --moduleResolution bundler --types jest --strict --skipLibCheck --esModuleInterop --allowSyntheticDefaultImports --allowJs --checkJs false __tests__/principal-approval-context.test.tsx` | Exit 0. |
| Focused ESLint | `npx eslint backend/tests/custody-record-http.integration.test.ts __tests__/principal-approval-context.test.tsx --max-warnings 0` | Exit 0; no warnings. |
| Whitespace | `git diff --check` plus explicit scan of changed text paths | Exit 0; no trailing whitespace. |
| Android debug build | From `android`: `$env:GRADLE_USER_HOME = Join-Path $env:USERPROFILE '.gradle'; .\gradlew.bat --offline :app:assembleDebug` | Exit 0; `BUILD SUCCESSFUL`, 222 actionable tasks (22 executed, 200 up-to-date). Debug APK produced at `android/app/build/outputs/apk/debug/app-debug.apk`. This is compilation, not device execution. |
| Backend emitted build attempt | From `backend`: `npm run build` | Exit 1 from `TS5033 Access is denied` attempting to write existing `backend/dist` outputs. NoEmit TypeScript validation below passes; no production source compile error was reported by the noEmit check. |
| Android device enumeration | `D:\AndroidSdk\platform-tools\adb.exe devices -l` | Exit `-1073740791`; ADB reported `Cannot mkdir '\.android': Permission denied`. Device enumeration did not complete. |
| iOS | No Xcode/`xcodebuild` on this Windows host | Not run. |

The repository-wide `npx tsc --noEmit --pretty false` exited 2 with 102 diagnostic lines. There were zero diagnostics in either changed test file; all 102 lines are inherited diagnostics, and this milestone changed no runtime application source. The focused backend-test TypeScript invocation exited 1 with two transitive existing timer/AbortSignal typing conflicts in `protected-evidence-storage.ts` and `zego-room-control.ts`; the changed test file itself has no reported diagnostic. Backend source TypeScript and changed mobile test TypeScript checks pass.

## Production and later acceptance gates

- This acceptance verifies code integration only. Physical Android picker/provider-URI behavior, Android emulator/device execution, iOS native build/simulator/device testing and release-package acceptance remain pending.
- Production private evidence storage, malware scanning and approved retention are not configured; production evidence remains unavailable and must fail closed with HTTP 503.
- The authenticated API has no evidence-byte retrieval contract; the mobile app does not expose an evidence download/view path.
- School policy and domain grants remain server-authoritative. No positive custody/collector verification or operational release behavior is included.
- Existing B2-1 history integrity and approved domain lifecycle gates remain prerequisites before future lifecycle writers or operational verification.

## Final Git state

The feature branch remains at base HEAD `bc2bb47c28346ebad5b03c485b46f516c1bbfa2e`; the index is empty. Six paths are changed: two test files, three synthetic fixtures and this completion report. No runtime application implementation, configuration or dependency files changed. The report itself is excluded from the fingerprint table below.

| Changed non-report path | SHA-256 |
|---|---|
| `backend/tests/custody-record-http.integration.test.ts` | `A1CBA30AFAFA67779AD8C729C3EE1F37FCB54674622FEFEFF163D7C0EA2A7138` |
| `__tests__/principal-approval-context.test.tsx` | `C479F96D0C79AF3BF47147D158003A94DFFFD9DA181EEF4B79B2E9A606851776` |
| `test-fixtures/g4e-2b2-6a/synthetic-evidence.pdf` | `4A925E36A9D99CBDF23EA1D08A3ECD8FD04AF04B4B08CE6CA9EBBFFC3C63EB14` |
| `test-fixtures/g4e-2b2-6a/synthetic-evidence.png` | `D014EDC031656DD8A5CB7740ED900D658BA3108FF6FCB977FC3FF4F758C10F0B` |
| `test-fixtures/g4e-2b2-6a/synthetic-evidence.jpg` | `30C8E34F5BD68C86CBE0ED6302091D0DF163ED4E3723371AB9BB570D695767F5` |

No commit, push, merge or branch switch away from the feature branch was performed.

**PASS — B2-6A AUTOMATED FULL-STACK ACCEPTANCE COMPLETE; READY FOR ANDROID DEVICE TESTING**

Android/iOS device acceptance and production deployment remain pending.
