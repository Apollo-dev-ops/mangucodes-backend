# Phase 3 Execution Report — Reliability and Operations

Date: 2026-12-23
Programme: ManguCodes joint production-readiness operation, expanded Phases 3–5
Scope of this report: Phase 3, plus the preflight and the reconciliation of
Phases 0.1, 1 and 2.

Repository: `Apollo-dev-ops/mangucodes-backend`, branch
`phase-3/reliability-and-operations`, base `main` at `ffa556c`.

No production change was made in this phase. Production access was read-only.

## 1. Preflight state

| Item | Backend | App |
|---|---|---|
| Remote head (`main`) | `ffa556c` | PR #5 / #6 open, not merged |
| Working tree | clean | clean |
| Open pull requests | none | #5 (`phase-0/production-readiness` → main), #6 (`phase-0.1/audit-log-immutability` → phase-0) |
| Last CI run | `51193957699` success (`ffa556c`) | `51189564146` success (`0d21969`) |
| Uncommitted user work | none found | none found |
| Migrations present | `0001`–`0016` | `0001`–`0012` (R-17 still open) |

The two app pull requests stay open. This mandate forbids merging.

## 2. Reconciliation matrix

Status values: VERIFIED COMPLETE, IMPLEMENTED NOT VERIFIED, PARTIALLY COMPLETE,
OPEN, BLOCKED, DEFERRED BY DECISION, NOT APPLICABLE.

| Finding | Phase | Repo | Existing implementation | Tests | Current evidence | Status | Remaining action |
|---|---|---|---|---|---|---|---|
| R-01 least-privilege DB role | 2 | backend | `0012`, `0013`, `0014`; `userScope.ts` | `rls-coverage.mjs`, `rls-per-user-check.mjs`, `rls-user-scope.test.ts` | LOCAL ISOLATED DB 90/90 tables, 10/10 per-user; PRODUCTION READ-ONLY: `mangucodes_app` NOSUPERUSER/NOBYPASSRLS, 0 tables with RLS off, 0 tables without a policy | VERIFIED COMPLETE | None |
| R-02 session lifecycle | 1 | backend | `0009`, `sessions.ts` | `session-lifecycle.test.ts` | LOCAL TEST + CI | IMPLEMENTED, NOT VERIFIED | One live sign-in/expiry/renewal journey not run against production |
| R-03 CSRF | 1 | backend | `csrf.ts`, `0011` | `csrf.test.ts` (29) | PRODUCTION READ-ONLY: recorded rejection rows; CI green | VERIFIED COMPLETE | None |
| R-04 LiveKit ad-hoc rooms | 1 | backend | `voice` router | `voice-token.test.ts` | Source review | DEFERRED BY DECISION (accepted risk) | Owner decision |
| R-05 Forge URL expiry | 1 | backend | `storageProxy.ts` | — | Source review | DEFERRED BY DECISION (accepted) | Provider change |
| R-06 durable audit log | 2 | backend | `0010`, `auditLog.ts` | `audit-log.test.ts` | LOCAL + PRODUCTION (12 rows) | VERIFIED COMPLETE | None |
| R-07 backup and restore | 3 | backend | `docs/security/BACKUP_POLICY.md` | — | Documented drill only; Supabase plan is Free (daily, 7 days, no PITR) | PARTIALLY COMPLETE | Independent restore proof or plan upgrade — see §5 |
| R-08 CI executed in GitHub | 3 | both | `ci.yml` in both repos | — | App `51189564146`, backend `51193957699`, both success | VERIFIED COMPLETE | None |
| R-09 app redeployed with security branch | 0.1 | app | deployment record | — | Documented deployments `4637e31b`, `1d8e6038` | IMPLEMENTED, NOT VERIFIED | Live app deploy check |
| R-10 malware scanning | 3 | backend | none | — | Owner decision | DEFERRED BY DECISION | None in this operation |
| R-11 security alerting destination | 3 | backend | — | — | No destination configured | BLOCKED | Owner must supply a destination |
| R-12 global channel slug uniqueness | 2 | backend | `0008` | `channel-create.test.ts` | Local test | DEFERRED BY DECISION (accepted) | Product decision |
| R-13 storage proxy path traversal | 2 | backend | `storageProxy.ts` | `authorization.test.ts` | Source review | DEFERRED BY DECISION (accepted) | None |
| R-14 request IDs | 3 | backend | `requestId.ts` | `request-id.test.ts` | PRODUCTION READ-ONLY: `X-Request-Id` on `/api/health` 2026-12-22 | VERIFIED COMPLETE | None |
| R-15 account export/deletion | 2 | backend | none | — | Source review: no endpoint | OPEN | Product work, not Phase 3 |
| R-16 audit rows mutable by runtime role | 0.1 | backend | `0015`, `audit-log-immutability.mjs` | `audit-log-immutability.test.ts` | PRODUCTION: 18/18 pass as `mangucodes_app` (2026-12-22) | VERIFIED COMPLETE | None |
| R-17 two repositories hold different security source | 0.1 | both | Backend has `0013`–`0016`, `userScope.ts`, worker and health modules | — | Migration lists compared today | OPEN | Port the security files, or record the app as non-deployable source |
| R-18 migration 0014 production status | 0.1 | backend | `0014` | `verify-migration-0014.mjs` (new) | PRODUCTION READ-ONLY 2026-12-23: both functions present, PUBLIC has no EXECUTE, 31/31 tables have `owner_access` and none keeps `app_access`; script exit 0 | VERIFIED COMPLETE | None |
| R-19 migration 0015 production status | 0.1 | backend | `0015` | as R-16 | as R-16 | VERIFIED COMPLETE | None |
| R-20 `anon`/`authenticated` hold every privilege on all 90 tables | 3 | backend | New `0016` + `scripts/public-role-privileges.mjs` (prepared, NOT applied) | Script negative control 1, then 0 | PRODUCTION READ-ONLY: 630 grants per role, incl. TRUNCATE/REFERENCES/TRIGGER | OPEN — fix prepared | Approval to apply `0016` (see §5) |
| R-21 audit retention job | 3 | backend | Design only | — | `docs/security/AUDIT_LOG_RETENTION_DESIGN.md` | OPEN — design complete | Owner-run job, later approval |
| P3-01 distributed rate limits | 3 | backend | `0006`, `rateLimit.ts` (shared DB counter, local fallback, fail-closed for auth) | `rate-limit-shared.test.ts`, `rate-limit-fallback.test.ts`, `rate-limit-headers.test.ts` | LOCAL TEST 441-test suite; source review | VERIFIED COMPLETE (local) | Production instance count not measurable read-only |
| P3-02 request tracing | 3 | backend | `requestId.ts` | `request-id.test.ts` | Production header observed | VERIFIED COMPLETE | None |
| P3-03 health/readiness split | 3 | backend | New `health.ts` | `health.test.ts` (5) | LOCAL TEST | IMPLEMENTED, VERIFIED LOCAL | Deploy needed for production behaviour |
| P3-04 background workers observable | 3 | backend | New `backgroundWorkers.ts` | `background-workers.test.ts` (5) | LOCAL TEST | IMPLEMENTED, VERIFIED LOCAL | Deploy needed |
| P3-05 query timeout and pool attribution | 3 | backend | `db.ts` | Covered by suite | LOCAL TEST | IMPLEMENTED, VERIFIED LOCAL | Deploy needed |
| P3-06 malware scanning | 3 | — | — | — | — | DEFERRED BY DECISION | None |
| F-05 backup policy | 3 | backend | `BACKUP_POLICY.md` | — | Provider docs only | PARTIALLY COMPLETE | See §5 |

## 3. Work delivered in this phase

### 3.1 Health and readiness (`server/_core/health.ts`)

`/api/health` stays a liveness answer with no I/O. The new `/api/ready` runs
one `select 1` on the pool and answers 503 with `{ok:false,status:"not_ready"}`
when the database is unavailable, so a broken instance stops taking traffic.
Neither body names a host, a role, a URL or a driver message; the reason goes to
the server log only.

### 3.2 Background workers (`server/_core/backgroundWorkers.ts`)

The bot event worker and the Discord relay worker used `setInterval` with
`.catch(() => {})`. A slow run could overlap the next one and claim the same
queued row, and every failure was invisible. The new runner keeps one run in
flight per task, counts runs, failures and skipped overlaps, logs a failure at
most once a minute per task, and reports failures when it stops.

### 3.3 Pool limits (`server/db.ts`)

The pool now sets `application_name = mangucodes-api` and a 30-second
`statement_timeout` (`DB_STATEMENT_TIMEOUT_MS`, `0` disables it). A stuck query
can no longer hold a pooled connection until the platform kills the process.

### 3.4 Production finding R-20 and its fix

A read-only catalog read of production on 2026-12-23 shows `anon` and
`authenticated` each hold 630 table privileges on 90 public tables: SELECT,
INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES and TRIGGER. This is a Supabase
default.

Row-level security covers the DML path (neither role has a policy), but three
privileges are not covered by RLS:

- TRUNCATE ignores row-level security.
- REFERENCES lets a role attach a foreign key to a table it cannot read.
- TRIGGER lets a role attach a trigger that runs with the table owner's rights.

ManguCodes has no Supabase Auth users and never calls PostgREST, so these grants
serve nothing. `drizzle/migrations/0016_revoke_public_api_role_privileges.sql`
revokes them and drops the matching default privileges. It is prepared, checked
locally and **not applied**. `scripts/public-role-privileges.mjs` fails the
build if any grant returns.

### 3.5 Migration 0014 verification (R-18)

`scripts/verify-migration-0014.mjs` reads only the catalog and answers exit 0
when every 0014 marker is present. Against the production database on
2026-12-23 it reports:

```
PASS function public.current_user_id()
PASS function public.is_service_request()
PASS PUBLIC has no EXECUTE on the 0014 helpers (found 0)
PASS <31 tables> has owner_access
... all 31 tables have owner_access (found 31)
MIGRATION 0014: APPLIED
```

The earlier open status came from a missing deploy record, not from a missing
migration. 0014 is applied in production and the runtime role is subject to it.

### 3.6 Audit-log retention

Design only, as the mandate requires:
`docs/security/AUDIT_LOG_RETENTION_DESIGN.md`. Nothing was implemented and
nothing was run against production.

## 4. Verification evidence

All commands ran in this workspace on 2026-12-23. Local database:
`postgresql://mangu:mangu@127.0.0.1:55432/mangucodes_test`, runtime role
`mangucodes_app` with RLS enforced.

| Check | Command | Result |
|---|---|---|
| Typecheck | `tsc --noEmit` | exit 0 |
| Lint (changed files) | `eslint server/_core/health.ts server/_core/backgroundWorkers.ts server/_core/index.ts server/db.ts tests/health.test.ts tests/background-workers.test.ts` | exit 0, 0 errors |
| New unit tests | `vitest run tests/health.test.ts tests/background-workers.test.ts` | 10/10 pass, exit 0 |
| Full backend suite | `vitest run --fileParallelism=false --exclude tests/evaluation.test.ts` | 45 files pass, 441 tests pass, 8 skipped, exit 0 |
| Build | `esbuild server/_core/index.ts ... --outdir tmp/dist-check` | exit 0 |
| RLS coverage | `node scripts/rls-coverage.mjs` | 90 tables, 0 without RLS, 0 without a policy, exit 0 |
| Per-user RLS | `node scripts/rls-per-user-check.mjs` | 10/10 pass, exit 0 |
| Audit log append-only | `APP_DATABASE_URL=… node scripts/audit-log-immutability.mjs` | 18/18 pass, exit 0 |
| Migration 0014 (production, read-only) | `node scripts/verify-migration-0014.mjs` | PASS, exit 0 |
| R-20 negative control | `scripts/public-role-privileges.mjs` with grants seeded | 1, 1260 grants reported |
| R-20 after 0016 | apply `0016` twice, then the same script | 0 grants, exit 0, idempotent; runtime role keeps 360 grants and reads 25 `users` rows |
| App typecheck | `tsc --noEmit` in `work/app` | exit 0 |
| App tests | `vitest run --fileParallelism=false` in `work/app` | 44 files, 428 tests pass, exit 0 |

CI evidence, after the draft pull request opened:

| Check | Run | Result |
|---|---|---|
| Backend workflow on `phase-3/reliability-and-operations` (PR #6) | `51209218348` | success, including the new 0014 marker check, the R-20 privilege check and migration `0016` in the migration list |
| App workflow on `phase-3/reliability-and-operations` (PR #7) | `51209222644` | success |

Evidence classes: everything above is LOCAL INTEGRATION VERIFIED, LOCAL TEST
or CI VERIFIED (the two runs). The two catalog reads are PRODUCTION READ-ONLY
VERIFIED. Nothing was deployed, so no claim is made that the new code behaves
that way in production.

## 5. Open items and blockers

1. **R-20 (High)**: production `anon`/`authenticated` privileges. Fix is
   prepared. Applying it needs approval, a maintenance window of seconds (all
   statements are catalog operations), and the rollback below. The runtime role
   and the app are unaffected: the app uses neither role.
   Rollback: `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA
   public TO anon, authenticated;` (only if a previously unknown consumer is
   found).
2. **R-07 (High)**: the Supabase project is on the Free plan: daily backups,
   7-day retention, no PITR. A restore has not been proven independently. Two
   options: prove a restore into an isolated project, or upgrade to Pro for
   PITR. This costs money, so it is an owner decision.
3. **R-21 (Medium)**: retention job for old audit rows. Design complete.
4. **R-17 (Medium)**: the app repository still holds older server copies and
   lacks migrations `0013`–`0016`, `health.ts`, `backgroundWorkers.ts`.
5. **R-11 (Low)**: no destination for security alerts.
6. Deployment of this branch is not approved and not requested. `/api/ready`,
   the worker runner and the pool timeout are local-only until a deploy.

## 6. Phase 3 exit gate

| Gate | Result |
|---|---|
| Reliability controls implemented or independently verified | Pass (rate limits, tracing, readiness, workers, pool limits) |
| Critical operational paths have automated tests | Pass (10 new tests, 441 total) |
| Database failure handling demonstrated | Pass (readiness 503 test; rate-limit fallback tests) |
| Distributed rate limits verified where required | Pass locally; instance count not measurable read-only |
| Recovery procedures evidence-backed | **Fail** — R-07 restore not independently proven |
| Migration 0014 truthful disposition | Pass (R-18 resolved, production read-only) |
| Audit-log append-only protections intact | Pass (18/18 local, 18/18 production 2026-12-22) |
| Operational documentation matches reality | Pass (runbook updated) |
| No unresolved Critical reliability defect | Pass — no Critical; one High grant finding (R-20) with a prepared fix |

Phase 3 is **complete for code and verification**, and **blocked on recovery
proof** (R-07) and the R-20 approval. It is not "release approved".

## 7. Closure update — 2026-12-23

- R-20: `0016` reviewed independently; forward, idempotency and rollback
  re-checked on the isolated database (seeded 1260 grants → check exit 1 →
  apply twice → 0 grants, exit 0; `mangucodes_app` keeps 358 grants and reads
  rows). Review and runbook: `MIGRATION_0016_REVIEW_AND_RUNBOOK.md`. Status:
  **BLOCKED** on owner approval. Production still shows 630 grants per role.
- R-07: logical restore drill executed (90 tables, 15,936 rows, 0 mismatches,
  17.9 s). Report: `R07_RECOVERY_EXERCISE_REPORT.md`. Status: **PARTIALLY
  CLOSED**.
- Incident: a `drizzle-kit push` run during drill setup hit production and
  dropped `security_audit_log` and every RLS policy. Table and policies were
  restored and verified; 12 audit rows are lost. `drizzle.config.ts` now
  refuses a remote host. Full record:
  `INCIDENT_2026_12_23_PRODUCTION_DRIZZLE_PUSH.md`.
- Backend suite after this round: 46 files passed, 2 skipped; 450 tests passed,
  8 skipped; exit 0.
