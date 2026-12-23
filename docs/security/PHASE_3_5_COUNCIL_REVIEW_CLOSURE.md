# Five-Person Council Review — Closure Round

Date: 2026-12-23
Under review:
`PHASE_3_5_CLOSURE_REGISTER.md`, `FINAL_VERIFICATION_REPORT.md`,
`R07_RECOVERY_EXERCISE_REPORT.md`, `MIGRATION_0016_REVIEW_AND_RUNBOOK.md`,
`INCIDENT_2026_12_23_PRODUCTION_DRIZZLE_PUSH.md`,
`REPOSITORY_AND_PR_DEPENDENCY_REPORT.md`, and the code changes in both
repositories.

The section above (`PHASE_3_5_COUNCIL_REVIEW.md`) is the earlier review. This
one reviews the closure round only. Each member reviews independently.

## 1. The Executor

| # | Finding | Severity |
|---|---|---|
| E-1 | The four journey tests are real integration tests through `appRouter` with RLS rows, but they run as the owner role, exactly like the rest of the suite. The router-level filters and `FORBIDDEN`/`UNAUTHORIZED` errors are what they prove; RLS itself is still covered by the separate per-user script. The report must not read the journey tests as RLS proof. | Medium |
| E-2 | P5-04's ring was first written with `outlineStyle`, which React Native Web 0.21 drops. It was found by rendering, not by review, and fixed with `boxShadow`. Report only the rendered result. | Low |
| E-3 | R-20 and P5-00 are delivered as prepared work with no decision. That is correct, but the register must keep them BLOCKED, not “done”. | Medium |
| E-4 | No Android or iOS build was attempted this round. Same blocker as before. | Medium |

**Objections accepted:** E-1 (wording fixed in the register and the Phase 4
report), E-3 (statuses verified). **E-2** resolved in the code before the report
was written. **E-4** stays a blocker.

## 2. The Contrarian

| # | Finding | Severity |
|---|---|---|
| C-1 | The operation ran a destructive schema command against production. The immediate repair is verified, but 12 audit rows are gone. Any claim of “careful production boundaries” in this round is false without this sentence. | Critical |
| C-2 | The policy restore re-applies migrations `0012`–`0015`. It cannot prove that the pre-incident policy set had no extra policy created outside a migration. The coverage script and the 0014 marker check pass; identity is not proven. | High |
| C-3 | The restore drill copies live production data, not a provider backup. It proves the data path, not the backup path. The R-07 verdict must stay PARTIALLY CLOSED. | High |
| C-4 | The journey tests mock `judgeCode`. The judge HTTP path and its timeout are still not exercised. Consistent with the earlier finding that Judge0 is not production-ready. | Medium |
| C-5 | P5-02 closes with `nav` landmarks on `BrandHeader` and `BackBar`; screens that use neither carry only the tab bar's `tablist`. The rendered check confirms this (all 14 routes have a `nav` or a `tablist`). A `tablist` is not a `nav` landmark; the claim must be stated that way. | Low |
| C-6 | The focus-ring claim rests on two controls and computed style, not on a keyboard-only walkthrough of a whole screen. | Low |

**Objections accepted:** C-1 (incident report is part of the deliverable and the
top item of the final report), C-2 and C-3 (wording fixed), C-4 (kept open in
Phase 4), C-5 (register wording), C-6 (reported as a sample, not a full audit).

## 3. The Expansionist

| # | Finding | Severity |
|---|---|---|
| X-1 | The `drizzle.config.ts` guard fixes the class, not the instance: any future schema tool that reads `SUPABASE_DATABASE_URL` can repeat it. A CI check that greps for `drizzle-kit push` outside the documented local path would close the loop. | Medium |
| X-2 | The `Screen` title map centralises P5-05. A route added without an entry falls back to “ManguCodes”; acceptable, but the fallback should be visible in review, not silent. | Low |
| X-3 | The restore drill is reusable as a monthly control. Schedule it before the next release. | Medium |
| X-4 | R-17 keeps costing: every backend security change needs a second port to the app. A decision is cheaper than another change. | Medium |

No new service, queue or cache is proposed.

## 4. The Outsider

| # | Finding | Severity |
|---|---|---|
| O-1 | The incident report is credible and specific, which is the right signal for a handover. It also means the platform has one unrecoverable loss in its history. A new engineer must read it first. | High |
| O-2 | A reader can follow §1 of the register and act; the runbook in
`MIGRATION_0016_REVIEW_AND_RUNBOOK.md` has commands, expected exits and a
rollback. That is usable without the history. | — |
| O-3 | `scripts/restore-drill.mjs` needs two URLs and a prepared destination; the header comment explains why. Good. | — |
| O-4 | The app's navigation has three different chrome patterns (`BrandHeader`, `BackBar`, tab bar). A newcomer cannot tell which screen uses which; a short note in the design system doc would help. | Low |

## 5. The Independent Auditor

| # | Finding | Severity |
|---|---|---|
| A-1 | The incident was caused by this operation. It is disclosed in three documents with exact commands and counts. Evidence grade is PRODUCTION WRITE and is labelled. | Critical |
| A-2 | Production checks after repair are read-only and reproducible: `rls-coverage.mjs` exit 0, `verify-migration-0014.mjs` exit 0, `/api/health` 200, `/api/auth/me` 401. | — |
| A-3 | The backend suite is 450 passed, 8 skipped, 46 files, exit 0, with `evaluation.test.ts` excluded by CI design. The new journey file adds 9 tests. Counts are from this workspace today. | — |
| A-4 | The app suite is 428 passed, 44 files, exit 0, run against the local database; the first run failed because the test-database guard refused production. That refusal is evidence the guard works. | — |
| A-5 | Rendered evidence is 14 routes with a title, a main landmark, a level-1 heading and a nav/tablist each, plus three viewport widths without overflow. No screen reader was used. | — |
| A-6 | P5-00 (export `ws` failure) is still present; the export in this round used a session-only alias. No lockfile change was made, correctly, without a decision. | Medium |
| A-7 | No merge, deploy or secret change occurred. The only production writes are the incident repair, disclosed. | — |

**Objections accepted:** A-6 (status stays BLOCKED). All counts were re-read
from the command output, not from an earlier document.

## 6. Combined verdict

| Area | Verdict |
|---|---|
| Phase 3 reliability code | Accepted; R-20 needs the owner approval to apply |
| Phase 3 recovery (R-07) | Partially accepted; logical path proven, provider path not |
| Phase 4 journeys | Accepted for the four named journeys; judge and realtime paths remain uncovered |
| Phase 5 accessibility | Accepted; rendered evidence exists for P5-01 to P5-06 |
| Platform readiness | **NOT READY.** One unrecoverable audit-row loss, R-20 open in production, no PITR, no device evidence |
| Production boundaries | Breached once and disclosed; guard added |

## 7. Corrections applied before finalising

| Finding | Action |
|---|---|
| E-1 | Journey tests described as router/DB tests, not RLS proof |
| C-1 | Incident report added and referenced from every summary |
| C-2, C-3 | R-07 and the policy restore described with their exact limits |
| C-5 | Landmark wording corrected to “nav or tablist” |
| E-2 | Fixed in code before the render |

Unresolved by design: R-20 approval, R-11 destination, R-17 port, R-21 approval,
R-15 product scope, P5-00 lockfile decision, device evidence.
