# Phase G — Policy History Integrity and Mutation Protection

## Baseline and scope

- Repository: `Hashir-dev95/SchoolManagementSystem`.
- Feature branch: `feature/g4e-policy-history-integrity`.
- Starting baseline: `56e61abeccb86a106733927b2cf71c7dd213b692` (`integration/team-merge`, clean and synchronized with `origin/integration/team-merge` before branch creation).
- The deferred B2-6B work remains untouched in stash `b4a9849fe7f547c9a1531a6bcb4c3ea90b6cb1ae`.
- No stage, commit, push, merge, database write, migration, or operational workflow was performed.

## Confirmed prior gaps

The integrated G4e-2B1 report documented that policy and grant history arrays were only bounded and that an existing event could be replaced or removed through a Mongoose document save. In both embedded event schemas, the event `revision` property was also mutable. Ordinary document validation did not protect query, replacement, bulk, connection-bulk, collection-wrapper, or aggregation write paths. No policy/grant lifecycle service or public route existed, and the verifier evaluator always denied operational authorization.

## Corrections

- Added `custodyPolicyHistoryIntegrity.ts`, a shared model-level integrity helper. It requires nonempty, contiguous, chronological event revisions, preserves the full persisted history prefix, allows exactly one append per persisted document save, and reports capacity exhaustion at 100 entries without truncation.
- Policy business `revision` remains immutable and independent from MongoDB `__v`. Verifier grant business `revision` advances exactly once with an appended lifecycle event. Mongoose `optimisticConcurrency` remains enabled so concurrent document saves conflict instead of overwriting.
- Made both embedded event `revision` fields immutable. Event actor, action, reason, and timestamp remain immutable; full prefix comparison also rejects rewriting, removing, reordering, or replacing prior entries.
- Guarded Mongoose query/static updates, replacements and deletes, model bulk APIs, aggregation, direct Mongoose collection-wrapper mutations, and connection-level bulk writes for these models. Validated document saves remain available for append-only lifecycle changes; these integrity checks do not authorize an actor or replace a typed service's authorization and transaction checks.
- No route, permission, migration, typed lifecycle service, approval behavior, positive verification, custody state change, Gate action, or release authority was added. The pre-existing Mongoose document creation and save interfaces remain internal APIs; their new checks enforce history integrity only and do not authorize the supplied actor. They must not be called by an HTTP handler or treated as a grant-issuance authority. The read-only evaluator remains deny-only.

## Changed paths

1. `backend/src/models/custodyPolicyHistoryIntegrity.ts` (new).
2. `backend/src/models/custodyPolicyRevision.ts`.
3. `backend/src/models/custodyVerifierGrant.ts`.
4. `backend/tests/custody-policy-foundation.test.ts`.
5. `docs/integration/pr-g4e-policy-history-integrity.md` (this report).

## Regression coverage

Seven new test cases were added:

1. `policy edits append exactly one event without changing the business revision`
2. `grant lifecycle appends one event and advances its business revision exactly once`
3. `persisted policy history modification, removal, reordering and replacement are rejected atomically`
4. `persisted event revisions and business revisions cannot be reassigned`
5. `history capacity exhaustion rejects append without truncating persisted events`
6. `query, replacement, bulk, aggregate and connection bulk mutation paths are denied`
7. `concurrent grant lifecycle saves use optimistic business revision conflict handling`

The original 18 policy-foundation cases remain in the file. The focused suite therefore contains 25 registered cases, subject to runtime confirmation.

## Validation evidence

- Backend TypeScript: `npx --no-install tsc --noEmit -p tsconfig.json` from `backend` — **exit 0**.
- Focused test-source TypeScript: `npx --no-install tsc --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --esModuleInterop --skipLibCheck --types node --ignoreConfig tests/custody-policy-foundation.test.ts` from `backend` — **exit 0**.
- Scoped strict ESLint: `node_modules\.bin\eslint.cmd --max-warnings=0 backend\src\models\custodyPolicyHistoryIntegrity.ts backend\src\models\custodyPolicyRevision.ts backend\src\models\custodyVerifierGrant.ts backend\tests\custody-policy-foundation.test.ts` from repository root — **exit 0**.
- `git diff --check` — **exit 0** for tracked changes. Untracked paths are checked separately before completion.
- Focused runtime test command attempted from `backend`: `cmd.exe /d /c "node --import tsx --test --test-concurrency=1 tests\custody-policy-foundation.test.ts"` — runner failed before test discovery with Node `uv_os_get_passwd returned ENOMEM`; **no tests are counted as executed or passed by this attempt**.

The same focused suite can be run in normal Windows CMD from `D:\SchoolManagementSystem\backend` with:

```cmd
node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests\custody-policy-foundation.test.ts
```

## Boundaries and remaining limitations

- These are supported Mongoose application-interface guards and optimistic concurrency checks. They do not prevent writes through the raw MongoDB driver, privileged database administration, filesystem/database tampering, or arbitrary trusted-process code.
- No cryptographic hash chain, tamper-evident external ledger, or database-level immutability is claimed.
- The current guards validate history integrity, not actor authorization. The existing model APIs are not a trusted domain writer and do not establish who may create or append a record. Before any policy or verifier-grant lifecycle writer is introduced, it must provide current actor/session/Branch/category authorization, a narrowly scoped write capability, transactionally consistent state and history changes, fresh persisted-state checks, and rollback/concurrency tests. No new route or service writer is exposed here.
- No live policy/grant records were migrated or changed. Before enabling any lifecycle writer, inspect existing records for malformed or non-contiguous history and prepare an explicitly reviewed, backed-up migration if needed. Never truncate history to satisfy the 100-entry cap.
- Existing custody and collector operational denial behavior is unchanged; Android acceptance remains deferred as previously approved.

## Current result

Initial Codex runtime attempts failed before test discovery with ENOMEM. The corrected test source has since been executed successfully by the Lead Engineer in normal Windows CMD; see the final runtime confirmation below. The feature branch remains unstaged and uncommitted.

## Targeted runtime-test correction

The Lead Engineer's pre-correction Windows CMD run reported **25 total, 22 passed, 3 failed, 0 skipped**. The two evaluator failures were fixture setup failures: `insertPolicy` used `CustodyPolicyRevision.collection.insertOne`, which is now intentionally blocked by the production Mongoose collection guard. The test helper now writes its deliberately malformed approved-policy fixture through the isolated replica-set's raw MongoDB database handle, verifies the inserted ID, and reads the record back before calling the evaluator. This raw-driver fixture code exists only in this test file; it is not exported from or imported by production modules, and no environment-controlled bypass was added.

The history-mutation failure was an assertion mismatch. Mongoose rejected the attempt at `history.0.reason` because that persisted event field is immutable, before the append-only validator could report its own rejection. The test now requires a `ValidationError` attached to that exact path with an immutable-field message. Removal, reordering and full-array replacement each start from a fresh persisted read; after each rejected attempt the test compares the entire normalized event content and order plus the business revision with the original persisted snapshot. The grant history rewrite is also checked for unchanged persisted revision and event content.

After these corrections, backend TypeScript, focused test-source TypeScript, scoped strict ESLint, and whitespace checks passed (exit 0). Both runtime attempts failed before test discovery with Node `uv_os_get_passwd returned ENOMEM` (exit 1; 0 tests discovered, 0 passed): `cmd.exe /d /c "node --import tsx --test --test-concurrency=1 tests\custody-policy-foundation.test.ts"` and `cmd.exe /d /c "node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests\custody-policy-foundation.test.ts"`. The user's 22/25 result is historical evidence for the pre-correction run only; **no post-correction 25/25 runtime result is claimed**. Run the Windows CMD command above to close this gate.

### Grant-history assertion follow-up

The next Lead Engineer execution reported **25 total, 24 passed, 1 failed, 0 skipped**. The remaining failure was the grant portion of the same mutation test: it expected the append-only validation message, but Mongoose correctly rejected the modified `history.0.reason` first as an immutable-field `ValidationError`. The grant predicate now uses the same structured check as the policy case: the error must be a Mongoose `ValidationError`, must have the exact `history.0.reason` path, and that path's message must identify immutability. After the rejected grant mutation, the test compares every normalized history field and order and the unchanged business revision to its pre-mutation snapshot. The policy removal, reorder, and replacement assertions were also inspected; the Lead Engineer's 24 passing cases confirm those scenarios executed successfully before the final grant assertion failed.

Per request, the filtered test was attempted first with `cmd.exe /d /c "node_modules\.bin\tsx.cmd --test --test-name-pattern=policy.*history.*modification --test-concurrency=1 tests\custody-policy-foundation.test.ts"`, followed by the full command. Both again failed before test discovery with `uv_os_get_passwd returned ENOMEM` (exit 1; 0 discovered). The corrected grant assertion has not yet been runtime-confirmed. From a normal Windows CMD at `D:\SchoolManagementSystem\backend`, run the filtered command above first, then:

```cmd
node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests\custody-policy-foundation.test.ts
```

At that point the corrected grant assertion was still awaiting runtime confirmation.

### Final runtime confirmation

The Lead Engineer subsequently ran the filtered case first and then the full suite in normal Windows CMD from `backend`, against the unchanged test source SHA-256 `A6837349CF4CEC533F01A6EC94462CF4C7688AA5A47328313082D3650DC9F6D8`.

- Filtered policy-history mutation case: **1 passed, 0 failed, 0 skipped**; duration `3992.5879 ms` (test case `1335.5995 ms`).
- Full custody policy foundation suite: **25 passed, 0 failed, 0 skipped, 0 cancelled**; duration `6572.4984 ms`.
- The full output confirms the corrupted-policy and deny-only evaluator cases pass, the modification/removal/reorder/replacement case passes, and the optimistic-concurrency and capacity cases pass.

This final CMD evidence supersedes the earlier Codex ENOMEM attempts and the intermediate 22/25 and 24/25 results. The focused runtime gate is now **PASS**. The working tree remains unstaged and uncommitted.
