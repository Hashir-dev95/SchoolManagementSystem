# Phase G Development Closure and Phase H Handover

## 1. Executive summary

Closure review date: 2026-12-07 (Asia/Karachi). Core Parent applications, typed Principal review, attendance-owned leave coverage, custody and collector administration/verification, independent policy management, and scoped Gate observations/notifications are integrated. Development may continue using these canonical boundaries; operational school readiness and full MVP acceptance are not established.

**PASS — CONFIRMED PARENT LEAVE DEVELOPMENT GAPS RESOLVED; INTEGRATION REVIEW PENDING**

The two page-58 leave gaps deferred by G3c are now implemented on feature/g3-parent-leave-completion: optional protected medical evidence with exact application authorization and frozen submission history, and transactional privacy-safe notices to the original currently authorized requester for approved, rejected and changes-requested decisions. See pr-g3-parent-leave-completion.md for final source fingerprints, exact inventory and fresh validation. These changes are unstaged and await reviewed integration. Production evidence provisioning, remaining gap-register items and full MVP/operational acceptance are separate. Broader original roadmap provenance remains limited as described below.

No confirmed material in-scope defect remains after targeted implementation and validation. This is not a full repository security audit, deployment approval or authorization to begin Phase H.

## 2. Verified integration baseline (before the leave completion branch)

| Check | Observed result |
| --- | --- |
| Repository / remote | D:/SchoolManagementSystem; origin https://github.com/Hashir-dev95/SchoolManagementSystem |
| Initial baseline branch | integration/team-merge; authorized completion work now remains on feature/g3-parent-leave-completion |
| Local HEAD | df11ddf6a187927c73382707db87eb96d3c7664d |
| Remote check | git fetch origin integration/team-merge succeeded through supported elevated execution; fetched remote HEAD equals local, 0 ahead / 0 behind |
| Initial completion worktree/index | Only the expected untracked closure report / empty index |
| Gate notification integration | PR #23 merge df11ddf6, feature commit 8edf63d2 |
| Gate observation integration | PR #22 merge b964d1af, feature commit fde9e7b1 |
| Independent Early Exit policy | PR #21 merge 58044051 |
| Deferred stash | b4a9849fe7f547c9a1531a6bcb4c3ea90b6cb1ae present; not applied or dropped |
| Current completion changes | Exact inventory in pr-g3-parent-leave-completion.md; all unstaged, index empty |

The merge history also contains PRs #3–#20 for Early Exit, B2 contracts/evidence/records/API/mobile, policy integrity, grants, evidence access, custody policies, formal verification and custody notifications. Earlier G1–G3 evidence is recorded in their integration reports; no historical hash was assumed in place of the actual HEAD. The initial read-only closure review performed no runtime validation. The subsequent authorized leave completion performed focused isolated tests, scoped static checks and Android JavaScript bundling as documented below. No configured database access, dependency change, staging, commit, push, merge or stash mutation occurred.

## 3. Original Phase G requirement coverage

The original controlled integration roadmap document was NOT FOUND in repository Markdown/text searches. A standalone G0/master roadmap source was not located. G1–G3 completion reports preserve the approved typed Parent application scope and its provenance, but are not represented as the original roadmap. The current Lead Engineer closure instruction supplies the Phase H scope in section 10 below.

| Application requirement | Current coverage / evidence |
| --- | --- |
| Current enrollment, Branch, class/section, verified guardian | Implemented via parent-application-access.service.ts:110, parent-scope.service.ts:48 and student-self-scope.service.ts:47; canonical proofs replace client provenance and legacy profile placement |
| Parent draft/history/submission/withdrawal | Implemented; parentLeaveApplication.ts, parent-leave-draft.service.ts, parent-leave-lifecycle.service.ts; G1/G2a/G2b reports |
| Current reviewer and requester separation | Implemented; parent-leave-review.service.ts:109 onward, approval-authority.policy.ts and parent-leave-routing.policy.ts; typed Principal queue/detail/decision, explicit category authority and same-Branch routing |
| Changes requested / corrected resubmission | Implemented; parent-leave-review.service.ts and parent-leave-resubmission.service.ts; G3c report. Original application/approval linkage and submitted snapshots retained |
| Historical participants as audit | Immutable provenance, archived submitted snapshots and history retain old attribution; current session/relationship/enrollment/reviewer checks authorize new actions rather than historical membership |
| Valid transitions/history | Supported canonical lifecycle and reciprocal ApprovalRequest history/version checks; revisioned transactional writers and durable decision/operation receipts; not a claim of database-level tamper-proof history |
| Transactional/idempotent mutations | Implemented; existing academic Branch lock, session/dependency fences, operation fingerprints/unique receipts and compare-and-set; G2b/G3b/G3c tests documented independent-process races and rollback |
| Attendance-owned effects | Implemented; attendance-parent-leave.service.ts:255 creates Parent-origin coverage. approvedLeaveForOccurrence at :223 reconciles occurrences. No Teacher impersonation, original mark rewrite, physical presence inference or absent mark for unmarked sessions |
| Effective TeacherAssignment/substitution where applicable | Remains owned by Teacher attendance/correction authority, not Parent approval. attendance-amendment.service.ts:459, :638, :713 retains occurrence/substitute provenance checks; teacher-scope.service.ts resolves current assignments |
| Unauthorized/stale scope | Implemented denial/replay checks described in G2b/G3c reports; revocation/transfer conceals access without deleting historical application evidence |
| Parent leave medical documents | IMPLEMENTED in this completion branch: typed leave-specific protected evidence association, private reviewer inspection, revisioned current selection and immutable submission/prior-cycle references. Production provider/scanner/retention remain gated |
| Guardian decision notice once | IMPLEMENTED in this completion branch: original currently authorized requester only; generic approved/rejected/changes-requested notices in the source transaction, deduplicated by genuine decision revision, reauthorized before inbox counts/page/detail/read |
| Generic delegation/resubmission | Canonical generic approvals exist, but typed Parent leave/pickup/Early Exit bypasses remain denied. Do not label PDF delegation for every typed workflow implemented |

Original application work is G1–G3. Pickup/Early Exit, B2 protected evidence, formal custody/collector verification, policy/grant administration, and Gate entry/notification work are later expanded Phase G scope, not retroactive evidence that every original application requirement is complete.

## 4. Integrated feature inventory

| Integrated capability | Canonical implementation | Completion evidence |
| --- | --- | --- |
| Parent leave draft/history | parentLeaveApplication.ts; parent-leave-draft.service.ts; ParentLeaveApplicationsScreen.tsx | pr-g1-application-foundation.md; pr-g2a-parent-leave-drafts.md |
| Submission/withdrawal and typed Principal decisions | parent-leave-lifecycle.service.ts; parent-leave-review.service.ts; parent-leave-resubmission.service.ts | pr-g2b-parent-leave-lifecycle.md; pr-g3b-parent-leave-decisions-attendance.md; pr-g3c-parent-leave-change-resubmission.md |
| Attendance coverage | attendance-parent-leave.service.ts; attendance amendments/effective projection | G3b/G3c reports |
| Pickup Person administration | pickupAuthorization.ts; pickup-authorization.policy.ts; ParentPickupPersonsScreen.tsx | pr-g4c1-pickup-authorization-backend.md; pr-g4c2-pickup-authorization-mobile.md |
| Early Exit administration | earlyExitRequest.ts; early-exit-write/read services and Parent/Principal screens | pr-g4d1-early-exit-backend.md; pr-g4d2-early-exit-mobile.md; final audit |
| Student custody / collector records | studentCustodyRecord.ts; collectorVerificationRecord.ts; trusted record APIs | pr-g4e2b2-3-student-custody.md; pr-g4e2b2-4-collector-verification.md; pr-g4e2b2-5a-trusted-backend-integration.md |
| Protected evidence and reviewer inspection | protectedEvidence.ts; protected-evidence service/storage; custody-evidence-inspection.service.ts | pr-g4e2b2-2-protected-evidence.md; pr-g4e-protected-evidence-access.md |
| Policy/grant integrity and management | custodyPolicyRevision.ts; custodyVerifierGrant.ts; custodyPolicyHistoryIntegrity.ts; trusted management services/Super Admin UI | policy-history-integrity, verifier-grant-lifecycle/administration and custody-policy-management reports |
| Formal Student / Collector verification | studentCustodyVerification.ts; collectorIdentityVerification.ts; typed decision services; PrincipalCustodyRecordsScreen | pr-g4e-student-custody-verification.md; pr-g4e-collector-verification.md |
| Custody notices / Principal alerts | custody-safety-notification.service.ts and existing inbox/safety infrastructure | pr-g4e-custody-safety-notifications.md; PR #20 |
| Independent Early Exit policy | earlyExitPolicyRevision.ts; early-exit-policy-management.service.ts; Super Admin UI; typed administrative decision binding | pr-g4e-early-exit-policy-management.md; PR #21 |
| Confirmed entry observations / retractions | gateEvent.ts; gate-event.service.ts; Gate Staff workspace; Parent/Principal panels | pr-g4e-gate-event-functionality.md; PR #22 |
| Parent Gate notices | gate-notification.service.ts; existing notification.service.ts filtering; Parent inbox deep link | pr-g4e-gate-observation-notifications.md; PR #23 |

All named reports are under docs/integration. A historical report's old uncommitted status describes its own handoff, not the current integrated Git state.

## 5. Targeted security boundary confirmation

- authenticateToken in backend/src/middleware/auth.middleware.ts rechecks JWT, registered/revoked session and active persisted role. Current domain writers add transaction/session fences; frontend visibility is not authority.
- parent-scope.service.ts:48 requires the exact current verified guardian link, valid independent verifier and canonical Student placement. parent-application-access.service.ts:110 fences link, actors, enrollment and academic provenance and revalidates before returning.
- Branch is the canonical isolation unit in the inspected services. No new independent School identity or cross-school authority was inferred. Deployment must maintain correct school/Branch tenancy; a separate schoolId boundary is not claimed where none exists.
- custody-policy-management.service.ts:21, :48 and :52 requires explicit actor/Branch/action configuration, prevents self-approval and separates activation. Formal verification additionally requires current applicable policy, independent verifier grants, canonical record/evidence context and explicit attributed decision. Administrative review/clean scans do not automatically verify claims.
- student-custody-verification.service.ts:20–32 contains exact-document/transaction-bound permits; supported mutation paths use authorized domain writers and revision/history checks. collector identity verification follows its own typed boundary. Direct privileged database execution is outside these application guarantees.
- custody-evidence-inspection.service.ts:59 and :84–95 reauthorize exact record/evidence access and expiration around protected delivery. protected-evidence-runtime.ts:9 still exports null; no permissive production storage/scanner fallback is enabled.
- notification.service.ts composes Gate and custody predicates at list/detail/mark-read. List authorization occurs before total/unread and pagination. gate-notification.service.ts binds actual source event, Student, enrollment and current verified Parent access; generic previews do not disclose child/Gate/operator/reason data.
- gate-authority.service.ts:254 and :258 retain unconditional operational-duty/automated-release denial. early-exit-read.service.ts explicitly returns operationallyEligible false and physicalReleaseAllowed false. pickup-authorization.policy.ts:208–218 retains operational_activation_unavailable. Observations/verification/administrative approval never clear Hold, activate pickup or release a Student.

No critical regression was demonstrated by this targeted inspection. No fresh runtime-security PASS is claimed from reading source; previously executed tests are listed separately.

## 6. Existing validation evidence, not a new total

| Historical evidence | Recorded result | Qualification |
| --- | --- | --- |
| G3c report section N | Separate backend runs 133, 191, 365 and 1 passing; mobile final 156 passing | Overlapping groups; not summed. Later Parent workspace and shared code changed; historical evidence is not a fresh current whole-suite result |
| Custody policy management final section | Lead Engineer Windows CMD 33/33 backend; associated mobile 23/23 | Historical focused feature evidence, not a production-policy provisioning result |
| Formal collector verification report | HTTP 14/14; policy/grant 40/40; mobile 31/31 | Includes Student verification overlap; later notifications change shared reads so do not reuse as an unchanged-source blanket claim |
| Independent Early Exit policy report | Backend 106/106; mobile 35/35; scoped static/bundle pass | Historical groups overlap with policy foundation and existing Early Exit tests |
| Gate observation report | Scoped Gate/bootstrap result 57/57; mobile 65/65 | Gate writer was later extended with notifications; old zero-notification behavior is superseded |
| Gate notification final report | Backend 55/55; mobile 80/80; scoped TypeScript, ESLint and Android JS bundle passed | Latest relevant integrated regression includes Gate/custody/inbox and Parent/inbox mobile paths. No later implementation commit between feature 8edf63d2 and closure merge df11ddf6 was found in recent history |
| B2-6B report | Previously observed physical-device steps plus explicitly deferred backlog | Not a complete device PASS; later formal verification/evidence capabilities supersede older blanket descriptions of missing features |

The original read-only closure performed Git/fetch and source/report/PDF review only. Fresh leave-completion evidence now supersedes that validation limitation: 222 existing backend regression cases passed; the final new focused suite passed 19/19 after correction of a canonical-404 test expectation; final mobile 162/162 passed. Backend production and new focused test TypeScript, scoped mobile TypeScript, strict scoped ESLint and Android release JavaScript bundling pass. Exact commands, failed intermediate runs and disjoint test accounting are in pr-g3-parent-leave-completion.md. No native build or device scenario was executed. Root TypeScript remains inherited debt; full root PASS is not claimed.

## 7. Actual HIRA MVP comparison

Source exists at C:/Users/Laptop Valley/OneDrive/Documents/Hira_School_App_Features.pdf, 73 pages. Relevant physical pages were freshly text-extracted with pypdf. No layout/visual conformance assessment or altered PDF was produced. There is no separate MVP document; the Lead Engineer previously designated this PDF as the master/MVP source.

| Physical page | Requirement | Coverage / limitation |
| --- | --- | --- |
| 10 | Principal requester/context, reason/files, history; approve/reject/request changes/delegate | Typed supported decisions/history implemented. Generic approval delegation is not blanket authority for typed records; supporting-file/domain gaps remain |
| 11 | Principal safety overview, scoped exceptions, officer assignment/resolution/escalation | Existing canonical safety UI/service plus custody exception alerts and Gate observations. Bus/helpdesk/other source completeness is not certified by this review |
| 51 | Parent login and school relationship verification | Canonical login/current verified links implemented. Self-service link requests, contact OTP/reset completeness not established here; cannot infer them from a verified link model |
| 52 | Child switch, clear old scope, last confirmed safety event | Existing Parent workspace selector and scope-keyed panels implemented; event available in Gate pane, not claimed as every requested dashboard card |
| 53 | Last confirmed event/time, bus map/ETA/direction/stop and timeline fallback | Confirmed entry/retraction history/time and Unknown state implemented. Bus map/ETA and complete multi-domain timeline missing; no live child location claim |
| 54–55, 71 | Travel history/exceptions, approved transport assignment, boarding/drop-off scans and bus freshness | Gate subset only. Transport/bus/scans/stop changes/exception ownership remain open |
| 56 | Pickup persons, Early Exit, school verification, expiring QR/OTP and checkout | Administrative proposals, formal identity/custody decisions and Early Exit administrative approval implemented. Operational pickup, confirmed exit and QR/OTP remain disabled |
| 57 | Attendance distinct from Gate/online, no absence from unmarked sessions | Parent leave coverage preserves domain distinction. Full attendance-calendar/correction/export UX is not newly certified here |
| 58 | Save/submit/withdraw/decision, reviewer/attendance effect, medical attachment, guardian informed once | Core lifecycle/attendance coverage and both formerly missing leave-specific integrations implemented; reviewed integration and production evidence provisioning remain pending |
| 68 | Documents, purpose/versioned consent, accept/decline/revoke and retention | Protected custody evidence/inspection is implemented internally; generic digital consent/checklist/revocation is not established by that evidence infrastructure |
| 72 | Entry, pickup verification, confirmed exit, escalation, manual outage procedure | Confirmed manual entry observations/retractions implemented. Operational verification/exit/expiring token/outage procedures remain independently gated |
| 73 | Assigned operational task/maintenance queue | Not established by Gate entry duty; do not mark it complete |

## 8. Remaining gap register

Proposed future work labels below are handover recommendations, not authorization or invented new milestone commitments.

| Requirement | Current state / evidence | Why open / next work | Blocks |
| --- | --- | --- | --- |
| Leave medical evidence | CLOSED IN CODE in feature/g3-parent-leave-completion; G3c/PDF 58 gap addressed | Reviewed integration; real private storage/scanning/medical retention and Android acceptance remain | Production/MVP acceptance remains gated |
| One-time guardian leave decision notice | CLOSED IN CODE: transactional typed producer, current recipient authority, one per genuine decision revision; no external push | Reviewed integration; in-app delivery and protected detail only | No additional Parent/application authority follows from a notice |
| Typed delegation / stranded routing-version cases | Generic delegation intentionally cannot bypass typed handlers; G3c O | Product decision on typed delegation and administrative reconciliation; never silently resubmit | Applicable PDF approval completeness; not independent Phase H |
| Gate checkout / physical release | Explicit deny-only Gate guards | Separate reviewed school operational contract, incident/outage/reconciliation and acceptance | Operational deployment and final relevant MVP acceptance |
| Operational pickup activation | Remains unavailable; pickup policy | Independent school policy, current verified authorities and release review | Pickup operations/MVP, not finance development |
| QR/OTP release | Disabled; Gate guards/PDF 56/72 | Approved issuance/expiry/replay/handover contract, independent review | Operational release/MVP |
| Full Gate archive / larger roster search | Recent history/roster bounded to 100, 50 assignment candidates; Gate report | Scoped pagination/search; old notification targets may show unavailable outside recent page | Full archive/usability acceptance at scale, not Phase H |
| Transport/bus integration | Gate subset only; PDF 53–55/71 | Independent transport authority/provider/events/exception integration | Full transport MVP, not Phase H |
| Production private storage | Runtime null, protected-evidence-runtime.ts:9 | Provision approved private provider and deployment controls | Real document operations/deployment |
| Production malware scanner | Synthetic test runtime only; B2 evidence report | Trusted scanner, digest binding, outage/quarantine acceptance | Production evidence |
| Approved retention | Deployment configuration pending | School-approved periods, disposal/recovery and privacy controls | Production evidence/retention acceptance |
| School policies and verifier grants | Management exists; real grants/approval references not fabricated | Trusted deployment personnel provision genuine scoped authorities | Positive formal decisions and operational readiness, not isolated finance work |
| Production notification delivery | Canonical in-app inbox exists; no external provider | Agree channel/service/operational monitoring if required; do not call in-app nonexistent | External-delivery requirements/deployment; in-app notices already implemented |
| Existing Student identity recovery | Unique students.userId index fails on unresolved legacy identities; startup recovery report | Data owner supplies authoritative mappings, backup, approved dry-run/apply and recovery | Normal configured-DB startup; isolated synthetic development may continue without redirecting original configuration |
| Root TypeScript diagnostics | Historical debt; no current whole-root pass claimed | Reproduce current baseline and remediate separately | Whole-project static/release acceptance, not unrelated feature preparation if scoped clean |
| Comprehensive Android acceptance | B2-6B deferred backlog | Consolidated final device acceptance on final integrated source | Device/release and final MVP acceptance |
| Generic digital consent/contact OTP/support flows | Not proven by this targeted scope; PDF 51/68/73 | Confirm domain requirements and inventory before implementation | Applicable broader MVP acceptance, not a newly invented Phase G completion claim |
| Evidence filesystem symbolic-link test | Earlier Windows EPERM skip documented in B2 evidence reports | Execute preserved test in a supported environment; retain production storage controls | Storage production acceptance; not proof of a passed test |

## 9. Deployment and acceptance limits

Development closure must not convert administrative review, formal verification or an entry observation into permission for physical release. Gate events are reports of confirmed observations; retraction is not departure, bus position is not child location, and classroom attendance remains its own domain. Hold is not automatically cleared.

Real production private storage/scanning/retention and authority provisioning remain required. The configured legacy database has not been repaired; normal backend startup has not been restored by these commits. Isolated development requires explicit synthetic configuration and must not silently repoint or delete the existing database. Production connectivity, release signing and device acceptance are not certified here.

A full original-roadmap document is unavailable; the report therefore distinguishes proven application coverage, explicit PDF gaps and later scope. It does not silently delete PDF requirements to obtain PASS.

## 10. Phase H handover

The Lead Engineer's current scope for original Phase H is Payroll, Expenses and Batch Payments, with explicit finance permissions, separation of duties, current staff/Branch authority, payout lifecycle, financial audit, batch recovery, idempotency and restart safety. Earlier finance H1–H6 labels name fee/payment integration submilestones; their completion is not completion of this original Phase H.

Reuse:

- backend/src/models/finance.ts — canonical obligation, payment/intent/effect/audit contracts; do not create a second ledger or reuse fee payment objects as payroll without a typed domain contract.
- finance-authority.service.ts:498, :523, :590 and :610 — current Finance actor/action/Branch checks, transaction/dependency fences, replay and audit patterns.
- finance-payment.service.ts and payment-provider.ts — reservation/verification/settlement, independent verification, authenticated provider evidence and reconciliation/recovery patterns. Real provider adapter remains a separate gate.
- finance.routes.ts and existing Finance mobile workspace — authenticated client/navigation and explicit permissions, extending only after action authority is approved.
- staff-self-service.service.ts:263 — own StaffPayslip reads; these are not payroll creation, approval or payout authority.
- Canonical User/session/current staff employment and Branch checks; typed ApprovalRequest authority/requester separation where the owning financial domain permits it.

Initial Phase H contract work must specify salary/expense source truth, minor-unit currency and balance rules, preparer/approver/payer separation and no self-approval, exact staff/Branch snapshots versus current write authority, reservation versus executed payout states, durable per-item/batch receipts and fingerprints, partial-batch outcome/restart/reconciliation semantics, payout reversal/correction history and sanitized errors. No automatic authority follows from role labels, historical payslips, approved fee payments or generic application approval.

Use isolated synthetic replica sets to test current/revoked authority, cross-Branch staff, duplicate/concurrent batches, partial provider results, restart/replay and rollback. Inspect actual latest synchronized integration and preserve the deferred stash before any separately authorized security-sensitive implementation branch. Do not start Phase H from an old hash or assume the unresolved configured database is ready.

Handover is prepared for architectural review. The two specific leave development gaps are now resolved in code and await reviewed integration. The remaining gap register, configured database recovery and deployment/acceptance gates stay visible. No Phase H implementation, branch or PR was created. Future Phase H work requires separate authorization and the actual reviewed integrated baseline.

## Closure checks and final disposition

Fresh completion checks and exact fingerprints are recorded in [pr-g3-parent-leave-completion.md](pr-g3-parent-leave-completion.md). The original synchronized integration baseline remains df11ddf6a187927c73382707db87eb96d3c7664d. Current branch: feature/g3-parent-leave-completion; HEAD unchanged. All changes remain unstaged/uncommitted and the index is empty. The deferred stash and configured database remain unchanged.

Both confirmed leave-specific development gaps have targeted implementation and validation. This scope-level PASS does not close unresolved typed delegation, stranded routing, transport, operational Gate/release requirements, production evidence provisioning, configured database recovery, root TypeScript or comprehensive Android acceptance. It does not assert full HIRA MVP or school operational readiness.

PASS — CONFIRMED PARENT LEAVE DEVELOPMENT GAPS RESOLVED; INTEGRATION REVIEW PENDING
