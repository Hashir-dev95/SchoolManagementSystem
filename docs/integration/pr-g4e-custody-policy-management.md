# School Custody Policy Management — Integration Completion Report

## Baseline and Git state

- Repository: `D:\SchoolManagementSystem`
- Branch: `feature/g4e-custody-policy-management`
- HEAD: `fb1493773f189539c10348e456225c007cf2120a`
- Index: empty; all current changes remain unstaged.
- The pre-existing deferred B2-6B stash was left untouched.
- No configured database was changed. No commit, push, merge, reset, clean, or branch switch was performed.

## Backend policy lifecycle and authority

The existing `CustodyPolicyRevision` model is used for policy revisions and history. The management service provides preparation, submission, withdrawal, independent approval, and separately authorized activation. Each operation revalidates the persisted Super Admin account, current session, active Branch, explicitly configured action grant, and transactional state. Submission/withdrawal use the prepare grant; approval and activation require their own grants. The creator cannot approve their own policy, and the approver cannot activate it. Lifecycle writes use the model's protected writer and transaction/revision fences.

The management API is mounted at `/api/admin/custody-policies` and provides:

| Method and path | Purpose |
|---|---|
| `GET /capabilities` | Authorized Branch and action discovery |
| `GET /?branchId=…` | Branch-scoped revision list |
| `GET /:policyId?branchId=…` | Branch-scoped detail and lifecycle history |
| `POST /` | Prepare a draft |
| `POST /:policyId/actions/submit` | Submit a draft |
| `POST /:policyId/actions/withdraw` | Withdraw a draft or pending revision |
| `POST /:policyId/actions/approve` | Independently approve with a school approval reference |
| `POST /:policyId/actions/activate` | Separately activate an approved revision |

Requests use strict key, identifier and revision validation. Responses are DTOs, protected responses use `Cache-Control: no-store`, and errors are sanitized to the existing 400/401/403/404/409 conventions. Policy and verifier indexes are included in `ensureCustodyVerifierIndexes`, which server startup awaits before opening the listener.

Explicit per-user, per-Branch action grants are supplied through trusted deployment configuration `CUSTODY_POLICY_MANAGEMENT_JSON`. Missing or invalid configuration grants no capability. No deployment grant values or genuine school approval evidence were supplied in this task. The UI therefore requires an operator-entered approval reference and does not claim that the app independently validates a school's underlying decision.

## Mobile integration

The typed service uses the existing authenticated `apiClient` and the routes above. The new Super Admin screen is registered in `SuperAdminNavigator`; an Administration workspace card appears only after the server reports at least one authorized Branch. The screen shows only server-returned Branches/actions, revisions, supported settings, status, and history. It supports draft preparation, submission, withdrawal, approval, and activation according to current status and capabilities. Approval requires a reference in the form and action confirmation; activation has a separate confirmation that explicitly says it does not verify custody or permit release.

Scope generations fence capability/list/detail work across account, token, focus and Branch changes. Detail requests have a separate sequence fence; protected 401/403/404 failures clear the displayed scope and 401 triggers the existing logout flow. Revision conflicts trigger a refresh and remain visible as a refresh-before-continuing message. A busy lock and one-shot confirmation callback prevent duplicate lifecycle requests. The initial empty list effect no longer invalidates the capability request, and draft submission follows the backend's `prepare` capability contract.

## Changed-file inventory

Fourteen implementation and test paths are present, plus this report:

**Backend — 7 paths**

- `backend/src/app.ts`
- `backend/src/models/custodyPolicyRevision.ts`
- `backend/src/routes/custody-policy.routes.ts`
- `backend/src/services/custody-policy-management.service.ts`
- `backend/tests/custody-policy-foundation.test.ts`
- `backend/tests/custody-policy-http.security.test.ts`
- `backend/tests/custody-policy-management.security.test.ts`

**Mobile — 7 paths**

- `src/navigation/SuperAdminNavigator.tsx`
- `src/screens/superAdmin/SuperAdminDashboardScreen.tsx`
- `src/screens/superAdmin/CustodyPolicyManagementScreen.tsx`
- `src/services/admin/custodyPolicyService.ts`
- `__tests__/custody-policy-navigation.test.tsx`
- `__tests__/custody-policy-screen.test.tsx`
- `__tests__/custody-policy-service.test.ts`

**Documentation — 1 path**

- `docs/integration/pr-g4e-custody-policy-management.md`

## Validation evidence

| Check | Result |
|---|---|
| Focused policy mobile + existing navigation regressions (`jest --runInBand` on the 5 named suites) | PASS — 5 suites, 23 tests |
| New policy API/screen/navigation tests | PASS — 3 suites, 12 tests |
| Backend TypeScript (`backend/node_modules/.bin/tsc.cmd --noEmit --pretty false`) | PASS — exit 0 |
| Focused mobile TypeScript (strict explicit-file compile for all 7 changed mobile files and imports) | PASS — exit 0 |
| Root mobile/project TypeScript (`node_modules/.bin/tsc.cmd --noEmit --pretty false -p tsconfig.json`) | Existing project check fails with 96 diagnostics, all outside the changed paths; no changed-scope diagnostics |
| Scoped strict ESLint (`eslint --max-warnings=0` on the 7 changed mobile files) | PASS — exit 0, zero warnings |
| Android release-mode JavaScript bundle | PASS — exit 0 using synthetic build-only origin `https://custody-policy-validation.example.net`; this is not a deployment endpoint and no network connection was made |
| Tracked whitespace (`git diff --check`) | PASS |
| Untracked whitespace | PASS — checked all untracked source/test/report files |

The backend three-suite regression set contains 33 tests (25 foundation, 5 lifecycle, 3 HTTP). The Codex Windows runner first failed before test discovery with `uv_os_get_passwd returned ENOMEM`; the Lead Engineer then ran the suite through Windows CMD and supplied this verified result:

- Tests: 33
- Passed: 33
- Failed: 0
- Cancelled: 0
- Skipped: 0
- Duration: 15420.3352 ms
- Exit code: 0

Backend source remained unchanged after the supplied passing execution. The Codex-side attempt was:

```cmd
node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests\custody-policy-management.security.test.ts tests\custody-policy-foundation.test.ts tests\custody-policy-http.security.test.ts
```

For traceability, the successful Lead Engineer CMD command from `D:\SchoolManagementSystem\backend` was:

```cmd
cmd.exe /d /c "node --experimental-test-module-mocks --import tsx --test --test-concurrency=1 tests\custody-policy-management.security.test.ts tests\custody-policy-foundation.test.ts tests\custody-policy-http.security.test.ts"
```

## Source fingerprints

SHA-256 fingerprints for all 14 implementation/test paths (completion report excluded):

```text
bbe2d7dfa8b4f9236b63ff0f9edfbac87cb65238da4872ec1c37fbd2faa33514  backend/src/app.ts
0411705e1374b584aa29ac685b784ade220ce3aa40a64a9b754f6985cab1ddfd  backend/src/models/custodyPolicyRevision.ts
1f9c10904320154e4d0d4a9ada2d75a16df75e8d4ac592700e389b5cd3b6fea3  backend/src/routes/custody-policy.routes.ts
9c4aea0c37bee8b0068d6444d285ea25554daa03ca919ed412d5c786c495d693  backend/src/services/custody-policy-management.service.ts
a8ebd7bdc5d7de65fe73832d8d917b2ff8ba024b623eb877c858c9df9cfb9b33  backend/tests/custody-policy-foundation.test.ts
ebd738538a98c910a70904dae157dbdd7931bc6ff0dcde3091ecf7392f371571  backend/tests/custody-policy-http.security.test.ts
ddc73e20b8d5536cfe835e469bf37cfdb6bf1eb678e53a4f9b1d1b337a851ff0  backend/tests/custody-policy-management.security.test.ts
6b90a1859f416d60299e6f6ea6f9a52dd649f99d73692d9068b34ffdbf98e678  src/navigation/SuperAdminNavigator.tsx
83ba6569cebd463c11d933d70c9a4d1a339a7161916cacf2b2f226e15a3ab95a  src/screens/superAdmin/SuperAdminDashboardScreen.tsx
f9f03568dbb7a3d67e7b1c9d062e24bcc010495431c9fb6cebd3cecef9231e80  src/screens/superAdmin/CustodyPolicyManagementScreen.tsx
052de3d761c9353f9217a6ad21303df2d31402fe417667c2967ad5a9047ddfc9  src/services/admin/custodyPolicyService.ts
9c6cbb1c126af18cb5372d248ecaaaafe23eaf1d36dd49a82b8541b795ba0bab  __tests__/custody-policy-navigation.test.tsx
aff755ed210752d54f613f0699f0d8be98822cd88f31036f6417467d06238b47  __tests__/custody-policy-screen.test.tsx
4cc89e3e5de19b53dfbba81e5471d6f607b97a8ac735b51f7a74cd90adbd5968  __tests__/custody-policy-service.test.ts
```

## Restrictions and remaining limits

- The operational verifier evaluator remains deny-only; no Student custody verification, collector verification, Gate checkout, QR/OTP or physical release authority was enabled.
- Policy activation only activates configuration; it does not authorize an operational custody decision.
- No real Branch grant configuration or genuine school approval evidence is included. Trusted deployment setup and school approval recordkeeping remain deployment responsibilities.
- Focused tests use synthetic data. No physical Android device or iOS build/device validation was performed.
- The 96 root TypeScript diagnostics are outside the touched paths and were not repaired as unrelated work.
- The 33-case backend regression suite passed in the Lead Engineer's Windows CMD run as recorded above.

## Current Git state

The expected seven backend and seven mobile paths, plus this report, are the only current changes. The index is empty. The recorded 14 implementation/test source fingerprints were verified unchanged before this report update. The implementation and focused validation scope is **PASS**. Production deployment and physical Android acceptance limitations listed above remain outstanding.
