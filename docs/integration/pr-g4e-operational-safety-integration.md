# Phase G — Operational Safety Integration

## Git baseline

- Repository: `D:\SchoolManagementSystem`
- Branch: `integration/team-merge`
- Local and `origin/integration/team-merge` HEAD at assessment: `648b0d553d84025b295546277e0584c9ea590262`
- Worktree and index were clean before this focused UI correction.
- Student custody verification, Collector identity verification, and the custody policy management merge are present in the integration ancestry.
- Deferred B2-6B stash `b4a9849fe7f547c9a1531a6bcb4c3ea90b6cb1ae` remains present and unapplied.
- No branch switch, stage, commit, push, merge, configured database change, or stash operation was performed.

## Requirement coverage and existing functionality

The implementation reuses the integrated canonical services and screens:

- Student custody and Collector identity verification, policy lifecycle, verifier grants, and protected evidence remain in the existing Principal custody record workflow. Formal outcomes are human decisions and do not establish legal custody or release permission.
- Parent Pickup Persons, Early Exit requests, leave requests, and Student custody/collector record screens already use the verified-child or proposal scope and show their administrative lifecycle states.
- Principal safety alerts already provide Branch-scoped alert status, severity, assignment, created/updated times, and authorized detail/history. Those timestamps are alert timestamps, not proof of a Student's physical location.
- Gate Staff currently receives only its safe account screen. The API exposes exact assignment metadata with `operationalActions: []`; Gate task, checkout, QR/OTP, and Student release actions remain unavailable.

This correction makes the existing boundary clearer in the UI:

- Pickup copy now explains that formal Collector and Student custody review records are separate and their outcomes are not shown in the Parent proposal view. It explicitly says operational pickup is inactive and the proposal is not a gate pass.
- Parent pickup now distinguishes current-enrollment `unknown` custody from `hold`; both keep operational pickup unavailable.
- Parent and Principal Early Exit copy states that request review does not create release authority. The Principal action label identifies the missing Early Exit policy specifically, rather than implying that activating the separate custody policy enables Early Exit approval.
- Gate Staff copy states that a Gate account does not authorize Student release and that Gate tasks/release remain unavailable.

## Confirmed limitations and policy dependencies

- **Formal outcome visibility for Parents — requires a product/privacy decision.** Student and Collector verification read APIs are Principal-scoped. Parent screens do not receive those decision outcomes. No Parent disclosure rule was found in the reviewed integration contracts, so this change does not add one.
- **Early Exit operational approval — unavailable.** The canonical decision service continues to reject approval pending an independently approved Early Exit policy. Custody policy activation and formal custody verification do not satisfy that separate requirement.
- **Physical Gate events and last-confirmed Student event — NOT FOUND.** `gateFoundation` contains Gate, assignment, custody-state, and administrative-operation records; it has no physical entry/exit event contract. The Gate assignment DTO exposes metadata only. No Student location is inferred from approval, verification, attendance, or timetable data.
- **Custody/Collector notifications and escalation — NOT FOUND.** The current safety alert UI is available, but the reviewed notification/safety services do not produce events for custody verification or collector identity decisions. Trigger, recipient, Branch scope, privacy, and escalation policy need approval before adding those producers.
- **HIRA feature PDF.** Existing integration audits document the relevant PDF pages as 10, 51, 56, and 72 and their requirements (scoped review, verified child scope, separate school pickup verification, and physical Gate confirmation). This cycle relied on those already-reviewed mappings; a fresh PDF text extraction was unavailable (`pdftotext` was not installed and the Python launcher could not start).
- Production private evidence storage, real malware scanning, retention configuration, production API transport, and comprehensive Android device acceptance remain separate deployment/acceptance gates.

## Validation

| Check | Command / environment | Result |
|---|---|---|
| Focused mobile regressions | Repository root: `node_modules\\.bin\\jest.cmd --runInBand __tests__/parent-pickup-persons.test.tsx __tests__/parent-early-exit.test.tsx __tests__/principal-early-exit.test.tsx __tests__/gate-foundation.test.tsx` | Exit 0; 4 suites, 109 passed, 0 failed. |
| Backend custody/pickup/Gate regressions | `backend`: `node_modules\\.bin\\tsx.cmd --test --test-concurrency=2 tests\\pickup-authorization.security.test.ts tests\\early-exit.security.test.ts tests\\gate-foundation.security.test.ts` | Exit 0; 154 passed, 0 failed, 0 skipped. Isolated test databases; configured development database not used. |
| Mobile scoped TypeScript | Repository root: `node_modules\\.bin\\tsc.cmd --noEmit --jsx react-jsx --target ES2022 --module ESNext --moduleResolution bundler --types jest --strict --skipLibCheck --esModuleInterop --allowSyntheticDefaultImports --allowJs --checkJs false src/components/pickup/PickupPresentation.tsx src/components/earlyExit/EarlyExitPresentation.tsx src/screens/gate/GateFoundationScreen.tsx src/screens/principal/PrincipalEarlyExitReviewScreen.tsx __tests__/parent-pickup-persons.test.tsx __tests__/parent-early-exit.test.tsx __tests__/principal-early-exit.test.tsx __tests__/gate-foundation.test.tsx` | Exit 0. |
| Backend TypeScript | `backend`: `node_modules\\.bin\\tsc.cmd --noEmit --pretty false -p tsconfig.json` | Exit 0. |
| Strict scoped ESLint | Repository root: `node_modules\\.bin\\eslint.cmd --max-warnings 0` followed by the eight changed `.tsx` files | Exit 0; no warnings. |
| Android JavaScript bundle | Repository root; process-only `SCHOOL_APP_DEV_API_ORIGIN=http://127.0.0.1:5000`; `node_modules\\.bin\\react-native.cmd bundle --platform android --dev true --entry-file index.js --bundle-output %TEMP%\\g4e-operational-safety.android.bundle --reset-cache` | Exit 0; bundle emitted to temporary storage. This is not a native build or device test. |
| Git whitespace | `git diff --check` plus explicit report trailing-whitespace/final-newline check | Exit 0. |

## Changed files

1. `src/components/pickup/PickupPresentation.tsx`
2. `src/components/earlyExit/EarlyExitPresentation.tsx`
3. `src/screens/gate/GateFoundationScreen.tsx`
4. `src/screens/principal/PrincipalEarlyExitReviewScreen.tsx`
5. `__tests__/parent-pickup-persons.test.tsx`
6. `__tests__/parent-early-exit.test.tsx`
7. `__tests__/principal-early-exit.test.tsx`
8. `__tests__/gate-foundation.test.tsx`
9. `docs/integration/pr-g4e-operational-safety-integration.md`

No backend source, route, model, permission, notification producer, database configuration, or operational custody/release behavior changed. These UI edits are limited in scope, so no feature branch was created.

## Git status and verdict

Changes are unstaged and uncommitted on `integration/team-merge`; the index remains empty. No push or merge occurred. The stash remains unchanged.

The confirmed presentation gaps are corrected and focused validation passes. Product decisions and contracts for Parent visibility of formal outcomes, custody/Collector notification routing, and physical Gate event records remain unresolved; Early Exit approval and physical release remain disabled.

**PARTIAL — SPECIFIC REQUIREMENTS REMAIN**
