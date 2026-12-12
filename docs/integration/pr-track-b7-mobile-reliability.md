# TRACK-B7 — Localization, Accessibility and Mobile Reliability

## Checkpoint

- Baseline branch: `feature/track-b7-mobile-reliability`
- Baseline HEAD: `6a193d25596acfdbb2b774b21d4e0b086a3a9b5c`
- Current HEAD remains the baseline; changes are local and unstaged.
- Scope is Android React Native CLI. No backend source, dependency manifest, lockfile or native configuration was changed.
- HIRA reference: *HIRA School Mobile App specification*, pages 2, 7, 32, 50 and 70.

## Implemented

- Added typed English and Urdu common strings and an app-wide localization context. English remains the fallback. Login, shared settings, common role workspace/navigation labels, loading and retry messages use the shared catalog where integrated.
- Added a language settings screen and Settings entry points for Parent, Student, Teacher, Principal, Super Admin, Finance and Counselor navigation/workspaces. Existing Teacher preferences remain the only existing notification-preference surface reused; no replacement notification API or settings backend was invented. Gate Staff currently has no settings navigator entry.
- Language preference persists only the selected language in an app-private file through the already installed `react-native-blob-util`. It contains no account, child, school or session data. Invalid or missing preferences fall back to English. Urdu requests native RTL layout; Android applies the layout direction after the user closes and reopens the app, as the settings screen explains.
- Shared buttons and dashboard loading/retry controls have accessible labels/roles, minimum 48 dp targets, and font scaling enabled. Retry remains an explicit user action and reports failure rather than synthesizing success. Android system text scaling is honored; no separate in-app font-size setting was added.
- Existing authenticated session and role contexts remain authoritative. No protected records, evidence, credentials or offline content are persisted by these changes.

## Scope limits and findings

- This is a shared-surface localization foundation, not complete localization. Many role-specific and deep workflow screens still contain English-only labels and messages; a screen-by-screen EN/UR pass remains required. Urdu RTL behavior has not been validated on a device.
- No canonical contact-correction API was found for general account contact details, so no edit-contact action was added. Existing notification settings are not generalized to roles that lack a supported preference contract.
- Persistent offline learning resources remain disabled; the existing B2-F4 attendance and offline requirements remain in the deferred register.
- No B7 backend/API contract changed. The local MongoDB service was stopped and API port 5000 was unreachable. Existing backend startup recovery documentation records two legacy Student rows lacking `userId`, causing the required unique `students.userId_1` index initialization to fail closed. This task did not access or modify the configured database, repair identities, or claim backend startup/API connectivity.
- ADB reported no connected device. No installation, launch, authenticated live API session, physical-device accessibility/RTL test, screenshot or device acceptance was performed. iOS is outside this Android milestone.
- Production API configuration, protected evidence providers, scanner and retention provisioning remain deployment gates; the emulator origin used for bundling is development-only and was supplied to one process, not persisted.

## Validation

- Focused mobile regression command: `npx jest __tests__/localization-catalog.test.ts __tests__/mobile-preferences.test.ts __tests__/localization-settings.test.tsx __tests__/parent-workspace.test.tsx __tests__/student-workspace.test.tsx __tests__/auth-session.test.tsx __tests__/teacher-navigation.test.tsx --runInBand --no-cache --testTimeout=20000` — **7 suites, 41 tests passed, 0 failed, exit 0**. This includes the new localization/preferences/settings tests and relevant Parent, Student, Teacher navigation/workspace and session regressions.
- Root TypeScript: `npx tsc --noEmit --pretty false` — **exit 2, 74 diagnostics**. None refers to the changed B7 source or test paths. This is not a project-wide TypeScript pass; the inherited diagnostics remain outstanding.
- Strict scoped ESLint: PowerShell `$files = @((git diff --name-only --diff-filter=ACMRT) + (git ls-files --others --exclude-standard)) | Where-Object { $_ -match '\.(ts|tsx)$' }; npx eslint --max-warnings=0 $files` — **exit 0**.
- Android debug native build: from `android`, `gradlew.bat assembleDebug --no-daemon` — **BUILD SUCCESSFUL, exit 0**, debug variant. This confirms compilation/package assembly, not installation or device execution. Existing dependency/Gradle deprecation warnings remain.
- Android development Metro bundle: PowerShell process-scoped `$env:SCHOOL_APP_DEV_API_ORIGIN='http://10.0.2.2:5000'; npx react-native bundle --platform android --dev true --entry-file index.js --bundle-output "$env:TEMP\b7-android-index-final.bundle" --assets-dest "$env:TEMP\b7-android-assets-final"` — **bundle completed and copied 24 assets, exit 0**. The emulator API origin was process-scoped for bundling only; no release origin was added.
- `git diff --check` and trailing-whitespace/conflict-marker checks across tracked and untracked changed files — **pass**.

## Changed-file inventory

Exactly 29 paths are changed or added:

```text
App.tsx
__tests__/localization-catalog.test.ts
__tests__/localization-settings.test.tsx
__tests__/mobile-preferences.test.ts
__tests__/parent-workspace.test.tsx
__tests__/student-workspace.test.tsx
__tests__/teacher-navigation.test.tsx
docs/integration/deferred-work-register.md
docs/integration/pr-track-b7-mobile-reliability.md
src/components/hiraDashboard/Button.tsx
src/components/hiraDashboard/DashboardShell.tsx
src/components/settings/LanguageSettingsScreen.tsx
src/components/settings/SettingsHeaderButton.tsx
src/context/LocalizationContext.tsx
src/localization/catalog.ts
src/navigation/CounselorNavigator.tsx
src/navigation/FinanceNavigator.tsx
src/navigation/ParentNavigator.tsx
src/navigation/PrincipalNavigator.tsx
src/navigation/StudentNavigator.tsx
src/navigation/SuperAdminNavigator.tsx
src/navigation/TeacherNavigator.tsx
src/screens/auth/LoginScreen.tsx
src/screens/parent/ParentWorkspaceScreen.tsx
src/screens/principal/PrincipalWorkspaceScreen.tsx
src/screens/student/StudentWorkspaceScreen.tsx
src/screens/superAdmin/SuperAdminSettingsScreen.tsx
src/screens/teacher/TeacherWorkspaceScreen.tsx
src/services/preferences/mobilePreferences.ts
```

## Git state and acceptance

The feature branch and baseline HEAD are unchanged. The 29 paths above are unstaged; the index is empty. No commit, push, merge, branch switch, configured database mutation or stash operation was performed.

**PARTIAL — shared localization/accessibility scope is implemented and focused code validation passes; complete workflow translation, Android device acceptance, live API connectivity and backend startup remain unverified or blocked.**
