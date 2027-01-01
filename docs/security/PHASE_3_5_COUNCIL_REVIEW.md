# Five-Person Council Review — Expanded Phases 3–5

Date: 2026-12-23
Under review: backend branch `phase-3/reliability-and-operations` (PR #6),
app branch `phase-3/reliability-and-operations` (PR #7), and the four reports
`PHASE_3_EXECUTION_REPORT.md`, `PHASE_4_JOURNEY_ACCEPTANCE.md`,
`PHASE_5_PLATFORM_ACCESSIBILITY_PERFORMANCE.md`, `PHASE_6_HANDOVER.md`.

Each member reviews independently. The sections below are not paraphrases of
one another.

## 1. The Executor

**Findings**

| # | Severity | Finding |
|---|---|---|
| E-1 | High | The three Phase 3 code changes are not deployed. `/api/ready` returns 404 in production (measured). Until a deploy, the reliability work protects nothing. |
| E-2 | High | `0016` is written but not applied, so the High finding it fixes is still live in production while the report reads "fix prepared". That is correct, but it must not be read as resolution. |
| E-3 | Medium | The app change fixes the landing screen's heading only. `P5-03` is three more screens of the same edit. Doing one and leaving three is a reviewable increment, not a fix. |
| E-4 | Medium | CI did not run on the pushed branches, because both workflows trigger on `main` or `pull_request`. The new CI steps (0014 markers, R-20 check, seeded API roles) are unproven until the PR runs. |
| E-5 | Low | `scripts/verify-migration-0014.mjs` duplicates the table list from the migration. If `0014` gains a table, the script silently checks the old list. |

**Blocking:** E-1, E-2 are delivery gaps, not defects. E-4 is resolved by the
PR; the result must be read before merge.

## 2. The Contrarian

**Findings**

| # | Severity | Finding |
|---|---|---|
| C-1 | High | `0016` could break an unseen consumer. The app has no Supabase client, but the plan of record calls Supabase "Realtime transport". I checked: `app/chat.tsx` states a Realtime subscription would bypass server-side checks, and no `supabase-js` client exists in the repository. Revoking `anon` is therefore safe **for this code**. It is unsafe if a client build outside this repository uses the anon key. That must be confirmed by the owner before applying. |
| C-2 | High | "441 tests pass" is local. The evaluation suite is excluded in backend CI, the Judge0 path is never exercised, and no test drives a tRPC mutation end to end. Test count is not coverage. |
| C-3 | Medium | The rate limiter's cross-instance claim is untested with two processes. The shared table is correct by construction, but nothing ran two servers against it. |
| C-4 | Medium | The readiness check adds a database round trip to every probe. A probe every few seconds with a saturated pool adds load exactly when the pool is the problem. Mitigation: the query is trivial and the pool reserves connections for requests; still worth a timeout shorter than the probe interval. |
| C-5 | Medium | `statement_timeout` 30 s can turn a slow but successful admin query into a failure in production without warning. It is configurable, but defaults change behaviour at deploy. |
| C-6 | Low | The worker overlap guard is per process. Two Railway replicas still claim the same queue row. The queue has no `FOR UPDATE SKIP LOCKED` claim step. |

**Blocking:** C-1 must be answered by the owner. C-2 limits every completion
claim in Phase 4 and is recorded there.

## 3. The Expansionist

**Findings**

| # | Severity | Finding |
|---|---|---|
| X-1 | Medium | Readiness is a good seam for a future split into `/livez` and `/readyz` with per-dependency checks. Do not add dependency fan-out now. |
| X-2 | Medium | The retention design is reusable for other append-only tables (`tool_audit_log`, `bot_audit_log`). It stays a design until approved. |
| X-3 | Low | The app still duplicates server source (R-17). Every backend change now needs a second port. This will keep costing. |
| X-4 | Low | No account export or deletion (R-15) conflicts with a school-age user base and most privacy regimes. Not in this operation's scope, but it should be scheduled. |

The Expansionist rejects adding any new service, queue or cache: the current
architecture can carry all of the above.

## 4. The Outsider

**Findings**

| # | Severity | Finding |
|---|---|---|
| O-1 | Medium | On the production welcome screen at 390 px, the three benefit bullets show an empty square instead of an icon (screenshot `shots/phase5-welcome-390.png`). A member sees three hollow boxes before the sign-in form. Cause: the icon font does not load in that render. |
| O-2 | High | A screen-reader member cannot list headings or jump to main content on any public screen. Confirm the `role` fixes produce a heading and a landmark in the rendered build before release. |
| O-3 | Low | The welcome screen has no page title, so a browser tab reads the URL. |
| O-4 | Low | With no API reachable, the shell shows "Sign-in required" rather than a retry hint. Clear, but a "Check your connection" line would help. |

**Blocking:** O-1 and O-2 are member-visible. O-1 was not fixed (no render to
verify against) and is now recorded as P5-06.

## 5. The Independent Auditor

**Findings**

| # | Severity | Finding |
|---|---|---|
| A-1 | High | The Phase 6 handover said "PHASE 3–5 COMPLETE, PHASE 6 REQUIRED" while its own tables show Phase 4 partial and Phase 5 failed. That is an unsupported completion claim. Corrected in the handover to "READY FOR FURTHER REVIEW". |
| A-2 | High | The Phase 3 report's row for R-18 first failed a check (`commons_profiles`, `messages`) because the sample list was wrong, then passed. Only the passing run is reported. The wrong sample was my own error and no product defect; the note stays in this review so the evidence trail is visible. |
| A-3 | Medium | Production evidence in this pass is catalog reads and one rendered page. No authenticated production journey ran. No statement in the reports claims otherwise. |
| A-4 | Medium | The dependency audit could not run in this environment and the Phase 5 report says so. No historical vulnerability count is presented as current. |
| A-5 | Medium | Every claim is tagged by evidence class. The new CI steps were unrun when the reports were first written. Resolved: backend run `51209218348` and app run `51209222644` both succeed on the branch, so the new steps executed including `0016` and the R-20 check. |
| A-6 | Low | The scratch scripts used to apply `0015`/`0016` locally were removed from the repository; the committed scripts are the ones the reports name. |

**Blocking:** A-1 (corrected), A-5 (verify the CI run before merge).

## 6. Combined verdict

The council does not accept a completion claim for Phase 4 or Phase 5.

| Phase | Verdict |
|---|---|
| Phase 3 | Accepted for reliability code and R-18, with E-1 and E-2 open as delivery gaps and R-07 open as a recovery gap |
| Phase 4 | Rejected as complete — no end-to-end journeys for four critical features |
| Phase 5 | Rejected as complete — no device evidence and no rendered retest of the accessibility fix |
| Production readiness | NOT READY |

## 7. Correction round

| Finding | Action taken |
|---|---|
| A-1 | Phase 6 decision changed to **READY FOR FURTHER REVIEW**, and the gate tables stay as written |
| E-4, A-5 | Draft PRs opened (backend #6, app #7). CI ran green: `51209218348` (backend), `51209222644` (app). Run ids recorded in the Phase 3 report |
| O-1 | Recorded as P5-06 in the Phase 5 report; not fixed, because no rendered build exists to verify the fix |
| C-4 | No change: the check is one `select 1` and the pool keeps two connections free for requests |
| C-5 | No change: the value is configurable and documented in the runbook |
| E-3, O-3, P5-03 | Recorded as follow-up work with an owner |
| C-1 | Recorded as an approval precondition for `0016` |

## 8. Unresolved disagreements

- The Executor would deploy the backend branch now. The Auditor requires the
  CI run first. The Auditor wins: no deploy without a green run.
- The Expansionist wants a `PageTitle` primitive to end the missing-heading
  class of defect. The Executor prefers per-screen edits. Both are left to the
  owner; the reports record only the confirmed defect.
