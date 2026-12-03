# Backend Required-Index Startup Failure — Recovery Findings

## Baseline and scope

- Repository: `D:\SchoolManagementSystem`
- Branch: `feature/g4e-2b2-6b-android-device-acceptance`
- HEAD: `0a1bc575749f050616a27ba7c69d7bb2322d2d9f`
- The pre-existing Parent UI, Android startup and B2-6B changes were preserved. At the time of the read-only database investigation, the index was empty and no Git operation had been performed.
- This investigation used read-only MongoDB metadata, aggregate counts and count queries. No records or indexes were changed, and credentials or record identifiers are not included here.

## Confirmed root cause

`backend/src/models/student.ts:21-27` declares `Student.userId` as a required ObjectId with `unique: true`. The required index is `students.userId_1` (unique, ascending). `backend/src/server.ts` initializes `Student.createIndexes()` in the final required-index group before opening the HTTP listener.

The configured database currently has two `students` documents with `userId` missing. A sanitized aggregate found one duplicate index-key group of size two for BSON type `missing`; MongoDB indexes missing values as the same null key for a non-sparse unique index. Creating `students.userId_1` therefore fails with code 11000. This is consistent with the Lead Engineer's startup output and explains why the listener never opens and the Android client cannot connect.

Other read-only findings:

- There is one legacy string-valued `userId`, protected by existing partial unique index `userId_string_unique` (`userId` type `string`). It is not duplicated by the scan and was not modified.
- The existing unique Branch/admission-number index has no duplicate groups.
- No duplicate valid ObjectId `userId` values were found.
- The two affected Student records retain their `_id`; the read-only schema-reference scan found no direct model-declared Student references to those two records. This does not establish that every application-level or external reference was searched.
- Existing redundant/legacy indexes were inspected but not dropped or synchronized.

The constraint is consistent with the current Student schema. Making it sparse/partial or disabling index creation would leave invalid Student identity links in place and weaken the contract, so neither was done.

## Safe startup diagnostics added

`backend/src/services/index-startup-diagnostics.ts` formats safe error metadata only: static initializer label, category, numeric Mongo code, collection, index and key-field names. It never logs the driver message or duplicate-key values.

`backend/src/server.ts` now labels each required index initializer, including individual members of the parallel initialization groups. Failures still abort startup before `app.listen`; the code does not continue without required indexes.

`backend/tests/index-startup-diagnostics.test.ts` covers safe E11000 metadata extraction, redaction of synthetic key values, safe handling of other index errors, and isolated MongoDB proof that two missing account links reject the unique index without changing either record. A valid synthetic pair of distinct account links successfully creates the same unique index.

## Data reconciliation mechanism and approval boundary

`backend/src/services/student-user-link-reconciliation.ts` and `backend/scripts/reconcile-student-user-links.ts` add a scoped reconciliation path. Dry-run is the default. The script requires a reviewed JSON mapping manifest that covers every missing/null Student account link. Each target must be an existing active `student` User in the same active Branch, and must not already be linked to another Student. The Student itself must be active, have its admission/Class/Section records in the same Branch, and have a current active StudentEnrollment in that Branch matching its Class and Section. Apply requires both `--confirm=APPLY-STUDENT-USER-LINKS` and an approval reference, validates the full mapping again inside one transaction, changes only Student `userId` fields, checks that all Student account links are present and unique, and is idempotent on replay. A short-lived singleton document in `school_app_migration_locks` serializes concurrent apply processes; it is deleted after completion and has a 24-hour recovery lease if the process stops unexpectedly. The script does not create users, delete records, change Student `_id`, modify enrollment/history references, or create/drop indexes.

Example invocation shape (placeholders only; no real IDs or endpoint are included):

```cmd
node --import tsx scripts/reconcile-student-user-links.ts --manifest="C:\secure\reviewed-student-user-links.json"
node --import tsx scripts/reconcile-student-user-links.ts --manifest="C:\secure\reviewed-student-user-links.json" --apply --confirm=APPLY-STUDENT-USER-LINKS --approval-reference=CHANGE-1234
```

The first command is read-only. The second is a database mutation and must not be run until the Lead Engineer/data owner has explicitly approved the exact manifest, backup/recovery plan, and controlled maintenance window. Stop backend and other writers during apply, and run only one approved manifest at a time. If a process stops unexpectedly, inspect the lock document and confirm the owner is no longer running before recovery; do not clear an active lock. Neither command was run against the configured database during this task.

The live records need an explicit, human-reviewed mapping from each affected Student to its correct existing active Student User in the same Branch. This is an identity-link decision; no mapping can be inferred from the index error or safely guessed. The immutable Student `_id` and its enrollment/attendance/history references must remain unchanged. A sanitized schema-reference scan found no direct declared Student references to these two records; the script still leaves every reference untouched because it changes only `userId`.

## Follow-up sanitized identity audit (2026-12-03)

The two affected records were rechecked by read-only queries. Their stable report references below are SHA-256 prefixes of internal record IDs; raw IDs and profile values are intentionally omitted.

| Record reference | Evidence | Classification |
|---|---|---|
| `7b4757f74368` | Missing `userId`, admission number, active flag, and update timestamp. Its stored Branch, Class and Section references do not resolve. No StudentEnrollment or EnrollmentOperation exists, and no model-declared Parent, attendance, academic, custody, collector, leave, pickup, or finance reference was found. No active Student User exists under the stored Branch ID. | Incomplete/obsolete legacy record; identity remains ambiguous. No matching User can be authoritatively established. |
| `35a8624ad334` | Missing `userId`, active flag, and update timestamp. It has an admission-number field, but stored Branch, Class and Section references do not resolve. No StudentEnrollment or EnrollmentOperation exists, and no model-declared Parent, attendance, academic, custody, collector, leave, pickup, or finance reference was found. No active Student User exists under the stored Branch ID. | Incomplete/obsolete legacy record; identity remains ambiguous. The admission identifier alone does not establish a User mapping. |

The current admission workflow in `student-admin.service.ts` creates a User, Student, StudentEnrollment and EnrollmentOperation in one transaction. The durable operation receipt links the Student and Principal actor but does not preserve the new User ID. Neither affected record has that enrollment receipt or enrollment history, so current workflow evidence cannot reconstruct its account link. Matching names or contact details was not used.

The one string-valued `Student.userId` is not valid 24-character ObjectId text and has no exact corresponding User `_id`. It therefore violates the current ObjectId identity contract and cannot be used by canonical Student queries that compare the authenticated User ObjectId. It is not a current E11000 cause: it is one unique string key, and it cannot BSON-equal a valid ObjectId key. No logical duplicate with another Student link was found. It was not changed; its historical meaning requires separate owner review.

The final read-only recheck confirmed exactly two missing `userId` fields, zero explicitly stored BSON-null `userId` values, and one string-valued `userId`; the existing `userId_string_unique` partial index remains present. No count changed during the investigation.

No authoritative target account exists for either missing link, and the two records fail the reconciliation tool's Branch/Class/Section/admission/enrollment completeness checks. **No live dry-run manifest was prepared or executed**: inventing a target would be misleading, and the tool correctly rejects these orphaned records even if a guessed User ID is supplied. The synthetic dry-run/apply/idempotency and concurrency tests remain isolated test evidence only.

For a future approved correction, first obtain school record-owner confirmation of whether each pseudonymous orphan should be retained and repaired or remain quarantined for a separate archival decision. If a valid account mapping is established, make a consistent, access-controlled pre-change archive using an operator-held URI environment variable, for example:

```cmd
mongodump --uri="%SCHOOL_APP_BACKUP_URI%" --db="school_management" --archive="D:\secure-backups\school_management-before-student-link-repair.archive" --gzip
```

Then create the reviewed manifest with `studentId`, `branchId`, and `userId` only; run the documented dry-run, retain its output in the controlled change record, obtain explicit approval, and run the apply command once during the maintenance window. Afterward verify the Student unique index with read-only `listIndexes`, then let `npm run dev` perform normal required-index initialization. Keep the backend stopped until both checks pass. Verify the backup archive is readable and retain it under the school's approved access and retention policy. If repair outcome is uncertain, do not attempt ad hoc `unset` or index removal; keep writers stopped, restore the pre-change snapshot into an isolated recovery database for validation, and have the database owner approve any production restore/reconciliation. A restore after the unique index has been created must account for that index; do not restore missing links into the indexed live collection.

Before data repair, the Lead Engineer/data owner must identify the two records in the controlled database, validate the correct existing User and Branch for each, review dependent references and backup/recovery steps, then explicitly approve the exact update. The repair should update only `Student.userId`, be compare-and-set/idempotent, run in a maintenance window with application writes stopped, and be followed by verification and normal `npm run dev` startup. Do not delete Students, merge accounts, recreate users, change enrollment history, drop indexes or relax uniqueness. No live database mutation is authorized by this task.

## Validation

| Command | Result |
|---|---|
| `node --import tsx --test --test-concurrency=1 tests/index-startup-diagnostics.test.ts tests/student-user-link-reconciliation.test.ts` (`backend`) | Exit 0; 10 passed, 0 failed, 0 skipped after adding incomplete-record and concurrent-apply coverage |
| `node --import tsx --test --test-concurrency=1 tests/development-startup.security.test.ts` (`backend`) | Exit 0; 3 passed, 0 failed, 0 skipped; real isolated backend startup, canonical login, invalid DB settings and occupied-port behavior |
| `npx tsc --noEmit` (`backend`) | Exit 0 |
| `npx tsc --ignoreConfig --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --esModuleInterop --skipLibCheck --types node tests/index-startup-diagnostics.test.ts tests/student-user-link-reconciliation.test.ts src/services/index-startup-diagnostics.ts src/services/student-user-link-reconciliation.ts scripts/reconcile-student-user-links.ts` (`backend`) | Exit 0 |
| `npx eslint backend/src/server.ts backend/src/services/index-startup-diagnostics.ts backend/src/services/student-user-link-reconciliation.ts backend/tests/index-startup-diagnostics.test.ts backend/tests/student-user-link-reconciliation.test.ts backend/scripts/reconcile-student-user-links.ts --max-warnings=0` (repository root) | Exit 0 |
| `git diff --check` | Exit 0; Git reported only existing LF-to-CRLF working-copy notices |
| `npm run build` (`backend`) | Not completed: TypeScript could not write existing `backend/dist` outputs (`TS5033`, access denied). No build output was removed or overwritten. The no-emit backend TypeScript check passed. |

The focused suite used an isolated in-memory MongoDB and did not connect to the configured database. The configured database was queried separately using read-only operations only. Normal backend startup was not rerun because it invokes index creation against the configured database.

## Changed paths for this task

- `backend/src/server.ts`
- `backend/src/services/index-startup-diagnostics.ts`
- `backend/src/services/student-user-link-reconciliation.ts`
- `backend/scripts/reconcile-student-user-links.ts`
- `backend/tests/index-startup-diagnostics.test.ts`
- `backend/tests/student-user-link-reconciliation.test.ts`
- `docs/integration/pr-backend-index-startup-recovery.md`

Other pre-existing paths were not changed by the database investigation. No index, collection or database record was mutated. The subsequent local integration checkpoint stages only the seven backend diagnostic/reconciliation paths listed above; it does not alter the configured database or the deferred Principal/device-harness changes.

## Required next action

After the Lead Engineer approves and supplies the two verified Student-to-User mappings, perform the narrowly scoped reconciliation with a reviewed, idempotent procedure and backup in place. Then allow normal startup to create `students.userId_1`. Until that approved repair is completed, startup must continue to fail closed.
