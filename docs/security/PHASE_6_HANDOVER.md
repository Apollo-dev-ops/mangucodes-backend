# Phase 6 Handover — Final Security, Operational and Release Approval

Date: 2026-12-23
Prepared by: joint production-readiness operation, expanded Phases 3–5.
Branch handed over: `phase-3/reliability-and-operations` (backend),
`phase-3/reliability-and-operations` (app).
Base: backend `main` `ffa556c`; app `main` `0d21969` plus open PRs #5 and #6.

Production was read only in this operation. No migration was applied, nothing
was deployed, no pull request was merged and no production configuration was
changed.

## 1. Work completed

| Area | Change | Evidence class |
|---|---|---|
| Readiness | `/api/ready` with a database check, 503 on failure, generic body | LOCAL TEST |
| Liveness | `/api/health` unchanged, no I/O | LOCAL TEST |
| Background workers | One run in flight per task, failure counting and throttled logging | LOCAL TEST |
| Query safety | `statement_timeout` 30 s and `application_name` on the pool | LOCAL TEST |
| Migration 0014 | `scripts/verify-migration-0014.mjs`, catalog-only | PRODUCTION READ-ONLY |
| R-20 | `0016` revocation migration + `scripts/public-role-privileges.mjs` | ISOLATED DATABASE + PRODUCTION READ-ONLY finding |
| Retention | `AUDIT_LOG_RETENTION_DESIGN.md` | DOCUMENTED ONLY |
| CI | New steps: 0014 markers, R-20 privileges, 0016 in the migration list, seeded `anon`/`authenticated` roles | SOURCE VERIFIED (not run yet) |
| App accessibility | `role="main"` on the shared screen shell, heading on the welcome headline | SOURCE VERIFIED + typecheck |

Test results this pass: backend 441 pass / 8 skipped across 45 files; app 428
pass across 44 files; both typechecks and both lints exit 0; RLS coverage
90/90; per-user RLS 10/10; audit-log immutability 18/18.

## 2. Outstanding findings

| ID | Severity | Status | What Phase 6 needs |
|---|---|---|---|
| R-20 | High | OPEN, fix prepared | Approve and apply `0016`; run `scripts/public-role-privileges.mjs` against production afterwards |
| R-07 | High | PARTIAL | Independent restore proof, or move the Supabase project to Pro for PITR (a paid change, owner decision) |
| P5-01 | High (accessibility) | Fixed in source | Deploy and re-render the public screens; confirm heading and `main` landmark appear |
| R-21 | Medium | OPEN | Approve the retention design, then build the owner-run job |
| R-17 | Medium | OPEN | Port `0013`–`0016`, `health.ts`, `backgroundWorkers.ts` to the app repository, or record the app as non-deployable source |
| P5-02 | Medium | Partial | Add navigation landmark to the header |
| P5-03 | Medium | OPEN | Add a heading role to the title of each remaining screen |
| R-15 | Medium | OPEN | Account export and deletion are not implemented |
| R-11 | Low | BLOCKED | A destination for security alerts |
| P5-04, P5-05 | Low | OPEN | Focus ring, per-screen document title |

Full detail: `PHASE_3_EXECUTION_REPORT.md`, `PHASE_4_JOURNEY_ACCEPTANCE.md`,
`PHASE_5_PLATFORM_ACCESSIBILITY_PERFORMANCE.md`, and the risk register.

## 3. Approvals needed for Phase 6

1. **Deploy this backend branch** to Railway (`mangucodes-backend`, production
   environment). It carries readiness, worker and pool changes. No schema
   change, so no migration is implied.
2. **Apply migration `0016`** in production, as the owner role, then run the
   privilege check. Rollback is one `GRANT` statement and is listed in the
   runbook.
3. **App release decision** for the accessibility source fix (web export or
   native build). Requires a build and a rendered retest.
4. **Retention job**: approve the design before any implementation.
5. **Backup upgrade**: Pro plan or an isolated restore proof, if PITR is
   required for launch.

## 4. Required live verification after approval

- `GET /api/ready` returns 200 on the deployed build; with the database
  unreachable it must return 503.
- `GET /api/health` still returns 200 and carries `X-Request-Id`.
- A worker failure line appears in the Railway log when a worker run throws
  (test with a temporary failure, not in production).
- `scripts/public-role-privileges.mjs` as owner: 0 grants for `anon` and
  `authenticated`.
- `scripts/audit-log-immutability.mjs` as `mangucodes_app`: 18/18 still pass.
- `scripts/verify-migration-0014.mjs`: exit 0 (should be unchanged).
- Rendered public screens show one `h1`-equivalent heading and one `main`
  landmark.
- One real sign-in, one learning lesson, one practice submission and one
  Commons message on the released build. These were **not** performed here.

## 5. Release checks

- Backend CI green on the branch before merge.
- App CI green on the branch, with the new accessibility change.
- Confirm Railway builds the commit you intend (`serviceInstanceDeployV2` with
  an explicit `commitSha` if the watcher does not fire).
- Confirm the audit row count and the audit policies after any migration.
- Confirm no `.env`, token or credential is in the diff.

## 6. Rollback and recovery

- Backend: redeploy the previous commit (`ffa556c`); the change is additive and
  needs no data rollback.
- Migration `0016`: re-grant to `anon`/`authenticated` only if a consumer is
  found (statement in the runbook). The runtime role is untouched.
- Migration `0015` and `0014` are forward-only. Do not roll them back.
- Database: Free plan, daily backup, 7-day retention, no PITR. A restore is
  lossy by up to 24 hours. This is the weakest recovery point in the programme.

## 7. Recommended next actions, in order

1. Merge or close app PRs #5 and #6 (they touch security docs only).
2. Approve and apply `0016`, then verify.
3. Deploy this backend branch and verify readiness.
4. Build the app, retest accessibility on the rendered build, release.
5. Add end-to-end journey tests for practice, projects, events and support
   (the Phase 4 gap).
6. Build the retention job behind an owner-only entry point.
7. Decide on PITR.

## 8. Production-readiness decision

**READY FOR FURTHER REVIEW.** Not release approval.

Why not "complete": the Phase 4 and Phase 5 exit gates below do not pass.

| Phase | Gate result |
|---|---|
| Phase 3 | Code and verification pass; recovery proof (R-07) fails; the branch is not deployed |
| Phase 4 | No end-to-end journeys for practice, projects, events and support |
| Phase 5 | No Android or iOS device evidence; accessibility fix not rendered |

Two High findings are open in production: R-20 (unused `anon`/
`authenticated` grants, fix prepared) and R-07 (no recovery proof). One High
accessibility finding (P5-01) is fixed in source but unverified in a rendered
build. The five-person council review is in `PHASE_3_5_COUNCIL_REVIEW.md`.

## 9. Closure round — 2026-12-23

Read this section before §2: it updates the status of several rows.

| Item | Status now | Evidence |
|---|---|---|
| P5-01, P5-02, P5-03 | CLOSED | 14 routes rendered: each has its own level-1 heading, a `main`, and a `nav` or `tablist` |
| P5-04 | CLOSED | focus ring rendered as `box-shadow: 0 0 0 2px` on two controls |
| P5-05 | CLOSED | `document.title` set on all 14 routes |
| P5-06 | CLOSED | Feather font loaded, 22 icon nodes, screenshot at 390 px, no overflow at 390/768/1440 |
| Phase 4 journeys (practice, projects, events, support) | CLOSED | `tests/phase4-journeys.test.ts`, 9/9 pass, part of the 450-test suite |
| R-07 | PARTIALLY CLOSED | logical restore drill: 90 tables, 15,936 rows, 0 mismatches, 17.9 s |
| R-20 | BLOCKED | `MIGRATION_0016_REVIEW_AND_RUNBOOK.md`; production still 630 grants per role |
| R-17 | OPEN | app has `0001`–`0012` and none of the three Phase 3 server files |
| R-11, R-21, R-15 | BLOCKED / DEFERRED | unchanged |
| P5-00 | BLOCKED | plain `expo export` still fails on the `ws` pin; this round used a session-only alias |

**Incident.** During R-07 setup a `drizzle-kit push` fell back to the production
URL and dropped `security_audit_log` and every RLS policy. The table, policies
and grants were restored and verified (coverage script exit 0, 0014 markers exit
0, `/api/health` 200, `/api/auth/me` 401), and **12 audit rows are permanently
lost**. `drizzle.config.ts` now refuses a remote host without
`ALLOW_REMOTE_DRIZZLE=1`. Record:
`INCIDENT_2026_12_23_PRODUCTION_DRIZZLE_PUSH.md`.

Verification for this round: backend 450 tests pass / 8 skipped, typecheck and
lint exit 0, build exit 0; app 428 tests pass, typecheck and lint exit 0, export
exit 0; local RLS coverage and audit immutability exit 0. No merge, deploy or
secret change was made. Detail: `FINAL_VERIFICATION_REPORT.md` and
`PHASE_3_5_CLOSURE_REGISTER.md`.

The decision stays **READY FOR FURTHER REVIEW**, not release approval. Phase 5
still fails the device gate, R-20 and R-07 are open in production, and the
incident shows the recovery position is weaker than the Free-plan note implied.
