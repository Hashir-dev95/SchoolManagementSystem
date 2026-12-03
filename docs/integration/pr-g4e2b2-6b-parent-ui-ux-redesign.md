# G4e-2B2-6B — Parent Module UI/UX Redesign

## Outcome

**PASS — PARENT UI/UX REDESIGN IMPLEMENTED; READY FOR ANDROID VISUAL ACCEPTANCE**

This is a frontend redesign on the existing B2-6B branch. The Lead Engineer still needs to review it on the Android device. The interrupted full-stack device harness remains incomplete as recorded in [the B2-6B acceptance report](pr-g4e2b2-6b-android-device-acceptance.md).

## Baseline and Git

- Repository: `D:\SchoolManagementSystem`
- Branch: `feature/g4e-2b2-6b-android-device-acceptance`
- HEAD: `0a1bc575749f050616a27ba7c69d7bb2322d2d9f`
- Starting baseline matched the expected B2-6B integration commit. Existing B2-6B changes were preserved.
- The index is empty. No stage, commit, push, merge, reset, clean or branch switch occurred.
- No real Parent or Student account was created or used. The design work used no private student data.

## Usability findings and design decisions

The previous dashboard placed destinations in one stack of similarly styled secondary buttons and showed child selection after those actions. During the device workflow, the Parent needed help finding the collector-record route and distinguishing page content from actions. Custody and collector screens also exposed compact, technical status details and had weak visible field labels.

The redesigned dashboard now follows this order:

1. Compact Parent welcome and explanation.
2. Clearly grouped verified-child selector.
3. Named school-overview section and child-specific academic tabs.
4. Grouped School services and Communication navigation rows.
5. Separate refresh and sign-out controls.

Action rows use a 72 dp minimum height, a distinct icon tile, a short destination name, a plain-language description, a navigation chevron, a pressed state, and an accessible button label and hint. Static school information remains in information cards. No dashboard statistics or unavailable financial values were invented.

## Components and screens

### Reused

- Existing `DashboardShell`, `SectionCard`, `WorkspaceTabs`, `Button`, and HIRA theme tokens.
- Existing Parent services, verified-child context, evidence uploader, and navigation routes.
- Existing operation IDs, revision checks, request lifecycle controls, and backend authority contracts.

### Added or improved

- `ParentUI.tsx` adds reusable Parent page headings, section labels, accessible navigation rows, and informational notes.
- `ParentWorkspaceScreen.tsx` reorganizes the dashboard, places child selection before overview data, keeps service destinations reachable without child data, and remounts protected child content when account, role, Branch, token, enrollment, or Branch context changes.
- `ParentNavigator.tsx` applies a restrained HIRA header and background style without adding routes or a new navigation system.
- Parent Pickup Persons, leave, Early Exit, custody, and collector pages use a consistent Parent page heading.
- Custody and collector screens now explain the administrative-only purpose, show persistent record-summary labels, avoid exposing internal revision numbers, and prevent edits to submitted summaries. Existing lifecycle operations remain separate.
- The evidence panel describes selection, upload, and association as separate steps and uses plain-language server statuses. It retains the PDF/PNG/JPEG and 10 MB limits, upload progress, cancellation, and separate association operation. It does not expose storage paths or evidence identifiers.

### Dashboard structure comparison

| Before | After |
|---|---|
| All actions looked like equal stacked buttons. | School services and communication are distinct groups of labeled navigation rows. |
| Child selection followed the action stack. | Verified-child selection is the first data decision and includes class, section, and term context. |
| Data tabs were not introduced as a clear overview section. | A named School overview groups child-specific tabs before the resulting data. |
| Custody/collector fields and document steps were easy to confuse. | Visible labels, administrative-only notes, and a three-step evidence flow clarify the next action. |

## Navigation and security preservation

- Existing Parent route names and stack navigation remain unchanged; no duplicate destination or tab system was added.
- Parent notifications and messages remain reachable without a currently loaded child. Child-specific requests still receive the selected Student from the existing verified Parent-child service response.
- Account/role/Branch/token and enrollment changes clear or remount protected screen data. Existing stale-response guards remain in place.
- Existing authenticated services and backend authorization remain authoritative. No backend runtime code, model, permission, endpoint, or production evidence configuration was changed for the redesign.
- Administrative review remains distinct from custody or collector verification, pickup approval, Gate checkout, QR/OTP, attendance, transport, or physical release. None of those operational actions was enabled.

## Parent redesign change-set inventory at UI review

At the UI redesign review, the redesign worktree contained the following 17 paths: 15 source/test/configuration paths and these two reports. Some paths were already modified by the in-progress B2-6B task before the redesign; their exact current contents were retained. The later Android startup correction expands the current worktree; see [`pr-android-development-startup.md`](pr-android-development-startup.md) for the current combined inventory and validation.

1. `__tests__/custody-record-screens.test.tsx`
2. `__tests__/parent-leave-applications.test.tsx`
3. `__tests__/parent-workspace.test.tsx`
4. `android/app/build.gradle`
5. `backend/tests/custody-record-http.integration.test.ts`
6. `src/components/custody/ParentEvidencePanel.tsx`
7. `src/components/parent/ParentUI.tsx`
8. `src/navigation/ParentNavigator.tsx`
9. `src/screens/parent/ParentCollectorRecordsScreen.tsx`
10. `src/screens/parent/ParentCustodyRecordsScreen.tsx`
11. `src/screens/parent/ParentEarlyExitRequestsScreen.tsx`
12. `src/screens/parent/ParentLeaveApplicationsScreen.tsx`
13. `src/screens/parent/ParentPickupPersonsScreen.tsx`
14. `src/screens/parent/ParentWorkspaceScreen.tsx`
15. `src/screens/principal/PrincipalCustodyRecordsScreen.tsx` (pre-existing B2-6B change; unchanged by this Parent redesign)
16. `docs/integration/pr-g4e2b2-6b-android-device-acceptance.md`
17. `docs/integration/pr-g4e2b2-6b-parent-ui-ux-redesign.md`

No production backend source or dependency file changed.

## Automated validation

| Check | Command | Result |
|---|---|---|
| Focused Parent workflows | `yarn jest __tests__/parent-workspace.test.tsx __tests__/custody-record-screens.test.tsx __tests__/parent-pickup-persons.test.tsx __tests__/parent-leave-applications.test.tsx __tests__/parent-early-exit.test.tsx --runInBand` | PASS — 5 suites, 150 tests, zero failures, exit 0 |
| Scoped strict ESLint | `yarn eslint src/components/parent/ParentUI.tsx src/components/custody/ParentEvidencePanel.tsx src/navigation/ParentNavigator.tsx src/screens/parent/ParentWorkspaceScreen.tsx src/screens/parent/ParentPickupPersonsScreen.tsx src/screens/parent/ParentLeaveApplicationsScreen.tsx src/screens/parent/ParentEarlyExitRequestsScreen.tsx src/screens/parent/ParentCustodyRecordsScreen.tsx src/screens/parent/ParentCollectorRecordsScreen.tsx __tests__/parent-workspace.test.tsx __tests__/parent-leave-applications.test.tsx __tests__/custody-record-screens.test.tsx --max-warnings 0` | PASS — exit 0 |
| Repository TypeScript | `yarn tsc --noEmit --pretty false` | Exit 2 with 102 repository diagnostics; zero diagnostics in the changed Parent UI, navigation, evidence-panel, or scoped Parent test files. Diagnostics are confined to existing backend and unrelated test sources; no root TypeScript pass is claimed. |
| Whitespace | `git diff --check` | PASS — exit 0; Git printed only line-ending conversion warnings. |
| Android JavaScript bundle | `curl.exe --max-time 300 -sS -f -o "$env:TEMP\school-app-parent-redesign.bundle" "http://127.0.0.1:8083/index.bundle?platform=android&dev=true&minify=false"` | PASS — Metro compiled the current source; 7,216,932-byte bundle, exit 0. |

The Metro cache could not deserialize its previous cache and fell back to a full crawl. After Metro restarted against the corrected current source, the final Android bundle completed successfully. An earlier stale Metro process had printed a duplicate-import parse error before it was restarted; the current import surface passes ESLint, TypeScript filtering, Jest parsing, and the final bundle build.

## Native and physical-device status

- The earlier B2-6B Android debug build and native autolinking succeeded, as recorded in the acceptance report. This redesign changes JavaScript/TypeScript UI only and adds no native dependency, so Gradle was not rerun after the UI edit.
- The current bundle was generated for Android, but the redesigned dashboard was not visually inspected after a synthetic login. No physical-device screenshot is claimed.
- iOS is outside this Android-targeted redesign.
- The user-facing acceptance test must use the isolated synthetic accounts and records. Real student data must not be used.

## Source fingerprints

SHA-256 fingerprints captured during the UI redesign review for its changed implementation, test, and configuration files; the two Markdown reports were excluded. The startup correction later changed `android/app/build.gradle`, so its fingerprint in this historical table is superseded by the startup report.

| Path | SHA-256 |
|---|---|
| `__tests__/custody-record-screens.test.tsx` | `7AE50FADE14BBD0463A3683E5D07597C060F63CEFC42337E81926088655167AF` |
| `__tests__/parent-leave-applications.test.tsx` | `FEE449F0A7AC41625FF9D49526A9CB526A8867B57BBFE3FAD3AA5CB39D34A375` |
| `__tests__/parent-workspace.test.tsx` | `D29699CC2F67DFCB00C23F4B8F0261ABE2201E4C4E227AC78FC2884CB13BF0BD` |
| `android/app/build.gradle` | `7695DD6C36F66DFDB7F996023EF92FEFEF772EF66F041CD5E6F7386B0147B7E2` |
| `backend/tests/custody-record-http.integration.test.ts` | `1D35AD5B2C87F7E25EC1A5F05DAE5B54593F425FE3DAA4C56E6256F96A8260B0` |
| `src/components/custody/ParentEvidencePanel.tsx` | `BF9C55A5E41D0A363C779DD0F3364D83F254859FD037EC6653611BEA644EB2A8` |
| `src/components/parent/ParentUI.tsx` | `B5C27D80C40BB4D2FFE87A221BCE21CF8B006E7FE71AD183B529EE8DEBB68CDB` |
| `src/navigation/ParentNavigator.tsx` | `1168A9883E3B64845251FC166874CED8E83ABAA7CFB6BE72C649A8CA79977160` |
| `src/screens/parent/ParentCollectorRecordsScreen.tsx` | `459602AF9B772D1ADE9AFEB5587A8B44A42D3869CCFE691B155BDA4CDBF591C7` |
| `src/screens/parent/ParentCustodyRecordsScreen.tsx` | `5AC3CA859D0D84514E31462B76DA31CAC39B33E7085201397FA84807F8755F48` |
| `src/screens/parent/ParentEarlyExitRequestsScreen.tsx` | `0E83189D5EF93E338101603894413653FDEFFA60059C77AD7D38F09175C840A3` |
| `src/screens/parent/ParentLeaveApplicationsScreen.tsx` | `6BA2AE9AF097F1446B9C45F0BE2CFFC38618297251F7EA7B6D4A9EE83AA86BD6` |
| `src/screens/parent/ParentPickupPersonsScreen.tsx` | `1224BE1D6D775645E945F188F973569FF302EA4D392310D2D28E9E869DB3EBE2` |
| `src/screens/parent/ParentWorkspaceScreen.tsx` | `C0D0BD30E2EA9885C657C26D6FFD9E670139F2A9CF065169FB8A25A95D8E74E1` |
| `src/screens/principal/PrincipalCustodyRecordsScreen.tsx` | `3ECC38ED78E3C1C6496839958D3C1D8FBFF96ACD0475C573B3D120151BB405FB` |

## Android visual acceptance checklist

Using only the synthetic Parent and children in the isolated harness:

1. Confirm the welcome text, section order, and that static information looks different from actionable rows.
2. Switch between synthetic children and verify the selected name/class/section and school data change together.
3. Confirm Leave, custody records, Pickup Persons, Early Exit, Messages, and Notifications are easy to find and open.
4. Create a synthetic custody draft, label fields, use the system picker, upload and attach a synthetic document as separate steps.
5. Open Pickup Persons, select the existing synthetic proposal, and confirm Collector records stays connected to that proposal.
6. Check leave and Early Exit navigation, keyboard movement, scrolling, button tap targets, font scaling, and readability on the actual screen.
7. Confirm no label implies that administrative review verifies custody, authorizes pickup, or releases a student.

Isolated Android launch from the repository root (the opt-in command selects the acceptance package and test origin):

```cmd
yarn android:acceptance
```

Keep the isolated backend on port 4100 running and use only synthetic credentials and records. The normal package ID and its data remain separate.

## Remaining B2-6B and production gates

- Lead Engineer Android visual and interaction acceptance of the redesigned screens.
- Finish the synthetic physical Parent/Principal custody and collector scenarios and write the isolated harness completion marker before claiming final database assertions.
- Production private storage, real malware scanning, approved retention, authenticated reviewer evidence retrieval, and any operational school verification contract remain unconfigured production dependencies.
- No custody verification, collector verification, pickup approval, Early Exit operational approval, QR/OTP, Gate checkout, attendance/transport mutation, or physical release authority is enabled.

## Final Git status

- Branch and HEAD remain `feature/g4e-2b2-6b-android-device-acceptance` at `0a1bc575749f050616a27ba7c69d7bb2322d2d9f`.
- All 17 intended in-progress paths remain unstaged. The index is empty. No commit, push, merge, or branch switch occurred.
