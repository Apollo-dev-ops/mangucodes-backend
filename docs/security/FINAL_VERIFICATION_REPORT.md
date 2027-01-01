# Final Verification Report — Closure Operation

Date: 2026-12-23
Repositories: `mangucodes-backend` and `mangucodes-app`, working branches
`phase-3/reliability-and-operations`.

Read the incident first: `INCIDENT_2026_12_23_PRODUCTION_DRIZZLE_PUSH.md`.

## 1. Commands run in this operation

Local database: embedded PostgreSQL 17 on `127.0.0.1:55432`.
Test database `mangucodes_test`; restore-drill database `restore_drill`.

### Backend

| Check | Command | Result |
|---|---|---|
| Typecheck | `tsc --noEmit` | exit 0 |
| Lint (changed files) | `eslint server/db.ts drizzle.config.ts scripts/restore-drill.mjs tests/phase4-journeys.test.ts` | exit 0 |
| Tests | `vitest run --fileParallelism=false --exclude tests/evaluation.test.ts` with local `SUPABASE_DATABASE_URL` | 46 files passed, 2 skipped; 450 tests passed, 8 skipped; exit 0 |
| New journey file alone | `vitest run tests/phase4-journeys.test.ts` | 9/9 passed, exit 0 |
| Build | `esbuild server/_core/index.ts ... --outdir=../../tmp/dist-check2` | exit 0 |
| RLS coverage (local) | `DB_URL=<local> node scripts/rls-coverage.mjs` | 90 tables, 0 without RLS, 0 without a policy, exit 0 |
| Audit append-only (local, as `mangucodes_app`) | `APP_DATABASE_URL=<runtime role> node scripts/audit-log-immutability.mjs` | passed, exit 0 |
| Migration 0016 (local, isolated) | seed 1260 grants → check → apply 0016 twice → check | exit 1 → exit 0; runtime role keeps 358 grants; rows readable |
| Restore drill | `SOURCE_URL=<prod read-only> DEST_URL=<local drill> node scripts/restore-drill.mjs` | 90 tables, 15,936 rows, 0 mismatches, 17.9 s, exit 0 |
| Remote-host guard | `SUPABASE_DATABASE_URL=<prod> drizzle-kit generate --name guard-test` | exit 1, refused |

Tests skipped: `evaluation.test.ts` (live NVIDIA call, excluded by CI design) and
two other skipped files from the existing suite. No test was weakened.

### App

| Check | Command | Result |
|---|---|---|
| Typecheck | `tsc --noEmit` | exit 0 |
| Lint | `expo lint` | exit 0 |
| Tests | `vitest run --fileParallelism=false` with local `SUPABASE_DATABASE_URL` | 44 files, 428 tests passed, exit 0 |
| Web export | `node ../../tmp/export-web.cjs --platform web` (session-only `ws` alias) | exit 0; 58 font files emitted |
| Rendered check | Chromium, 14 public routes | each route: own level-1 heading, `main`, `nav` or `tablist`, non-empty `document.title`, no horizontal overflow |
| Icons | `document.fonts.check('17px Feather')` | true, 22 icon nodes on the font; screenshot `shots/phase5-welcome-390-final.png` |
| Focus ring | focus “Sign in”, “Browse as a guest” | `box-shadow: 0 0 0 2px <primary>` on both |
| Widths | 390 / 768 / 1440 px on `/welcome` | no overflow at any width |

The first app test run failed because `tests/setup.ts` refused the production
`SUPABASE_DATABASE_URL` in the shell. That is the guard working; the run passed
with the local URL.

### Production (read-only unless marked)

| Check | Result |
|---|---|
| `scripts/public-role-privileges.mjs` catalog counts | `anon` 630, `authenticated` 630 on 90 tables; `mangucodes_app` 358 |
| `scripts/rls-coverage.mjs` (after repair) | 90 tables, 0 without RLS, 0 without a policy, exit 0 |
| `scripts/verify-migration-0014.mjs` (after repair) | 31/31 `owner_access`, exit 0 |
| Audit table (after repair) | present, RLS on, `audit_read` + `audit_append` only, `mangucodes_app` SELECT + INSERT only, 0 rows |
| `GET /api/health` | 200 |
| `GET /api/auth/me` | 401 |
| Migration 0016 applied? | **No** |
| Branch deployed? | **No** |

## 2. CI

The changes of this round are not yet pushed, so no CI run covers them. The
last runs on the branches are backend `51209218348` and app `51209222644`, both
success (CI). After a push, both workflows must pass before merge.

## 3. Diff inspection

| Check | Result |
|---|---|
| Secrets or credentials in the diff | none (no `.env`, token or password added) |
| Debug code | none |
| Incomplete migrations | none; `0016` unchanged this round |
| Duplicate backend implementation in the app | none added |
| Unintended changes | the 13 app route files change one prop each (`level={1}`); `kit.tsx` holds the shared shell changes |
| Documentation matches state | every report this round names evidence class and current status |

Backend changed files: `drizzle.config.ts`, `scripts/restore-drill.mjs`,
`tests/phase4-journeys.test.ts`, `docs/security/PHASE_5_*.md` (earlier in the
session), and the new/updated documents listed in §5.
App changed files: `components/kit.tsx` and 13 route files.

## 4. Remaining production approvals

1. **R-20** — confirm no external client uses the Supabase anon key, then apply
   `0016` as the owner and run the check. Runbook:
   `MIGRATION_0016_REVIEW_AND_RUNBOOK.md`.
2. **Backend deploy** — readiness, workers, pool timeout, drizzle guard.
3. **App release** — the web export or native build with the accessibility work.
4. **Supabase Pro / PITR** — paid owner decision. Without it the worst case is
   one day of member data lost (demonstrated in small by the incident).
5. **Retention job (R-21)** — approve the design before it is built.

## 5. Deliverables in this round

| # | Deliverable | File |
|---|---|---|
| 1 | Consolidated closure register | `PHASE_3_5_CLOSURE_REGISTER.md` |
| 2 | Phase 3 execution report (updated) | `PHASE_3_EXECUTION_REPORT.md` |
| 3 | Phase 4 journey acceptance (updated) | `PHASE_4_JOURNEY_ACCEPTANCE.md` |
| 4 | Phase 5 report (updated) | `PHASE_5_PLATFORM_ACCESSIBILITY_PERFORMANCE.md` |
| 5 | Phase 6 handover (updated) | `PHASE_6_HANDOVER.md` |
| 6 | Migration 0016 review and runbook | `MIGRATION_0016_REVIEW_AND_RUNBOOK.md` |
| 7 | R-07 recovery exercise | `R07_RECOVERY_EXERCISE_REPORT.md` |
| 8 | Five-person council review | `PHASE_3_5_COUNCIL_REVIEW_CLOSURE.md` |
| 9 | Repository and PR dependency | `REPOSITORY_AND_PR_DEPENDENCY_REPORT.md` |
| 10 | Final verification (this file) | `FINAL_VERIFICATION_REPORT.md` |
| — | Incident report | `INCIDENT_2026_12_23_PRODUCTION_DRIZZLE_PUSH.md` |

## 6. Status summary

Moved to CLOSED: P5-01, P5-02, P5-03, P5-04, P5-05, P5-06 and the four Phase 4
journeys. PARTIALLY CLOSED: R-07. BLOCKED on approval or owner input: R-20, R-11,
P5-00. DEFERRED: R-21, R-15. OPEN: R-17. One Critical incident occurred and is
repaired, with permanent loss of 12 audit rows.

The platform is **not production-ready**. This report is not a release approval.
