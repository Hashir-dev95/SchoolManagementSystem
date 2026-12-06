# Phase G — Formal Collector Identity Verification

## Baseline and scope

- Repository: `Hashir-dev95/SchoolManagementSystem`
- Feature branch: `feature/g4e-collector-verification`
- Starting HEAD: `f18317786fe0fc997afdaebefc78c69509bb247e`
- Integration baseline was fetched and matched `origin/integration/team-merge` before branch creation.
- Deferred B2-6B stash remains present as `stash@{0}`; it was not applied or dropped.
- No configured development database was used or modified. Runtime tests use an isolated MongoDB memory replica set and synthetic identities/evidence.

## Implemented contract

Formal collector identity decisions are append-only records bound to the current `CollectorVerificationRecord` revision and identity snapshot: Branch, Student, enrollment, pickup person, proposal, submission, proposal cycle, person revision, identity fingerprint, requester, and verified Parent-child link. The existing collector service rechecks the current proposal and Parent/enrollment context for each operation.

Decision writes require a current authenticated active Principal session, the existing Principal custody-record permission, an explicit `collectorVerification` action in trusted reviewer configuration, an active Branch policy with a genuine approval reference and independent approval/activation attribution, an active non-expired `collector_identity` verifier grant, and separation from the requester, record creator, administrative reviewer, policy lifecycle actors, and grant lifecycle actors. Writes are transaction-scoped, Branch-serialized, revision-fenced, idempotent, and reauthorized after protected evidence inspection and before transaction completion.

Eligible associated evidence must remain available and clean, match the exact record/Student/Branch/uploader binding, and pass the existing protected evidence read and digest checks. The persisted decision records evidence ID, revision, and digest snapshots; public DTOs omit digests, storage paths, and internal evidence metadata. Revocation and invalidation append lifecycle entries; prior history is retained.

Authenticated Principal routes:

- `GET /api/principal/collector-verification-records/:recordId/verification` returns the authorized current status, identity revision, server-authorized actions, and decision history.
- `POST /api/principal/collector-verification-records/:recordId/verification` accepts only `expectedRecordRevision`, `operationId`, `action`, optional `outcome`, and `reason`. `action` is `decision`, `revoked`, or `invalidated`; decision outcomes are `verified` or `not_verified`.

Unauthenticated callers, wrong roles, invalid bodies, insufficient reviewer actions, stale revisions, conflicting operation replays, concealed Branch/record scopes, unavailable policy/grants, and unavailable evidence follow the existing sanitized HTTP conventions. Generic approval routes do not handle these decisions.

The existing Principal custody-record detail screen now loads collector verification state from the collector-specific route and presents the status, identity revision, justification, explicit confirmation, allowed actions, and history. Capabilities come from the server response. Account/scope/focus changes and current denial clear protected view state. Decision labels explicitly state that identity review does not authorize pickup, Gate checkout, or physical Student release.

`CollectorIdentityVerification` is append-only, has unique record-revision and reviewer-operation indexes, uses the existing private collector service writer permit, and its indexes are initialized before the server listens. The operational custody evaluator, `PickupPerson.verificationState`, `PickupAuthorization.operationalStatus`, `StudentCustodyState`, Gate, QR/OTP, attendance, transport, and Early Exit behavior are not changed.

## Validation evidence

Commands ran from the indicated directories; all runtime data was synthetic.

| Working directory | Command | Result |
| --- | --- | --- |
| `backend` | `cmd.exe /d /c "node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\custody-record-http.integration.test.ts"` | Exit 0; 14 passed, 0 failed, 0 skipped. Includes existing Student custody verification and the new collector lifecycle/HTTP integration test. |
| `backend` | `cmd.exe /d /c "node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\custody-policy-foundation.test.ts tests\custody-verifier-grant-management.security.test.ts"` | Exit 0; 40 passed, 0 failed, 0 skipped. |
| Repository root | `yarn test --runInBand __tests__/custody-record-service.test.ts __tests__/custody-record-screens.test.tsx` | Exit 0; 31 passed, 0 failed. |
| Repository root | `backend\node_modules\.bin\tsc.cmd --noEmit --pretty false -p backend\tsconfig.json` | Exit 0. Backend source and test TypeScript pass. |
| Repository root | `node_modules\.bin\eslint.cmd --max-warnings 0 backend\src\models\collectorIdentityVerification.ts backend\src\models\collectorVerificationRecord.ts backend\src\services\collector-verification-record.service.ts backend\src\services\custody-record-trusted-authorization.ts backend\src\services\custody-record-api.contract.ts backend\src\routes\custody-record.routes.ts backend\src\server.ts backend\tests\custody-record-http.integration.test.ts src\services\custody\custodyRecordService.ts src\screens\principal\PrincipalCustodyRecordsScreen.tsx __tests__\custody-record-service.test.ts __tests__\custody-record-screens.test.tsx` | Exit 0; zero warnings. |
| Repository root | `$env:SCHOOL_APP_DEV_API_ORIGIN='http://127.0.0.1:5000'; $out=Join-Path $env:TEMP 'school-app-collector-verification.android.bundle'; npx react-native bundle --platform android --dev true --entry-file index.js --bundle-output $out --reset-cache` | Exit 0; Android JavaScript bundle written. The origin was process-only; no repository API configuration was changed. |
| Repository root | `git diff --check`, `git diff --cached --check`, plus trailing-whitespace scan over tracked changes and the new model | Exit 0; 12 source/test paths scanned, no whitespace errors. |

The root TypeScript project still exits 2 with 96 diagnostics, the same recorded inherited baseline count. None of the diagnostics reference the changed paths. No assertion was weakened to obtain passing results.

No Gradle build, emulator, physical-device execution, or production connectivity test was performed. JavaScript bundling does not establish native-device acceptance.

## Dependencies and limits

- Human identity review is an auditable application decision; it does not establish legal custody, document authenticity, or suitability of the school’s decision criteria.
- Actual school policy approval evidence and verifier grant provisioning must be supplied through the approved trusted school administration process.
- Production private evidence storage, a real malware scanner, approved retention configuration, and production security controls remain required. An unconfigured evidence provider must continue to return unavailable responses.
- No operational pickup approval, collector activation, Gate release, QR/OTP release, physical Student release, attendance, transport, or Early Exit authority is enabled by this feature.
- Android native/device acceptance remains a later gate; iOS is outside this CLI milestone.

## Source fingerprints

SHA-256 fingerprints correspond to the source, tests, and mobile regression results above. The completion report is excluded from this list.

```text
2736e081ece1f808b118fd01d6e935224939a5fec1aa68659449fb95fd617164  backend/src/models/collectorIdentityVerification.ts
90779531c1476e963d5b923cdb58a557604b7a37e70e5a8097dcaaf5b5ea0cb0  backend/src/models/collectorVerificationRecord.ts
0bbd7bced1c7c1ae22c1ede907e75d8301f369cfc76c31b8a3c57c52900189b6  backend/src/routes/custody-record.routes.ts
4d8d676644006602fb0353781d46d4f7585122d7c2572b3d1e045ab8498adae1  backend/src/server.ts
4b4e89b83cb7a5c63585929d8807d8ff37750026333616552fa147de4eab67f5  backend/src/services/collector-verification-record.service.ts
d98423daf45b9ae584a3c3a61b06716b4c45139f4836a4f5526e851875e19a86  backend/src/services/custody-record-api.contract.ts
48469c259fae77edccc54e6ee162c7150aca7a7cf10f615eba432f72376b153e  backend/src/services/custody-record-trusted-authorization.ts
94de419ca68915ce9eb2aa9a8c4415bb3128a60a910ada7eaa73ffe524bef7bb  backend/tests/custody-record-http.integration.test.ts
59d11d24c3a4f14f404d39f9a48724b3bc9c9eab9c83e405ffc7207a9e0e2b22  src/screens/principal/PrincipalCustodyRecordsScreen.tsx
8ebc0aef5ced2a86d82eba4928f641efff35f7c2ddbcaa258920c9de6dd3495c  src/services/custody/custodyRecordService.ts
f7381bc4345ae64f700cac47da527e03ac5f9190eaf285cfb201696d9ec72468  __tests__/custody-record-screens.test.tsx
7278f6309d2fe50bc6d90975e2c6c4a9f4ff31e2c84530e081c18b4b235c9050  __tests__/custody-record-service.test.ts
```

## Changed-file inventory and Git status

Implementation and test files: 12. Completion report: 1. Total changed paths: 13.

```text
__tests__/custody-record-screens.test.tsx
__tests__/custody-record-service.test.ts
backend/src/models/collectorIdentityVerification.ts
backend/src/models/collectorVerificationRecord.ts
backend/src/routes/custody-record.routes.ts
backend/src/server.ts
backend/src/services/collector-verification-record.service.ts
backend/src/services/custody-record-api.contract.ts
backend/src/services/custody-record-trusted-authorization.ts
backend/tests/custody-record-http.integration.test.ts
docs/integration/pr-g4e-collector-verification.md
src/screens/principal/PrincipalCustodyRecordsScreen.tsx
src/services/custody/custodyRecordService.ts
```

Branch remains `feature/g4e-collector-verification`, HEAD remains `f18317786fe0fc997afdaebefc78c69509bb247e`, and the index is empty. Changes remain unstaged and uncommitted; no push, merge, or branch switch occurred.

## Verdict

**PASS — COLLECTOR VERIFICATION IMPLEMENTED AND VALIDATED**
