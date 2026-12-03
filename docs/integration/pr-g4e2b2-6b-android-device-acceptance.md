# G4e-2B2-6B — Android Physical-Device Acceptance

## Result

**PARTIAL — the Parent Student custody workflow reached administrative review completion, but the Collector Records path could not discover its existing proposal, and the full device harness did not complete.**

## Current checkpoint disposition

**DEFERRED — COMPREHENSIVE ANDROID ACCEPTANCE PENDING**

Per the Lead Engineer's revised strategy, comprehensive physical-device scenarios move to the consolidated final Android acceptance stage. The historical observations below remain evidence of what was actually seen; the interrupted harness, undiscovered Collector Records proposal, post-device JavaScript changes, and uninspected redesigned dashboard remain incomplete. No unfinished workflow is counted as passed. iOS development and testing are outside the current project scope.

The later permanent Android startup correction separates the normal debug package from the isolated acceptance package. Current startup commands and build variants are documented in [the startup-fix report](pr-android-development-startup.md); the device results below remain historical evidence from the earlier test build.

## Git baseline and scope

- Repository: `D:\SchoolManagementSystem`, remote `origin` points to `https://github.com/Hashir-dev95/SchoolManagementSystem.git`.
- Feature branch: `feature/g4e-2b2-6b-android-device-acceptance`.
- HEAD: `0a1bc575749f050616a27ba7c69d7bb2322d2d9f`, the verified `integration/team-merge` baseline.
- At the start of the physical-device session, the index was empty and no commit, push, merge or branch change had occurred.
- At that time, the worktree contained the B2-6B acceptance paths plus the Parent UI redesign implementation and tests listed in [the redesign report](pr-g4e2b2-6b-parent-ui-ux-redesign.md). Both reports were then untracked. This is historical scope information, not the post-checkpoint Git status.

## Isolated device and backend

- The authorized physical device was a Samsung SM-G715U/XCover Pro on Android 13. Its serial is intentionally omitted.
- The original `com.schoolmanagementsystem` package and its data were left untouched. Debug builds use `.g4e2b2_6b_test` to install as `com.schoolmanagementsystem.g4e2b2_6b_test`.
- Android debug build command, from `android`:

  ```powershell
  $env:GRADLE_USER_HOME = Join-Path $env:USERPROFILE '.gradle'
  $env:SCHOOL_APP_DEV_API_ORIGIN = 'http://127.0.0.1:4100'
  .\gradlew.bat --offline --no-daemon :app:assembleDebug
  ```

  Result: exit 0, `BUILD SUCCESSFUL`. The isolated APK was installed and launched. Native document picker and blob-util Gradle/autolinking tasks completed. This is not device acceptance of every native behavior.

- The test API bound only to loopback port 4100, using a per-test MongoDB replica set, private temporary evidence storage, synthetic records/accounts and a test-only scanner. ADB reverse was set for ports 4100 and 8081. The ordinary development database and production services were not used.
- API spot checks before UI work returned 401 for an unauthenticated request, two verified children for the synthetic Parent, zero children for an unrelated synthetic Parent, 200 for configured Principal scope, and 403 for an ungranted synthetic Principal.
- The manual backend test `B2-6B manual Android device acceptance harness` was left waiting for a completion marker. It was stopped before the marker was written; therefore its final database assertions have **no pass/fail result**. No 440-test historical B2-5A result is represented as a fresh B2-6B test.

## Physical workflows exercised

1. Signed into the isolated app as the synthetic Parent and opened the verified-child Student custody screen.
2. Created and edited a custody draft; used Android's system document picker to select the synthetic PDF. Upload and separate evidence association completed through the app. The associated PDF metadata showed 309 bytes.
3. Submitted the same record (revision 4). Signed in as the synthetic authorized Principal and used the typed `Request Changes` action (revision 5).
4. Returned to the Parent, corrected and saved the same record (revision 6), then resubmitted it (revision 7). The record history showed the earlier submission, request-changes, correction and resubmission.
5. Returned to the Principal review screen. The app displayed **Administrative review completed · revision 8** after the completion action. A transient “Try again” message also appeared. The final UI state showed completion, but the interrupted backend harness means this is recorded as observed UI evidence, not an independently completed persisted-state assertion.
6. No custody verification, collector verification, Pickup approval, Gate checkout, QR/OTP, attendance, transport or physical-release action was invoked.

### Principal action-state correction

The physical terminal detail still displayed review actions, and a repeated completion attempt produced a retry message. The backend transition contract makes terminal records non-transitionable. The Principal screen now renders review/revoke actions only for `submitted` records, `invalidate` only for `draft` or `changes_requested`, and no actions for terminal states. Focused tests verify submitted completion and terminal action removal. This JavaScript correction was made after the device session and has not been reloaded or verified on the phone.

## Collector Records blocker

From Parent `Pickup Persons`, opening `Collector verification records` displayed:

- “The record changed. Refresh it and review before trying again.”
- “Create a pickup proposal first in Pickup Persons.”

Tapping the retry control once did not reveal a proposal. The screen therefore provided no proposal to select, and no collector record was created, uploaded, submitted or reviewed on-device. The fixture seeds a canonical pending pickup authorization; the UI did not expose it during this session. This needs targeted diagnosis against `pickupAuthorizationService.list` and the fixture/API result before retrying. No second collector identity or pickup proposal was created.

## Privacy and safety observations

- The first system-picker view opened to Recent. While locating the picker roots control, unrelated file-name metadata was briefly visible; no unrelated file was selected, opened or read. The picker was then directed to the test-created Downloads folder.
- Synthetic PDF/PNG/JPEG fixtures remain in the test device's `Downloads/B2-6B-Test` folder. The original app package/data were not modified.
- Temporary local credential and evidence files created for the isolated backend run were removed after stopping the harness. No credential or device serial is included here.
- The completion screen stated that administrative record review does not establish legal custody, collector verification, pickup approval or physical release.

## Validation

| Check | Result |
|---|---|
| Offline Android debug build | PASS, exit 0; build preceded the final JS-only Principal action-state correction |
| `npm test -- --runInBand __tests__/custody-record-screens.test.tsx` | PASS, 18/18 |
| `eslint src/screens/principal/PrincipalCustodyRecordsScreen.tsx __tests__/custody-record-screens.test.tsx --max-warnings 0` | PASS, exit 0 |
| Backend `tsc --noEmit -p tsconfig.json` | PASS, exit 0 before the final mobile-only correction |
| Root `tsc --noEmit --pretty false` | Exit 2; 102 existing diagnostics, matching the previously verified root baseline count; no diagnostics in the two files changed for the action-state correction |
| Backend test-source TypeScript probe | Not clean: it reports existing transitive diagnostics in `backend/src/services/protected-evidence-storage.ts:175` (`unref` typed as number) and `src/services/api/apiConfig.ts:1` (missing declaration for `config/api-origin-policy.js`); none points to the updated HTTP integration test |
| `git diff --check` | PASS; Git printed only the existing LF-to-CRLF working-copy warning for `android/app/build.gradle` |
| Full 1,380-test mobile regression | NOT RUN; existing B2-6A evidence was not repeated |
| B2-6B manual backend/device harness | INCOMPLETE; stopped before completion marker and final assertions |

Android compilation and JavaScript tests do not establish device acceptance of the post-correction JS bundle. No iOS build or device validation was run.

## Fingerprints

SHA-256 values for changed implementation/test/configuration files:

| Path | SHA-256 |
|---|---|
| `android/app/build.gradle` | `7695DD6C36F66DFDB7F996023EF92FEFEF772EF66F041CD5E6F7386B0147B7E2` |
| `backend/tests/custody-record-http.integration.test.ts` | `C1A7D81EF9FBF46AFFE1E1EE6822012C4A349F67FCDF444CCD40E026968E72B5` |
| `src/screens/principal/PrincipalCustodyRecordsScreen.tsx` | `3ECC38ED78E3C1C6496839958D3C1D8FBFF96ACD0475C573B3D120151BB405FB` |
| `__tests__/custody-record-screens.test.tsx` | `F3850911825523D8BE7BBB18923BAFE3EB6B929B2C4BCE3B6C472C38FB9789B1` |

These hashes identify the changed implementation, test and configuration files as reviewed after the focused Jest and static checks. The completion report is excluded; refresh all hashes after any further edits.

## Resumed collector-list verification

- The initial Parent proposal-list 409 was reproduced by the isolated API regression. The synthetic `ApprovalRequest` is inserted directly through the MongoDB collection helper, bypassing Mongoose's normal version-key default; the canonical pickup graph reader requires a persisted safe integer `__v`. The fixture now explicitly seeds `__v: 0`. No production authorization or consistency check changed.
- Focused command, from `backend`: `cmd.exe /d /c 'node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 --test-name-pattern="authenticated Parent can list" tests\custody-record-http.integration.test.ts'` — PASS, 1/1, exit 0. It exercised the real Express API and MongoDB replica set and confirmed the Parent receives the exact pending proposal with `operationallyEligible: false`.
- Backend TypeScript: `npm exec -- tsc --noEmit -p tsconfig.json` — PASS, exit 0. Strict scoped ESLint: `npm exec -- eslint backend/tests/custody-record-http.integration.test.ts --max-warnings 0` — PASS, exit 0. `git diff --check` — PASS; only the existing `android/app/build.gradle` LF-to-CRLF warning was printed.
- A first sandboxed Node attempt failed before test discovery with `uv_os_get_passwd returned ENOMEM`; the same focused test was then run successfully in a normal Windows process context. The isolated manual device harness is active on loopback port 4100 and is waiting for the remaining physical scenarios and completion marker.
- Physical confirmation of the now-discoverable proposal and the collector lifecycle remains pending; no Collector Verification Record was created by the failed list attempt. This update does not treat API regression success as proof of the on-device workflow.

## Deferred final Android acceptance backlog

Complete these scenarios during consolidated final Android acceptance using only the isolated synthetic environment:

- Physically confirm the now-discoverable proposal with the synthetic Parent, then complete the proposal-scoped collector draft, protected evidence association, submission, request-changes/correction/resubmission and Principal administrative review.
- Rerun the isolated backend harness through its completion marker and verify one completed custody record and one completed collector record; assert no `StudentCustodyState`, inactive pickup authorization and `PickupPerson.verificationState === proposed`.
- Reload the final JS bundle on the device and verify terminal Principal actions are absent.
- Complete remaining on-device checks for account/child switching, denied scope, picker cancellation and invalid/oversized types, network failure, and the production evidence-unavailable 503 state where applicable.
- Production private storage, real malware scanning, retention configuration, authenticated reviewer evidence retrieval and approved operational verification remain separate gates. No operational verification or release authority is enabled by this milestone.

## Parent module redesign continuation

The Lead Engineer’s physical-device usability feedback identified unclear Parent dashboard hierarchy, navigation affordances and custody/pickup next steps. The dashboard and related Parent screens have now been redesigned for visual review. See [G4e-2B2-6B Parent UI/UX Redesign](pr-g4e2b2-6b-parent-ui-ux-redesign.md) for the exact implementation, 150-test result, scoped static checks and Android bundle evidence.

The redesign is ready for the Lead Engineer’s Android visual acceptance. It does not complete the interrupted full-stack B2-6B harness: the final database completion marker was not written, the Collector Records workflow has not been reverified on-device after the harness restart, and the redesigned dashboard has not been visually accepted on the phone. Existing operational denial and production-service restrictions remain in force.

## Git status at pre-integration review

- At this review snapshot, branch and HEAD were `feature/g4e-2b2-6b-android-device-acceptance` at `0a1bc575749f050616a27ba7c69d7bb2322d2d9f`.
- At that time, the combined worktree had 31 changed paths: 18 tracked modifications and 13 untracked files. They were unstaged, and the index was empty. This is historical pre-checkpoint status, not the status after the separately scoped integration commits. The complete pre-checkpoint inventory is summarized in the checkpoint handoff.
