# Phase G — Trusted verifier grant lifecycle

## Baseline and file scope

Implemented on `feature/g4e-verifier-grant-lifecycle` from `34db6d1831ef0d5e8736f73bfe0835e8f85604f8`. The deferred B2-6B stash `b4a9849fe7f547c9a1531a6bcb4c3ea90b6cb1ae` was not applied or dropped. Runtime tests used an isolated `MongoMemoryReplSet`; the configured development database was not used.

Five changed paths, all unstaged: `backend/src/models/custodyVerifierGrant.ts`, `backend/src/services/custody-verifier-grant-management.service.ts`, `backend/tests/custody-policy-foundation.test.ts`, `backend/tests/custody-verifier-grant-management.security.test.ts`, and this report.

## Approved authority and provisioning boundary

The Lead Engineer approved explicit Super Admin management, active Principal targets, exact Branch/category/action scope, maximum 90-day validity with an optional shorter configured limit, no self-grant or automatic renewal, mandatory separation of duties, and explicit revocation. This does not designate a real school officer.

`CUSTODY_VERIFIER_GRANT_MANAGEMENT_JSON` is trusted deployment configuration containing exact rows `{superAdminUserId, branchId, studentCustody, collectorIdentity}`. Category lists contain only `issue`, `read`, and/or `revoke`. Missing, duplicate, malformed, or extra fields fail closed. Removing a row or action revokes subsequent management access. `CUSTODY_VERIFIER_GRANT_MAX_DAYS` may impose a 1–90 day limit; invalid configuration fails closed. Provisioning real IDs, protecting the configuration source, and coordinating rollout across processes remain deployment responsibilities. Process configuration changes are not claimed to revoke a transaction atomically across a fleet. No API or application writer can create management authority, and Super Admin role alone does not grant it (`custody-verifier-grant-management.service.ts:39-83`).

The service validates the access token against identity, current active persisted Super Admin, current registered non-revoked Session, and active Branch. Mutations repeat authorization inside a transaction; fence actor, target, Branch, and Session writes; then recheck authority (`custody-verifier-grant-management.service.ts:69-94,111-133,156-176`). The target must be a current active Principal in the exact Branch. No client field controls issuer, timestamps, revision, or history.

## Lifecycle and integrity

`issueVerifierGrant` creates an active grant with server timestamps, business revision 1 for a first grant, and one attributed creation event. A separately authorized replacement after explicit revocation uses the next unique revision. Existing active grants, including expired ones not explicitly revoked, block issuance. The service never silently extends or replaces a grant. `getVerifierGrant` returns whitelisted detail and event history. `listVerifierGrants` is Branch/category scoped with a 1–50 limit and `_id` cursor. `revokeVerifierGrant` requires current expected revision and a 10–500 character reason; it atomically appends one event and advances business revision once. The authorized manager can revoke an old-Branch grant after the Principal transfers or becomes inactive; issuance still requires an active in-Branch Principal. Repeated or concurrent revocation and a full 100-event history are rejected (`custody-verifier-grant-management.service.ts:111-176`). Known duplicate-key, write-conflict, and version errors map to `conflict`; missing fenced records map to `unavailable`.

Existing history, query, collection, and connection guards remain. The model's `save` and `$save` now consume a single-use context bound to the exact document and active transaction (`custodyVerifierGrant.ts:39-54`). The model can consume this context; only the authorized service's private `persistGrant` can issue it (`custody-verifier-grant-management.service.ts:18-37`). Isolated tests use the raw driver only to construct synthetic legacy or malformed fixtures. These are supported application-interface guarantees, not protection against privileged database access or arbitrary trusted-process code.

The evaluator remains deny-only. Issuing a grant does not enable positive custody or collector verification. Grant management itself performs no verification. A future verification writer must enforce separation of duties using persisted `createdBy` and event attribution. No Pickup, Early Exit, Gate, QR/OTP, physical release, policy approval writer, route, permission, or mobile screen was added.

## Validation and findings

From `D:\SchoolManagementSystem\backend`, `node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests\custody-verifier-grant-management.security.test.ts tests\custody-policy-foundation.test.ts` exited 0: **40 total, 40 passed, 0 failed, 0 skipped, 0 cancelled**. That is 25 policy foundation cases and 15 grant-management cases. Coverage includes authorized lifecycle, history, deny-only evaluation, role/config/session/Branch/category/target denials, expiry, direct model-write denial, concurrent issue/revoke, explicit replacement, post-transfer revocation, capacity, rollback, and configuration/session removal after preflight. It does not claim a fleet-wide configuration-revocation race test.

Backend `node_modules\.bin\tsc.cmd --noEmit -p tsconfig.json` exited 0. Focused test-source `node_modules\.bin\tsc.cmd --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --esModuleInterop --skipLibCheck --types node --ignoreConfig tests/custody-verifier-grant-management.security.test.ts tests/custody-policy-foundation.test.ts` exited 0. From the repository root, `node_modules\.bin\eslint.cmd --max-warnings=0 backend\src\models\custodyVerifierGrant.ts backend\src\services\custody-verifier-grant-management.service.ts backend\tests\custody-verifier-grant-management.security.test.ts backend\tests\custody-policy-foundation.test.ts` exited 0. Git and explicit untracked-file whitespace checks are part of final handoff.

An initial run exposed parallel reads on one MongoDB transaction session; the authorization reads are now sequential. Another exposed a missing-target fence error escaping the typed service contract; the known 404 scope error is now mapped to `unavailable`. A final review found that requiring an active in-Branch target during revocation could strand an old grant after Principal transfer; revocation now scopes by the persisted grant and current manager authority. These corrections passed the final 40/40 run. No assertion was weakened to hide a production failure.

Final runtime-tested SHA-256 fingerprints:

| Path | SHA-256 |
| --- | --- |
| `backend/src/models/custodyVerifierGrant.ts` | `CFC271731121705DB918B71AC0439BED2BA423580C19960505D4742B72E31458` |
| `backend/src/services/custody-verifier-grant-management.service.ts` | `F64D5C6924F86179DBCD0B8A68CD23B6B41D28DB396D53419B67D28D2E5D22DE` |
| `backend/tests/custody-policy-foundation.test.ts` | `176C19F0702B11D43C2F3CA855E25E04917EEA8CACD1AAEF9B93E9F8D2414A88` |
| `backend/tests/custody-verifier-grant-management.security.test.ts` | `E67A46E65C5E57B86A3754E9E171ECF40E6E2A96C9FAD19B8D25CE5B65FF74F8` |

## Remaining integration boundaries

User-facing grant administration needs separately reviewed authenticated HTTP routes, error-to-status mapping, and mobile UI. Real school manager IDs and scoped actions must be supplied through trusted deployment configuration. No record migration was required here. The existing startup path must initialize the unique grant revision index before deployed use. Production storage/scanner, operational custody policy, school verification approvals, and deferred Android acceptance remain separate. The B2-6B stash is unaffected.
