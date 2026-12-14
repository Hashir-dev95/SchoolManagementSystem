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

## TRACK-B7 localization and reliability follow-up — 2026-12-13

### Implementation delivered on this branch

- Extended the existing typed English/Urdu catalog with **404 exact-match static workflow labels**. Catalog-backed copy is applied across Super Admin, Principal, Teacher, Student, Parent, Finance, Counselor and Gate Staff screens, including selected navigation titles, forms, actions, status/error copy and retry labels. Matching normalizes whitespace; unknown strings fall back unchanged. Dynamic school/student/user content, identifiers, request payloads, backend enums and authorization identifiers are not translated or rewritten. This is broad role-workflow coverage, not a claim that every visible string on every screen has been translated.
- Added shared `LocalizedText` and `LocalizedTextInput` wrappers, plus opt-in static title translation for the existing Button and SectionCard components. Existing localization preference persistence and Settings UI remain canonical.
- Added a typed Gate Staff navigator that registers only Gate Foundation and shared Settings. AppNavigator routes Gate Staff through it. It uses the existing hook-free Settings header pattern; no Gate release, pickup or transport capability was added.
- Extended shared accessibility behavior with accessible labels/roles, existing 48 dp button touch targets, system font scaling, explicit retry feedback and localized Gate form/status copy. Urdu layout direction remains restart-to-apply. No new notification/contact preference API or persistence was invented.
- Updated the Principal navigator inventory assertion to include the already registered Settings and Student Services routes. Also corrected three stale test expectations/fixtures: the existing Parent Early Exit safety banner copy, Teacher “Sign out” button copy, and missing fail-closed capability-service mocks in the Teacher provisioning fixture. Authorization behavior was not relaxed.

### Validation evidence

- Focused mobile/navigation/workspace/accessibility regression selection: **40 suites, 658 tests passed, 0 failed**, Jest exit 0. This includes the complete focused Principal suite, Gate navigation, localization/catalog, and the affected Parent, Teacher and Finance regressions. Subsequent source edits only removed extra blank lines at EOF; test behavior did not change.
- `npx tsc --noEmit --pretty false`: exit 2 with **74 diagnostics** across the project; a path comparison found **0 diagnostics in the changed files**. This is not a project-wide TypeScript pass, and the diagnostic count alone does not establish that every item is inherited.
- Strict scoped ESLint over all changed/untracked `.ts` and `.tsx` files with `--max-warnings=0`: exit 0.
- `git diff --check`: exit 0 after removing four extra blank lines at EOF. The tracked and untracked scan found no remaining trailing whitespace or conflict markers.
- Existing isolated development runtime was already running; this task did not start a new backend or modify a database. Read-only checks confirmed the configured process had established MongoDB connections on the isolated local port 27018, backend port 5000 was previously verified, Metro status returned HTTP 200, and the current bundle request returned HTTP 200 (7,919,621 bytes). ADB showed one authorized Android 13 device (serial omitted) and reverse mappings for 5000 and 8081. The React Native app process was present after bundle reload. These checks establish bundle delivery and connectivity setup, not manual confirmation that every translated screen rendered correctly.
- `backend/.env` remains ignored by Git. No environment file, credentials, logs, database files, dependency manifest, lockfile, native configuration or Atlas data was added or changed.

### Physical-device evidence and limitations

The previously accepted Teacher, Student, Principal and Super Admin smoke flows remain valid historical evidence. For this follow-up, the connected device received the current Metro bundle, but **manual review of newly translated role workflows and Urdu RTL/LTR layout is pending engineer confirmation**. Do not count the bundle response or prior smoke as RTL acceptance. Parent and Finance device flows remain unverified due to account/relationship provisioning; Counselor and Gate Staff authenticated device flows remain unverified. No screenshot or physical-device translation result is claimed here.

### Remaining B7 requirements

- Complete a screen-by-screen translation review for remaining English strings and verify Urdu RTL/LTR layout and accessibility on the physical device, including keyboard, screen-reader and text-scaling behavior.
- Obtain supported synthetic Parent/Finance provisioning and complete their authenticated device workflows; verify Counselor and Gate Staff device access when accounts and applicable authority exist.
- Keep offline resource caching and attendance synchronization disabled pending approved privacy, content-rights, expiry, revocation, key-management and synchronization policy.
- Keep configured Atlas Student identity/index recovery blocked until the data owner establishes authoritative mappings, the DBA prepares a backup and reviewed manifest, a read-only dry run succeeds, and the Lead Engineer explicitly approves any apply.
- Resolve the project’s 74 TypeScript diagnostics through separate reviewed work; this follow-up added none in changed paths.
- Production evidence storage/scanning/retention and physical Android acceptance remain separate readiness gates. No Web, Desktop, AI, automation, iOS, Guardian Consent or operational Gate capability was introduced.

### Final source inventory and Git state

The current follow-up has 101 changed or added paths, including this report and the deferred-work register. The index is empty. The branch is `feature/track-b7-localization-completion` at baseline `a4341a7b262d55fb39b017fff82817969083f13e`; no commit, push, merge, branch switch, stash operation or configured-database mutation occurred.

```text
__tests__/finance-workspace.test.tsx
__tests__/gate-staff-navigation.test.tsx
__tests__/localization-catalog.test.ts
__tests__/parent-early-exit.test.tsx
__tests__/principal-approval-context.test.tsx
__tests__/teacher-navigation.test.tsx
__tests__/teacher-provisioning.test.tsx
__tests__/teacher-screens.test.tsx
docs/integration/deferred-work-register.md
docs/integration/pr-track-b7-mobile-reliability.md
src/components/hiraDashboard/Button.tsx
src/components/hiraDashboard/SectionCard.tsx
src/components/localization/LocalizedText.tsx
src/components/localization/LocalizedTextInput.tsx
src/localization/catalog.ts
src/navigation/AppNavigator.tsx
src/navigation/CounselorNavigator.tsx
src/navigation/GateStaffNavigator.tsx
src/navigation/ParentNavigator.tsx
src/navigation/PrincipalNavigator.tsx
src/navigation/StudentNavigator.tsx
src/navigation/SuperAdminNavigator.tsx
src/navigation/TeacherNavigator.tsx
src/screens/counselor/CounselorAppointmentsScreen.tsx
src/screens/finance/FinanceWorkspaceScreen.tsx
src/screens/gate/GateFoundationScreen.tsx
src/screens/parent/ParentAppointmentsScreen.tsx
src/screens/parent/ParentCollectorRecordsScreen.tsx
src/screens/parent/ParentCustodyRecordsScreen.tsx
src/screens/parent/ParentEarlyExitRequestsScreen.tsx
src/screens/parent/ParentLeaveApplicationsScreen.tsx
src/screens/parent/ParentPickupPersonsScreen.tsx
src/screens/principal/ApprovalDetailScreen.tsx
src/screens/principal/AssignPrincipalTaskScreen.tsx
src/screens/principal/NoticeDetailScreen.tsx
src/screens/principal/PrincipalAppointmentsScreen.tsx
src/screens/principal/PrincipalApprovalsScreen.tsx
src/screens/principal/PrincipalAttendanceReviewScreen.tsx
src/screens/principal/PrincipalAttendanceScreen.tsx
src/screens/principal/PrincipalAttendanceSessionScreen.tsx
src/screens/principal/principalAttendanceUi.tsx
src/screens/principal/PrincipalCustodyRecordsScreen.tsx
src/screens/principal/PrincipalDashboardScreen.tsx
src/screens/principal/PrincipalEarlyExitReviewScreen.tsx
src/screens/principal/PrincipalInboxScreen.tsx
src/screens/principal/PrincipalLessonReviewScreen.tsx
src/screens/principal/PrincipalParentLeaveReviewScreen.tsx
src/screens/principal/PrincipalPickupAuthorizationReviewScreen.tsx
src/screens/principal/PrincipalResultModerationScreen.tsx
src/screens/principal/PrincipalResultsScreen.tsx
src/screens/principal/PrincipalSafetyDetailScreen.tsx
src/screens/principal/PrincipalSafetyOverviewScreen.tsx
src/screens/principal/PrincipalStudentServicesScreen.tsx
src/screens/principal/PrincipalStudyMaterialReviewsScreen.tsx
src/screens/principal/PrincipalSubstitutionsScreen.tsx
src/screens/principal/PrincipalTaskDetailScreen.tsx
src/screens/principal/PrincipalTasksScreen.tsx
src/screens/principal/PrincipalWorkspaceScreen.tsx
src/screens/principal/StudentEnrollmentScreen.tsx
src/screens/principal/StudentProfileForms.tsx
src/screens/student/ApprovedLessonFiles.tsx
src/screens/student/PublishedLearningMaterials.tsx
src/screens/student/StudentCatchUpScreen.tsx
src/screens/student/StudentHomeworkScreen.tsx
src/screens/student/StudentLearningResourcesScreen.tsx
src/screens/student/StudentQuizAttemptScreen.tsx
src/screens/student/StudentServicesScreen.tsx
src/screens/student/StudentStudyToolsScreen.tsx
src/screens/student/StudentWorkspaceScreen.tsx
src/screens/superAdmin/CreateCounselorScreen.tsx
src/screens/superAdmin/CreatePrincipalScreen.tsx
src/screens/superAdmin/CreateTeacherScreen.tsx
src/screens/superAdmin/CustodyPolicyManagementScreen.tsx
src/screens/superAdmin/EarlyExitPolicyManagementScreen.tsx
src/screens/superAdmin/SuperAdminBranchDetailsScreen.tsx
src/screens/superAdmin/SuperAdminDashboardScreen.tsx
src/screens/superAdmin/SuperAdminSettingsScreen.tsx
src/screens/superAdmin/TeacherProvisioningCard.tsx
src/screens/superAdmin/VerifierManagementScreen.tsx
src/screens/teacher/TeacherAcademicScreen.tsx
src/screens/teacher/TeacherAttendanceQueueScreen.tsx
src/screens/teacher/TeacherAttendanceReviewScreen.tsx
src/screens/teacher/TeacherAttendanceScreen.tsx
src/screens/teacher/TeacherCatchUpScreen.tsx
src/screens/teacher/TeacherDeliveryScreen.tsx
src/screens/teacher/TeacherHomeworkScreen.tsx
src/screens/teacher/TeacherLessonResourcesScreen.tsx
src/screens/teacher/TeacherLessonScreen.tsx
src/screens/teacher/TeacherMarksScreen.tsx
src/screens/teacher/TeacherNoticeScreen.tsx
src/screens/teacher/TeacherNotificationsScreen.tsx
src/screens/teacher/TeacherOccurrenceLessonsScreen.tsx
src/screens/teacher/TeacherPeriodScreen.tsx
src/screens/teacher/TeacherQuizScreen.tsx
src/screens/teacher/TeacherReviewScreen.tsx
src/screens/teacher/TeacherRosterScreen.tsx
src/screens/teacher/TeacherSelfServiceScreen.tsx
src/screens/teacher/TeacherStudyMaterialsScreen.tsx
src/screens/teacher/TeacherTimetableScreen.tsx
src/screens/teacher/TeacherWorkScreen.tsx
src/screens/teacher/timetableUi.tsx
```

**PARTIAL — role-workflow localization and Gate Staff Settings are implemented and focused automated validation passes; device RTL/accessibility acceptance, remaining string review and external provisioning requirements are still open.**
