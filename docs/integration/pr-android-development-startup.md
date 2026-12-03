# Permanent Android Development Startup Fix

## Baseline and root cause

- Repository: `Hashir-dev95/SchoolManagementSystem` (`origin` points to `https://github.com/Hashir-dev95/SchoolManagementSystem.git`).
- Branch: `feature/g4e-2b2-6b-android-device-acceptance`.
- HEAD: `0a1bc575749f050616a27ba7c69d7bb2322d2d9f`.
- The pre-existing Parent redesign and B2-6B paths were preserved; no stage, commit, push, merge, reset, cleanup, or branch switch occurred.
- React Native CLI is 0.86.2. Root `android` had called `react-native run-android` directly, and the integrated Android application ID is `com.schoolmanagementsystem`.

The confirmed launch failure came from the in-progress B2-6B edit in `android/app/build.gradle`: it applied `.g4e2b2_6b_test` to the **debug build type**, so every debug APK installed as `com.schoolmanagementsystem.g4e2b2_6b_test`. The normal React Native launch path still resolved/started `com.schoolmanagementsystem/.MainActivity`; Android returned “Activity class … does not exist.” This is consistent with the observed error after the Gradle build succeeded. Separately, the old root command did not establish `SCHOOL_APP_DEV_API_ORIGIN`, while the accepted API-origin policy intentionally rejects missing development origin configuration during Metro transformation.

The Codex diagnostic shell also had an empty `HOME`, causing direct `adb devices -l` to fail with `Cannot mkdir '\.android': Permission denied`. The startup wrapper supplies both `HOME` and `ANDROID_USER_HOME` for child Android tools from the current Windows user profile (or `os.homedir()`), without changing global OS settings. The sandboxed ADB probe still failed with that same permission error; the Lead Engineer's earlier normal-CMD ADB connection remains historical device evidence, and this cycle did not claim a fresh device enumeration.

## Permanent correction

- `yarn android` and `npm run android` now invoke the same repository script, `scripts/android.js`.
- Normal development selects build mode `debug`, package `com.schoolmanagementsystem`, prefers Metro port 8081, and chooses a valid development API origin. A connected device uses `http://127.0.0.1:5000` and gets an ADB reverse mapping for port 5000; with no connected device the standard emulator bridge `http://10.0.2.2:5000` is used.
- Metro advertises its effective development API origin through a small development-only config endpoint. The launcher reuses Metro only when that origin matches. If a lower candidate port is occupied by a stale or unknown Metro server, it selects the next port automatically instead of silently using the wrong API configuration.
- A deliberate valid non-test `SCHOOL_APP_DEV_API_ORIGIN` override remains available. The known isolated origin `http://127.0.0.1:4100` is rejected in normal mode to prevent accidental use of the B2-6B harness.
- `android/app/build.gradle` restores the ordinary unsuffixed `debug` application ID and adds a separate `acceptance` build type. Only acceptance uses the `.g4e2b2_6b_test` suffix.
- `yarn android:acceptance` / `npm run android:acceptance` explicitly select the isolated package, prefer Metro port 8083, and force test API port 4100. It requires an authorized connected Android device and applies ADB reverse for the isolated backend port. It never starts or configures a backend or database.
- The existing `backend/.env` and backend startup arrangement remain separate. The Android wrapper does not start MongoDB or the backend.
- Release API-origin validation, Babel/Metro API-origin policy, Android native networking settings, dependencies, and authentication behavior were not changed.

## Developer commands

Start the configured development backend in its own terminal if it is not already running:

```cmd
cd backend
npm run dev
```

Then, from the repository root, run either:

```cmd
yarn android
```

or

```cmd
npm run android
```

For the isolated B2-6B harness only, start its isolated backend and use `yarn android:acceptance` (or `npm run android:acceptance`). Do not use ordinary development credentials or databases in the acceptance harness. The normal and acceptance app packages have separate Android application data.

## Validation

| Check | Command | Result |
|---|---|---|
| Startup/API origin regressions | `yarn jest __tests__/android-startup.test.ts __tests__/api-origin-policy.test.ts --runInBand` | PASS — 2 suites, 75 tests, exit 0. |
| Parent workflow regressions | `yarn jest __tests__/parent-workspace.test.tsx __tests__/custody-record-screens.test.tsx __tests__/parent-pickup-persons.test.tsx __tests__/parent-leave-applications.test.tsx __tests__/parent-early-exit.test.tsx --runInBand` | PASS — 5 suites, 150 tests, exit 0. |
| Scoped strict ESLint | `yarn eslint scripts/android.js config/metro-dev-config-middleware.js __tests__/android-startup.test.ts metro.config.js --max-warnings 0` | PASS — exit 0. |
| JavaScript syntax | `node --check scripts/android.js`; `node --check config/metro-dev-config-middleware.js`; `node --check metro.config.js` | PASS — exit 0 for each. |
| React Native config/autolinking | `yarn react-native config` | PASS — exit 0; document picker, blob-util, and permissions modules are present. |
| Android variants | From `android`: `./gradlew :app:assembleDebug :app:assembleAcceptance --offline --no-daemon` (Windows invocation: `gradlew.bat`) | PASS — `BUILD SUCCESSFUL`, exit 0. Generated metadata confirms `debug` is `com.schoolmanagementsystem`, `acceptance` is `com.schoolmanagementsystem.g4e2b2_6b_test`; both merged debug manifests have the existing cleartext-enabled debug value. Release build type and manifest policy were not changed; React Native Gradle plugin still sets release cleartext to `false`. |
| Script selection | `npm pkg get scripts.android scripts.android:acceptance` | PASS — both resolve to `node scripts/android.js`, with acceptance opt-in argument only. Jest also asserts the package script definitions and selected app IDs/ports. |
| Repository TypeScript | `yarn tsc --noEmit --pretty false` | Exit 2 with 102 repository errors, same pre-existing count; zero errors in startup files. No whole-repository TypeScript pass is claimed. |
| Whitespace | `git diff --check`; explicit trailing-whitespace check for three reports | PASS — exit 0; zero report lines have trailing whitespace. Git emitted only LF-to-CRLF warnings. |
| ADB enumeration | `adb devices -l` with user-profile `HOME` and `ANDROID_USER_HOME` set for the command | NOT VERIFIED in this sandbox — Android platform-tools returned `Cannot mkdir '\.android': Permission denied`; no global environment or OS security settings were changed. The launcher normalizes these variables for its child tools. |

Validation is build/configuration-only: the application was **not installed or launched** as required. The earlier physical-device workflow remains incomplete; this fix does not change that result.

## Changed files

The worktree has 24 changed paths, combining this startup correction with the preserved Parent redesign and B2-6B work. Only 7 paths are new for this startup fix; all earlier user work remains intact. The exact inventory is:

1. `README.md`
2. `__tests__/android-startup.test.ts`
3. `__tests__/custody-record-screens.test.tsx`
4. `__tests__/parent-leave-applications.test.tsx`
5. `__tests__/parent-workspace.test.tsx`
6. `android/app/build.gradle`
7. `backend/tests/custody-record-http.integration.test.ts`
8. `config/metro-dev-config-middleware.js`
9. `docs/integration/pr-android-development-startup.md`
10. `docs/integration/pr-g4e2b2-6b-android-device-acceptance.md`
11. `docs/integration/pr-g4e2b2-6b-parent-ui-ux-redesign.md`
12. `metro.config.js`
13. `package.json`
14. `scripts/android.js`
15. `src/components/custody/ParentEvidencePanel.tsx`
16. `src/components/parent/ParentUI.tsx`
17. `src/navigation/ParentNavigator.tsx`
18. `src/screens/parent/ParentCollectorRecordsScreen.tsx`
19. `src/screens/parent/ParentCustodyRecordsScreen.tsx`
20. `src/screens/parent/ParentEarlyExitRequestsScreen.tsx`
21. `src/screens/parent/ParentLeaveApplicationsScreen.tsx`
22. `src/screens/parent/ParentPickupPersonsScreen.tsx`
23. `src/screens/parent/ParentWorkspaceScreen.tsx`
24. `src/screens/principal/PrincipalCustodyRecordsScreen.tsx`

Branch and HEAD remain the baseline listed above. The index is empty; all paths remain unstaged. No commit, push, merge, reset, clean, or branch switch occurred. No app installation or launch was performed.
