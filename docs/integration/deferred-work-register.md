# Deferred Work Register

Baseline for TRACK-B4 work: `integration/team-merge` B3 merge `a0b7a239`; feature branch `feature/track-b4-helpdesk-support`.

| Area | Status | Reason | Owner | Resume milestone | Acceptance |
|---|---|---|---|---|---|
| Phase G school operations (typed delegation, stranded routing, transport, operational Gate/release) | Deferred / policy-gated | Requires school operational policy and separate acceptance | Product/School + backend | Phase G follow-up | Approved policy, scoped authorization, isolated regressions; no implied release authority |
| Phase H finance and Track A | Preserved; H-FIN-1 remains incomplete | Financial implementation/review and acceptance are separate | Authorized finance engineering | Phase H | H-FIN-1A–1E complete, source-backed tests, privacy and reconciliation gates |
| Persistent offline lesson resources | Design deferred; offline remains disabled | Needs content rights, expiry, revocation, recipient and secure-key policy | Product + mobile security | Track B2-F follow-up | Approved policy and Android secure-storage/time/revocation tests |
| Provider-dependent features | Pending | Production storage/scanning, payment and communication providers are not provisioned | Deployment owners | Production readiness | Real configured provider, fail-closed integration tests and operational controls |
| Legacy Student identity / backend startup | Blocked on authoritative reconciliation | Existing identities cannot be inferred safely | Data owner + DBA | Database recovery | Approved mapping manifest, backup, dry-run, transactional apply and unique-index verification |
| Android device acceptance | Deferred | Prior device scenarios were incomplete; no claim of device acceptance | Mobile QA | Final Android acceptance | Complete synthetic physical-device scenarios and recorded device/build evidence |
| Manual mobile MVP requirements | TRACK-B4 support workflows and TRACK-B5 manual study tools implemented; code-level checks pass; physical-device/API connectivity acceptance remains pending | Feature work completed in scoped branches; device execution was not available in this checkpoint | Mobile + backend; Mobile QA owns device acceptance | Final Android acceptance | Role-scoped workflows, focused tests, Android bundle, live device-to-API connectivity and device checks |
| Published exam-date linkage | Deferred; planner supports manually chosen dates and links to authorized subjects/materials; no canonical published ExamSchedule contract was found | Avoids inventing or presenting unsourced school exam dates | Academic product + backend | When an approved schedule contract exists | Published schedule API/model, current scope authorization, date source and focused enrollment/Branch tests |
| AI and business automation | Out of this mobile scope; assigned to teammate | Explicitly owned by another team member | AI/automation teammate | Separate track | Their own approved scope, safeguards and acceptance evidence |
| Web and Desktop clients | Out of scope | Mobile MVP scope only | Separate client team | Separate roadmap | Product-approved client workflows and platform validation |
| iOS | Out of scope | Android-only MVP | Separate platform owner | Separate roadmap | Approved platform scope and native build/device acceptance |
