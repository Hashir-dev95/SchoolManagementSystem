# Phase G — verifier grant administration

## Baseline and scope

- Base: `integration/team-merge` at `b98fe52350f8c4896082376c2d9f30aaedb0adb9`, synchronized with `origin/integration/team-merge` when the branch was created. The integrated lifecycle commit `d7ea537e` is an ancestor.
- Working branch: `feature/g4e-verifier-grant-administration`. The deferred B2-6B stash remains untouched. All changes remain unstaged and uncommitted.
- This slice exposes the existing grant lifecycle to explicitly configured Super Admin managers. It adds no positive operational verification or release authority.

## Backend contract and authority

`backend/src/app.ts:89` mounts `/api/admin/verifier-grants`. The route module applies the existing bearer authentication and `super_admin` role middleware, validates exact request keys and identifiers, returns no-store responses, and sanitizes errors. Routes are:

| Method and path | Request | Response and canonical owner |
| --- | --- | --- |
| `GET /capabilities` | No query | Active authorized Branches, categories, actions, maximum validity. Uses current session, actor and Branch checks. |
| `GET /eligible-principals` | `branchId`, `scope`, optional `limit` (1–50), `beforeId` | Active Principals in the selected Branch, under `issue` authority. |
| `GET /` | Same selection and cursor | Whitelisted grant summary rows under `read` authority. |
| `GET /:grantId` | `branchId`, `scope` | Authorized grant detail and history under `read` authority. |
| `POST /` | `branchId`, `scope`, `targetUserId`, `requestedDays` | Canonical issue operation; 201 on success. |
| `POST /:grantId/revoke` | `branchId`, `scope`, `expectedRevision`, `reason` | Canonical revisioned revoke operation. |

The explicit manager configuration is parsed fail closed in `backend/src/services/custody-verifier-grant-management.service.ts:39`. Its `authorized` check at line 69 rechecks JWT claims, persisted active Super Admin, session, active Branch and category action. Issue and revoke retain the service's transaction, conflict and audit history rules. Capabilities skip inactive configured Branches; the HTTP regression proves that a later active authorized Branch is still reachable. No route accepts issuer, audit event, revision, timestamp or operational flags from the client. The existing deny-only evaluator remains unchanged.

`backend/src/server.ts:85` already initializes the verifier grant indexes through `ensureCustodyVerifierIndexes` before the server listens. No startup or database migration change was needed. The configured development database was not touched.

HTTP errors: 400 invalid request, 401 invalid session, 403 role or configured authority denial, 404 concealed or unavailable resource, 409 duplicate or revision conflict, sanitized 500 for unexpected errors. A list or detail response contains only authorized grant fields and a Principal display name; capabilities do not expose raw manager configuration.

## Mobile integration

`src/services/admin/verifierGrantService.ts` is the typed boundary over the existing authenticated API client. `src/navigation/SuperAdminNavigator.tsx` registers the route, and the existing Administration tab shows its entry only after successful capability discovery. `VerifierManagementScreen.tsx` provides Branch/category selection, cursor paging, eligible Principal selection, bounded validity input, issuance review and confirmation, grant status/detail/history, revisioned revoke reason and confirmation, refresh and safe error states. A grant is labelled as administrative; the UI explicitly says it does not authorize pickup or student release.

The canonical issue contract has no client-supplied justification field; the server records its fixed issuance event. The UI therefore does not invent an unsupported field. Revocation uses the required 10–500 character reason. The screen fences stale capability, list, detail and mutation responses on actor, token, focus and scope changes. Current 401/403/404 clears protected screen data; 409 conceals stale detail and prompts a fresh list. A mutation confirmation created in an earlier scope cannot run after a scope change. Backend checks remain the authority; dashboard visibility is only navigation convenience.

## Exact changed files

1. `backend/src/app.ts`
2. `backend/src/routes/verifier-grant.routes.ts`
3. `backend/src/services/custody-verifier-grant-management.service.ts`
4. `backend/tests/verifier-grant-http.security.test.ts`
5. `src/services/admin/verifierGrantService.ts`
6. `src/navigation/SuperAdminNavigator.tsx`
7. `src/screens/superAdmin/SuperAdminDashboardScreen.tsx`
8. `src/screens/superAdmin/VerifierManagementScreen.tsx`
9. `__tests__/verifier-grant-service.test.ts`
10. `__tests__/verifier-management-screen.test.tsx`
11. `__tests__/teacher-provisioning.test.tsx`
12. `docs/integration/pr-g4e-verifier-grant-administration.md`

## Fresh validation

| Working directory | Command | Result |
| --- | --- | --- |
| `backend` | `node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests\verifier-grant-http.security.test.ts tests\custody-verifier-grant-management.security.test.ts tests\custody-policy-foundation.test.ts` | Exit 0; 46 passed, 0 failed/skipped. Isolated MongoDB replica-set HTTP and lifecycle/foundation regressions. |
| Repository root | `node_modules\.bin\jest.cmd --runInBand __tests__/verifier-grant-service.test.ts __tests__/verifier-management-screen.test.tsx __tests__/teacher-provisioning.test.tsx __tests__/academic-setup-navigation.test.tsx` | Exit 0; 33 passed, 0 failed. |
| `backend` | `node_modules\.bin\tsc.cmd --noEmit -p tsconfig.json` | Exit 0. |
| `backend` | `node_modules\.bin\tsc.cmd --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --esModuleInterop --skipLibCheck --types node --ignoreConfig tests/verifier-grant-http.security.test.ts` | Exit 0. |
| Repository root | `node_modules\.bin\tsc.cmd --noEmit --allowJs --target ES2022 --module ESNext --moduleResolution Bundler --jsx react-native --strict --esModuleInterop --skipLibCheck --types jest,react-native src/services/admin/verifierGrantService.ts src/screens/superAdmin/VerifierManagementScreen.tsx src/navigation/SuperAdminNavigator.tsx src/screens/superAdmin/SuperAdminDashboardScreen.tsx __tests__/verifier-grant-service.test.ts __tests__/verifier-management-screen.test.tsx __tests__/teacher-provisioning.test.tsx` | Exit 0. |
| Repository root | `node_modules\.bin\eslint.cmd --max-warnings 0` followed by the changed mobile source/tests and backend service/route/test paths | Exit 0; no warnings. |
| Repository root | `node_modules\.bin\tsc.cmd --noEmit --pretty false` | Exit 2; 96 root diagnostics, zero diagnostics referencing changed paths. This does not establish a full root TypeScript pass. |
| Repository root | `SCHOOL_APP_DEV_API_ORIGIN=http://127.0.0.1:3000` with `node_modules\.bin\react-native.cmd bundle --platform android --dev true --entry-file index.js --bundle-output %TEMP%\verifier-grant-android.bundle` | Exit 0; Android development JavaScript bundle generated. Initial run without the required development origin failed closed as designed. |

The sandboxed backend test runner initially failed at Node startup with `uv_os_get_passwd returned ENOMEM`; the same suite then ran successfully through supported elevated execution. No runtime test result was inferred from the startup failure.

## SHA-256 source fingerprints

These are the final validated implementation/test files; the report is intentionally excluded.

| Path | SHA-256 |
| --- | --- |
| `__tests__/teacher-provisioning.test.tsx` | `4e68f16ec1006d10b87c97881d0d63740b3b036408bc38b1f6264e6fc3a0cb31` |
| `__tests__/verifier-grant-service.test.ts` | `c7c998d0e97371350522f2ada99ebe8657f47c2203aa27aee2f74c6c06350b48` |
| `__tests__/verifier-management-screen.test.tsx` | `8ce901e5cb71e6bac27f7d7446da33bd641f20caa025d56741a5a332f6bdc943` |
| `backend/src/app.ts` | `487b4be51e109f4225c7b7d2cbd525cc5f150a4d2f4fad36a4bf2822008275b3` |
| `backend/src/routes/verifier-grant.routes.ts` | `8bdd481425af2f3aa1272592c1f70140cfcd8beb6b55c3d0fa7a34fd7e789016` |
| `backend/src/services/custody-verifier-grant-management.service.ts` | `654e8258076f47017b7e1940009487e78adadc3f93e5476a4468b73f2bea4de6` |
| `backend/tests/verifier-grant-http.security.test.ts` | `6405fb2924bac3182604a1e857b8b96312a917d7bc6426c519ca4d46cc00685b` |
| `src/navigation/SuperAdminNavigator.tsx` | `66db6e8e25d1c2249323379e04c46dbec80bc37695ec9eb5965810b155d7e77e` |
| `src/screens/superAdmin/SuperAdminDashboardScreen.tsx` | `57cfcf95eb30d82ef1835f17f8de62eda19154624c6018a3a32c612cd14b9643` |
| `src/screens/superAdmin/VerifierManagementScreen.tsx` | `77513df86e64cfb7f13127a8b3eb4e0236d788ca5765d528ba9c2b0faa1d19bb` |
| `src/services/admin/verifierGrantService.ts` | `2e4f5809fe0e09c78991feaee4f225dd9d7bd5b5447135bf50ec2f0e3c0331cb` |

## Production and operational limits

Deployment must explicitly configure `CUSTODY_VERIFIER_GRANT_MANAGEMENT_JSON` with manager/Branch/category actions and, if needed, `CUSTODY_VERIFIER_GRANT_MAX_DAYS` at 1–90. Missing or malformed configuration denies management. Production API transport still requires a separately configured HTTPS origin. This work does not enable custody or collector verification, Pickup/Early Exit approval, Gate checkout, QR/OTP, or physical release. Production storage, scanner, retention, and authenticated reviewer evidence retrieval remain separate prerequisites. Android device acceptance is deferred; this slice performed only a development JavaScript bundle, not a native build or device test. iOS was not tested.
