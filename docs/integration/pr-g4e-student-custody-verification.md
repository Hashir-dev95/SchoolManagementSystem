# Student Custody Verification — Implementation Report

## Baseline and scope

- Repository: `Hashir-dev95/SchoolManagementSystem`
- Feature branch: `feature/g4e-student-custody-verification`
- Integration baseline / feature HEAD before implementation: `f0ac6183d6fec43243171c2ec68ff22124ff78c0`
- `origin/integration/team-merge` matched that HEAD and was an ancestor of the feature branch at verification time.
- The deferred B2-6B stash `b4a9849fe7f547c9a1531a6bcb4c3ea90b6cb1ae` remains present and unapplied.
- No configured development database was used or modified. Tests use isolated synthetic MongoDB databases.

This feature adds formal human Student custody verification to the canonical Student custody record workflow. It reuses the integrated policy lifecycle, verifier grants, protected evidence inspection, Student custody records, current Principal reviewer authorization, and the existing Principal record detail screen.

## Decision and authority contract

`StudentCustodyVerification` is a separate append-only decision history; administrative review events are not rewritten or treated as verification. A formal `verified` or `not_verified` decision requires all of the following to be current inside a transaction:

- Active persisted Principal user, matching registered session, active Branch, current Student enrollment, and existing Branch/Student record authorization.
- Explicit configured Principal action authority for the requested action.
- An active Branch policy with a genuine approval reference, attributed approval and separate activation, valid policy configuration, and immutable lifecycle history.
- An active, in-window `student_custody` verifier grant for this Principal. The verifier must be distinct from the Student-record requester, administrative reviewer, policy preparer/approver/activator, and every actor recorded in policy and grant histories.
- A `review_completed` canonical record at the caller's expected revision, with current, available, clean, digest-matching evidence associated with that exact Student, enrollment, Branch and record.

The policy and grant history fields are explicitly selected from their protected models and included in the separation-of-duties check. The request is revalidated after evidence inspection and before transaction completion. Duplicate same-payload operation IDs replay the original decision; conflicting operations, stale revisions and concurrent transitions fail closed. Decision records snapshot record revision, policy/grant revisions, evidence identity/revision/digest, reviewer, reason and server time. Their model and collection write paths require a transaction-bound service permit. Indexes are initialized before server listen.

Formal verification records a human decision about a submitted custody claim. It does not independently establish legal custody, document authenticity, or a person's legal rights.

## HTTP contract

- `GET /api/principal/custody-records/:recordId/verification` returns the authorized current status, permitted action names, and sanitized decision history. It never returns evidence bytes or storage internals.
- `POST /api/principal/custody-records/:recordId/verification` accepts only `expectedRecordRevision`, `operationId`, `action`, optional `outcome`, and `reason`. Actions are `decision`, `revoked`, or `invalidated`; decision outcomes are `verified` or `not_verified`. Actor, role, session, Branch and timestamps come from trusted server context.
- Existing sanitized HTTP behavior is retained: malformed requests are 400, invalid sessions 401, unauthorized or concealed records 403/404 per existing route contract, revision conflicts 409, and unavailable required evidence/policy/grant dependencies fail closed.
- These are typed verification routes, separate from generic custody administrative mutation routes.

## Principal mobile integration

The existing Principal custody detail screen now has a distinct formal verification section. It loads the server's current status/history and exposes only server-returned actions. A Principal selects an outcome, enters a justification, and confirms the action. Success refreshes the authoritative record and verification state. Conflicts trigger refresh; denied/concealed responses clear private scoped data. Operation IDs are stable for retry of the same action and duplicate taps are guarded. Account, role, Branch, record and focus changes fence stale requests; protected document cleanup remains in place.

The UI labels verification as a human administrative decision and explicitly says it does not authorize Student release, pickup or Gate checkout. No parallel dashboard or authentication context was added.

## Security boundary and limitations

- `StudentCustodyState` is not mutated by verification. The operational verifier evaluator remains deny-only, including after a formal `verified` decision.
- No Early Exit approval, PickupPerson activation, QR/OTP, Gate checkout, attendance effect, or physical release authority is added.
- Super Admin/Principal role names alone grant no verifier authority; explicit configured action authority, active grant, policy and current domain scope are all required.
- Synthetic approval references and records exist only in isolated tests; no real school policy or approval evidence was created.
- Production private evidence storage, a real malware scanner, approved retention configuration, and trusted authority provisioning remain deployment prerequisites. Android device acceptance was not repeated; no iOS build or device test was performed. No production readiness claim is made.
- Root mobile TypeScript still reports inherited repository diagnostics; the checked changed mobile paths had no diagnostics. The backend project TypeScript check passes.

## Validation evidence

All runtime cases use isolated test persistence. The focused backend command is the selected custody, policy, verifier-grant, protected-evidence and Gate regression set. The protected-evidence symlink test remains skipped on Windows because the environment reports `EPERM`; it is not counted as passed.

Final validation on the current source:

| Check | Command / scope | Result |
|---|---|---|
| Broader focused backend regressions | From `backend`: `node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests/custody-record-http.integration.test.ts tests/student-custody-record.security.test.ts tests/custody-policy-foundation.test.ts tests/custody-policy-management.security.test.ts tests/custody-policy-http.security.test.ts tests/custody-verifier-grant-management.security.test.ts tests/verifier-grant-http.security.test.ts tests/protected-evidence.security.test.ts tests/gate-foundation.security.test.ts` | Exit 0; 146 total, 145 passed, 0 failed, 1 skipped. Duration 88,560.2567 ms. This run followed the policy/grant history separation correction and preceded only the final evidence-status DTO typing/assertion change; see the fresh final HTTP run below. The skip is the Windows EPERM symbolic-link test. |
| Final custody HTTP integration | From `backend`: `node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests/custody-record-http.integration.test.ts` | Exit 0; 13 passed, 0 failed, 0 skipped. Duration 25,809.8718 ms. Includes the final `evidence_unavailable` status assertion and policy/grant history separation checks. |
| Formal verification HTTP test | From `backend`: same Node command with `--test-name-pattern="formal Student custody verification"` and only `tests/custody-record-http.integration.test.ts` | Exit 0; 1 passed, 0 failed, 0 skipped. |
| Mobile tests | From repository root: `yarn.cmd test --runInBand __tests__/custody-record-screens.test.tsx __tests__/custody-record-service.test.ts` | Exit 0; 2 suites and 29 tests passed. |
| Android JS release bundle | From repository root: `node_modules\\.bin\\react-native.cmd bundle --platform android --dev false --entry-file index.js --bundle-output %TEMP%\\school-app-custody-verification.android.bundle --assets-dest %TEMP%\\school-app-custody-verification-assets`, with process-only `SCHOOL_APP_RELEASE_API_ORIGIN=https://school-app.synthetic.example.com` | Exit 0; bundle and 19 assets written under `%TEMP%`. The first attempt without the required release origin failed closed as configured. The `.example.com` origin is synthetic and was not saved in project configuration or used for connectivity. No Android install, emulator, or physical-device test was run. |
| Backend TypeScript | From `backend`: `node_modules\\.bin\\tsc.cmd --noEmit --pretty false -p tsconfig.json` | Exit 0. |
| Backend test-source TypeScript probe | From `backend`: `node_modules\\.bin\\tsc.cmd --ignoreConfig --noEmit --strict --skipLibCheck --target ES2022 --module ESNext --moduleResolution bundler --esModuleInterop --types node,jest tests/custody-record-http.integration.test.ts` | Exit 1 due to two imported repository diagnostics in `src/services/protected-evidence-storage.ts:175` (`unref` type) and root `src/services/api/apiConfig.ts:1` (JS declaration). Zero diagnostics were reported in the changed integration test or new verification service/model. |
| Root TypeScript | From root: `node_modules\\.bin\\tsc.cmd --noEmit --pretty false` | Exit 2; 96 repository diagnostics, zero in the changed mobile/test/backend verification paths. This is not a whole-project TypeScript pass. |
| Strict scoped ESLint | Root `node_modules\\.bin\\eslint.cmd --max-warnings 0` on all 13 implementation/test paths listed below | Exit 0; no warnings or errors. |
| Whitespace | `git diff --check`, `git diff --cached --check`, plus explicit trailing-whitespace scan of all 14 changed paths | Exit 0. Git printed only its LF-to-CRLF working-copy advisory for the Principal screen. |

The first sandboxed Node attempt failed before loading tests with Windows `uv_os_get_passwd returned ENOMEM`; the final runtime run completed through the supported execution context. The test expectation for denied verifier/history overlap was aligned to the existing concealed-resource 404 behavior and then verified in both focused and full selected runs.

## Changed files

Fourteen paths are changed, all unstaged and uncommitted:

1. `backend/src/models/studentCustodyRecord.ts`
2. `backend/src/routes/custody-record.routes.ts`
3. `backend/src/server.ts`
4. `backend/src/services/custody-record-api.contract.ts`
5. `backend/src/services/custody-record-trusted-authorization.ts`
6. `backend/src/services/student-custody-record.service.ts`
7. `backend/src/models/studentCustodyVerification.ts` (new)
8. `backend/src/services/student-custody-verification.service.ts` (new)
9. `backend/tests/custody-record-http.integration.test.ts`
10. `src/screens/principal/PrincipalCustodyRecordsScreen.tsx`
11. `src/services/custody/custodyRecordService.ts`
12. `__tests__/custody-record-screens.test.tsx`
13. `__tests__/custody-record-service.test.ts`
14. `docs/integration/pr-g4e-student-custody-verification.md` (new)

SHA-256 fingerprints for the 13 implementation/test files (the report is excluded):

| File | SHA-256 |
|---|---|
| `backend/src/models/studentCustodyRecord.ts` | `117123B3B3CE46922EE23A223C91DD5801A1344B24DF96F4CBE4BF397B056A82` |
| `backend/src/routes/custody-record.routes.ts` | `6EA05C4FF4A0DF3DF7467D9B5470BAF922C7A1604A418ABD0E91615F5F5E22EC` |
| `backend/src/server.ts` | `572B0D8CC2F61D085FDF60C438AA5A0EC2228346AEDDC70A5804F4D4A1A69366` |
| `backend/src/services/custody-record-api.contract.ts` | `F33883D69B1BB4C7B194D728A071B133D9007C072729FCD54F47E831C9EB241F` |
| `backend/src/services/custody-record-trusted-authorization.ts` | `37467FD2F817DB8B34EB6C053CF7F98D25BA99AFD69D2964D07ECEE870B43894` |
| `backend/src/services/student-custody-record.service.ts` | `DCFDDA205E1247AB064EF0CA54EB3EBF6FA5D1E312B85BC769158A0D2FA14E46` |
| `backend/src/models/studentCustodyVerification.ts` | `7BC41BC2CC95A7D3A76DD0959F6ADAF895E9ADFD1E9318BA10EBED973436EBBD` |
| `backend/src/services/student-custody-verification.service.ts` | `7C809810002CEEBD23327E97CF9805DD94CAAD77AA1BA518AA3B5D47C69A22EA` |
| `backend/tests/custody-record-http.integration.test.ts` | `A462DD46F78BB8AD3C1F50645B65E730E12513085D79C4E7217069C4BD1ED8A6` |
| `src/screens/principal/PrincipalCustodyRecordsScreen.tsx` | `614D1C2AAB2471FD67CB88B3AD2AACD1D36AE2E4464CCC021790F2C26A3BF936` |
| `src/services/custody/custodyRecordService.ts` | `F57E78BD86D024494D6F3C24AD46DB24D4F605D324DF30F87058F6DAD4BF9931` |
| `__tests__/custody-record-screens.test.tsx` | `E81A3D365DB5CE8A23E8F7F56005AA4DB62E6989562A395E66CDE6B48FD66B58` |
| `__tests__/custody-record-service.test.ts` | `A1A26CE641B27B3C6D46DD7D53B2845E283CBBB093B2D5A2813DCAEB935A5210` |

Final Git verification: branch `feature/g4e-student-custody-verification`; HEAD remains `f0ac6183d6fec43243171c2ec68ff22124ff78c0`; it matches `origin/integration/team-merge` at the verified baseline; the index is empty. The worktree contains exactly the 14 paths above. The deferred B2-6B stash remains present and unapplied. No commit, push, merge or branch switch was performed.
