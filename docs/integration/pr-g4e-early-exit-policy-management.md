# Early Exit Policy Management and Administrative Approval

## Scope and baseline

Implemented on `feature/g4e-early-exit-policy-management`, created from the verified synchronized `integration/team-merge` baseline `84b4632eb7b724d1f3e37ea7baaf31bd7cbe45a0`. The initial worktree and index were clean. The deferred B2-6B stash `b4a9849fe7f547c9a1531a6bcb4c3ea90b6cb1ae` was left untouched.

This change adds an independent Early Exit administrative policy lifecycle and makes Principal approval available only when an active, independently approved policy is valid for that Branch. Existing authenticated Parent request, submission, withdrawal and Principal review flows are reused.

## Policy and authorization contract

The approved product decisions are implemented as follows:

1. **Approval meaning:** a decision approves the submitted request administratively only; release and physical-departure authority remain separate and disabled.
2. **School approval evidence:** approval requires a trusted deployment binding to the exact Branch, policy ID, revision and configuration digest. The configured reference is preserved privately; actual school evidence must be verified and supplied by authorized deployment personnel.
3. **Management authority:** explicit actor/Branch/action grants, current active Super Admin account and session, and independent preparer/approver/activator are required. Custody-policy and role authority are not inherited.
4. **Policy content:** strict fixed configuration requires separation of duties and administrative-only semantics; unknown fields and invented departure criteria are rejected.
5. **Decision timing:** only approval requires the current active independently authorized Early Exit policy. Existing draft, submission, withdrawal, rejection and request-changes paths remain governed by their existing contracts. The exact policy revision is bound to decision history.

- Early Exit policy has its own typed, Branch-bound revision model and fixed scope `early_exit_administrative_decisions`. A School Custody policy cannot satisfy this requirement.
- The only supported policy configuration requires separation of duties and declares `administrative_only`. It contains no school departure criteria and cannot authorize physical release.
- Policy preparation, read, approval and activation require explicit `EARLY_EXIT_POLICY_MANAGEMENT_JSON` actor/Branch/action entries. Each actor must still be an active global Super Admin with a current registered session; role membership alone grants no policy action.
- Approval and activation are separate transitions performed by different actors. Approval requires an exact Branch/policy/revision/configuration digest match against the trusted deployment binding in `EARLY_EXIT_SCHOOL_AUTHORIZATION_BINDINGS_JSON`. The human approved reference is retained in the protected model field and omitted from API DTOs. No real school reference or policy evidence was fabricated.
- Lifecycle writes use a transaction-bound, one-use model write permit. Strict input and expected-revision checks, unique indexes, immutable approved content and protected append-only history remain in force.
- Principal approval capabilities require a currently active, valid Early Exit policy. The decision transaction rechecks it and records the exact policy revision and configuration digest on both the EarlyExitRequest and linked ApprovalRequest history. Policy withdrawal races serialize against the decision boundary. Existing rejection, request-changes, withdrawal and resubmission behavior remains available under its existing authority.
- Approval is labelled “Administrative Approval Recorded.” The decision does not enable operational eligibility, attendance or notification side effects, pickup activation, Gate checkout, QR/OTP or physical release. The existing `operationallyEligible: false` and `physicalReleaseAllowed: false` values remain explicit.
- The Super Admin screen discovers authorized Branches from server capabilities, shows the trusted binding only as available/unavailable, and never accepts a client-supplied school reference. The Principal screen uses the server capability and explicit confirmation for administrative approval.
- Switching the selected Branch clears its prior detail/list, requests the new authorized Branch, and fences late responses from the previous Branch.

## Routes

Mounted at `/api/admin/early-exit-policies`; every route requires a current authenticated session and the persisted `super_admin` role. The management service then applies explicit actor, action, Branch and separation-of-duties checks.

| Method and path | Purpose |
| --- | --- |
| `GET /capabilities` | Return only Branches/actions explicitly granted to the current actor |
| `GET /?branchId=…` | List authorized Branch policy revisions |
| `GET /:policyId?branchId=…` | Read one policy and its authorized lifecycle history |
| `POST /` | Prepare a draft from the fixed policy configuration and a reason |
| `POST /:policyId/actions/{submit,withdraw,approve,activate}` | Perform an existing lifecycle transition with `branchId`, `expectedRevision`, and reason |

Invalid input returns 400, invalid session 401, missing authority or school binding 403, concealed policy 404, and stale/concurrent lifecycle changes 409. Responses are explicit safe DTOs; unexpected failures are sanitized.

The deployment must supply the two trusted configuration sets through its protected configuration mechanism. In particular, policy approval/activation remains unavailable until the deployment authority has verified and entered the real school approval reference bound to the exact policy revision and digest. This implementation does not define or populate school-specific operational departure rules.

## Validation

| Check | Result |
| --- | --- |
| Backend isolated policy-management, Early Exit, policy-management and policy-foundation suites | **106 passed, 0 failed, 0 skipped**, exit 0; MongoDB replica-set transactions; 85,676.7898 ms |
| Focused mobile Principal Early Exit and policy screen Jest suites | **35 passed, 0 failed**, 2 suites; exit 0 |
| Backend TypeScript (`cd backend; npx tsc --noEmit`) | Pass, exit 0 |
| Focused backend test-source TypeScript (two Early Exit test files, strict NodeNext no-emit command) | Pass, exit 0 |
| Scoped strict ESLint over changed backend/mobile source and tests (`--max-warnings=0`) | Pass, exit 0 |
| Android JS bundle (React Native CLI, `SCHOOL_APP_RELEASE_API_ORIGIN=https://synthetic-school.example.org`) | Pass; bundle and assets written under the OS temp directory; the synthetic origin is not a deployment endpoint |
| `git diff --check`, `git diff --cached --check` | Pass, exit 0 |
| Whole-project `npx tsc --noEmit --pretty false` | **Not clean**, exit 2. It reports existing diagnostics outside this change. A fresh filter over all changed Early Exit implementation/test paths returned zero diagnostics. Backend source and the focused test sources pass their scoped TypeScript checks. |
| Native Android build/device and iOS build/device | Not run; this task validates the Android JavaScript bundle only. |

The first bundle attempt correctly failed closed when supplied the reserved `.invalid` synthetic hostname. The successful bundle used the reserved `example.org` test subdomain and did not persist configuration.

## Changed-file inventory

There are 22 implementation/test paths plus this report (23 total). No package, native configuration or lockfile changed.

### Backend

- `backend/src/app.ts`
- `backend/src/models/approvalRequest.ts`
- `backend/src/models/earlyExitPolicyRevision.ts`
- `backend/src/models/earlyExitRequest.ts`
- `backend/src/routes/early-exit-policy.routes.ts`
- `backend/src/server.ts`
- `backend/src/services/early-exit-authority.service.ts`
- `backend/src/services/early-exit-policy-management.service.ts`
- `backend/src/services/early-exit-read.service.ts`
- `backend/src/services/early-exit-write.service.ts`
- `backend/tests/early-exit-policy-management.security.test.ts`
- `backend/tests/early-exit.security.test.ts`

### Mobile

- `__tests__/early-exit-policy-screen.test.tsx`
- `__tests__/principal-early-exit.test.tsx`
- `src/components/earlyExit/EarlyExitPresentation.tsx`
- `src/navigation/SuperAdminNavigator.tsx`
- `src/screens/principal/PrincipalEarlyExitReviewScreen.tsx`
- `src/screens/superAdmin/EarlyExitPolicyManagementScreen.tsx`
- `src/screens/superAdmin/SuperAdminDashboardScreen.tsx`
- `src/services/admin/earlyExitPolicyService.ts`
- `src/services/parent/earlyExitService.ts`
- `src/services/principal/earlyExitReviewService.ts`

### Documentation

- `docs/integration/pr-g4e-early-exit-policy-management.md`

## SHA-256 source fingerprints

Hashes cover all 22 implementation and test files above; the report is excluded from its own fingerprint list.

```text
ae8147f2450215526daf4c9bd71dc6d9e5ac2fe7d2812df53fd0da7c23e91c3d  __tests__/principal-early-exit.test.tsx
2e13201a132ea13ae67b44e278043b3b4e8f57d57f00519ad7e19b81ed5dc4f2  __tests__/early-exit-policy-screen.test.tsx
3609a2a11eab86ba9f5ceb58b8fca2414cf4ee91cdb45a16f20cf2c8adf3f801  backend/src/app.ts
64bdd6bfee928c6b6cc3b37a9a9d77f3eeacf9b498c7048c399c368ab26f4e16  backend/src/models/approvalRequest.ts
a5fee918ee737f3161b0380153f7b1f9fee488a64abacd1898eebb9e0bdcc521  backend/src/models/earlyExitPolicyRevision.ts
54f61cfea000d4187164bd944b179ebacb71bb101beacabf24ec3f49dd50ea17  backend/src/models/earlyExitRequest.ts
98b5fb113c5e5a5688434ca11b7ed80bdc01e7eb0100ef1d6a1dc643f0f4e43e  backend/src/routes/early-exit-policy.routes.ts
d083691d2c39d5d78765fd152ad3087d90ca108104a5b1d689c665b542f0a4ef  backend/src/server.ts
d4fa9bab4f0c6a49c6b23ec23cd348c043e5ab74335a6c1004679eb1503e3eb4  backend/src/services/early-exit-authority.service.ts
ae3d36d8cbf8f47884eba5b3fb772e5dbd58973443f9a1750ed68ca9e3cc9cd8  backend/src/services/early-exit-policy-management.service.ts
cc8abcdc904ccbc7cb186e985ce782dc5a6274b3b81e17776add2278a7753997  backend/src/services/early-exit-read.service.ts
de424d7b889f23bb62c24db606c84bbb2d014e0f1693a3ae6be27c259d58e622  backend/src/services/early-exit-write.service.ts
0ffddf688f1320d7e54103d40b7dc724c3f83d05cc147243165d127e40a42e51  backend/tests/early-exit-policy-management.security.test.ts
897f3e3cfbb42e63f09da41417f57680e51975d1325033d79cb78ad741917c4f  backend/tests/early-exit.security.test.ts
6e20a87b5dcb7ccc4138cb19d197be65b3df28bccafb509fe35dbc132c8c60b5  src/components/earlyExit/EarlyExitPresentation.tsx
04423b02fb79cfcd0f37d2b96d61927b6b45fbdc76d834e6ae31771c542ce711  src/navigation/SuperAdminNavigator.tsx
bebaa9473fd8fb375f2029a05eaf47380148ff82964b8cbf75fbc084de2f3855  src/screens/principal/PrincipalEarlyExitReviewScreen.tsx
896a97ac925861c1030b8c4885807e8adabec24a0e7b0ff18ed38421da503e9c  src/screens/superAdmin/EarlyExitPolicyManagementScreen.tsx
8c1dda6a27102b2dd138443b0ff62288665f65b8b7295f6e072bc2a2fe70bc64  src/screens/superAdmin/SuperAdminDashboardScreen.tsx
28157ae5c6cb4b8ea6c590f760d2f481c95789eba34615e9992bc1dc7a08104e  src/services/admin/earlyExitPolicyService.ts
de14e96f53f1c8cd4fc7a4327fc31c6f5711ebd3a0b9fd156ea8b639aeda7995  src/services/parent/earlyExitService.ts
0b228f079ab3c558deccedab326818f88d587a599164688d8d9571b12b10a21f  src/services/principal/earlyExitReviewService.ts
```

## Remaining deployment and acceptance limits

- Protected deployment configuration for action-specific policy management authority and genuine Branch/revision/digest-bound school approval records is required before policy approval/activation can succeed.
- No school-specific departure criteria were created. Policy approval supports only administrative Early Exit decisions.
- Device-level Android acceptance was not performed. Existing production storage, scanner, retention, evidence retrieval, school authority provisioning and all separate operational student-release controls remain their own deployment/release gates.
- No configured development database was modified; runtime tests used isolated replica-set databases.

## Final Git state

Branch remains `feature/g4e-early-exit-policy-management`. All changes are unstaged; the index is empty. No commit, push, merge, branch switch or stash operation was performed. The B2-6B stash remains preserved.
