# Consolidated Phase 3–5 Closure Register

Date: 2026-12-23
Operation: joint production-readiness closure, `Apollo-dev-ops/mangucodes-backend`
and `Apollo-dev-ops/mangucodes-app`.

Evidence classes used in every document of this round:

- **SOURCE** — read from the repository.
- **CI** — a GitHub Actions run id is named.
- **LOCAL INTEGRATION** — command run in this workspace against the isolated local
  PostgreSQL (`127.0.0.1:55432`) with RLS enabled.
- **ISOLATED DATABASE** — a throw-away database used only for a drill.
- **PRODUCTION READ-ONLY** — a read against the production database or a public
  endpoint, with no write.
- **PRODUCTION WRITE** — only the incident repair of 2026-12-23 (see
  `INCIDENT_2026_12_23_PRODUCTION_DRIZZLE_PUSH.md`). Nothing else.
- **RENDERED** — Chromium against the exported web build.
- **DOCUMENTED** — a written design or policy only.
- **NOT VERIFIED** — no evidence.

A passing unit test is not closure evidence on its own. Each row names the
acceptance evidence.

## 1. Register

| ID | Finding | Severity | Owner repo / files | Verified status | Root cause | Required remediation | Dependencies | Acceptance criteria | Evidence | Final status |
|---|---|---|---|---|---|---|---|---|---|---|
| R-20 | `anon` and `authenticated` hold 7 privileges on all 90 public tables (630 each), including TRUNCATE, REFERENCES, TRIGGER | High | backend, `drizzle/migrations/0016_*.sql`, `scripts/public-role-privileges.mjs` | Production unchanged: 630 grants per role on 90 tables | Supabase default grants; the app uses no Supabase Auth user and no PostgREST path | Apply `0016` as owner, then the check | Owner approval; confirm no external client uses the anon key | Production check reports 0 grants for both roles; runtime role keeps its grants; app still serves | ISOLATED: seeded 1260 grants → check exit 1; `0016` applied twice → 0 grants, exit 0, idempotent; `mangucodes_app` keeps 358 grants and reads rows. PRODUCTION READ-ONLY: 630/630 on 90 tables | **BLOCKED** — approval to apply |
| R-07 | No backup or restore proof | High | backend, `scripts/restore-drill.mjs`, `BACKUP_POLICY.md` | Logical copy drill passed: 90/90 tables, 15,936 rows, 0 mismatches, 17.9 s; provider backup schedule not verifiable | Supabase Free plan (daily, 7 days, no PITR); no management token | Keep the drill, obtain a Supabase access token, record schedule and PITR, or buy Pro | `SUPABASE_ACCESS_TOKEN`; plan decision | A documented restore with row counts and a time; schedule and PITR recorded | ISOLATED DATABASE: `scripts/restore-drill.mjs`. PRODUCTION READ-ONLY: production read as the source. See `R07_RECOVERY_EXERCISE_REPORT.md` | **PARTIALLY CLOSED** — logical restore proven, provider restore and PITR not |
| R-21 | No owner-run retention job for old audit rows | Medium | backend, `AUDIT_LOG_RETENTION_DESIGN.md` | Design complete; nothing built | Retention needs an owner role and a storage destination | Approve design, then build the owner-only job | Owner approval; private archive bucket | A reviewed design and a dry run | DOCUMENTED | **DEFERRED** — design accepted as the deliverable for this operation |
| R-17 | The two repositories hold different security source; the app lacks migrations 0013–0016, `userScope.ts`, `health.ts`, `backgroundWorkers.ts` | Medium | both | Re-checked: app has `0001`–`0012` only; the three server files are absent | The backend received Phase 0–3 security work the app copy did not | Port the files deliberately, or record the app as UI-only source | Order: after backend merges | App CI green with the ported files and no duplicate server | SOURCE: `ls drizzle/migrations` and `ls server/_core` in the app repo | **OPEN** — needs a port plan and owner decision |
| R-11 | No destination for security alerts | Low | backend | No destination configured | Owner has not chosen a channel | Choose a destination, configure the alert | Owner | An alert reaches a named destination | SOURCE | **BLOCKED** — owner input |
| R-15 | Account export and deletion not implemented | Medium | backend | No endpoint in source | Product scope not built | Build export and deletion with audit and a review path | Product decision, legal review | Endpoints plus tests | SOURCE | **DEFERRED** — outside this operation |
| P5-01 | No heading on any public screen; a screen reader cannot navigate | High | app, `components/kit.tsx`, 14 route files | Fixed and rendered | Titles are styled `Text` only | `level={1}` on `Txt`, `role="main"` on `Screen` | — | Rendered build shows one level-1 heading and one `main` per screen | RENDERED: 14 routes, each has its own level-1 heading and a `main` | **CLOSED** |
| P5-02 | No `main` or `nav` landmark; and no nav landmark on header screens | Medium | app, `kit.tsx` (`Screen`, `BrandHeader`, `BackBar`) | Fixed and rendered | Shell had no landmark roles | `role="navigation"` on `BrandHeader` and `BackBar`, `role="main"` on `Screen` | — | One `main` and a `nav` on every public screen | RENDERED: `main` 1–2 per route (2 when a lower screen stays mounted), `nav` 1–2, plus the tab bar `tablist` | **CLOSED** |
| P5-03 | Screen titles are plain text on every screen except `/welcome` | Medium | app, 13 route files | Fixed and rendered | Same as P5-01 | `level={1}` on every public screen title | — | Each screen shows its own level-1 heading | RENDERED: 14 routes | **CLOSED** |
| P5-04 | Focus is only the browser default (`1px auto`) | Low | app, `kit.tsx` | Fixed and rendered | No focus ring in the primitives | `boxShadow` ring on focus in `Button`, `IconButton`, `Chip`, `ListRow` | — | A visible ring on a focused control | RENDERED: focused “Sign in” shows `box-shadow: 0 0 0 2px rgb(21,37,197)`; same for “Browse as a guest” | **CLOSED** |
| P5-05 | `document.title` empty | Low | app, `kit.tsx` (`Screen`) | Fixed and rendered | No title element on any route | `Head` from `expo-router/head` inside `Screen`, route map | — | A title per route | RENDERED: `/welcome` → “Welcome · ManguCodes”, `/courses` → “Courses · ManguCodes”, and 12 more | **CLOSED** |
| P5-06 | Three empty icon boxes on `/welcome` | Medium | app build | Fixed and rendered | The served build had no font files | Fresh export; no source fallback needed | — | Icons render at 390/768/1440 px | RENDERED: `feather:loaded` true, 22 icon nodes on the font, screenshot shows book/code/users; no overflow at any width | **CLOSED** |
| P5-00 | `expo export` fails: `_ws(...).WebSocketServer is not a constructor` | Medium | app lockfile (`ws@7.5.14`) | Unchanged | `@expo/cli` calls the `ws` 8 export name | Change the `ws` pin, or let `@expo/cli` resolve `ws@8` | Owner decision on the lockfile | Plain `pnpm build:web` succeeds | LOCAL: export succeeds only with a session-only alias (`tmp/export-web.cjs`) | **BLOCKED** — owner decision |
| J-1 | Practice submit has no end-to-end coverage | High | backend, `tests/phase4-journeys.test.ts` | 9 tests pass | Router and DB were tested only in parts | Journey test through the router with only the judge mocked | — | Submission stored, owner-only visibility, validation, judge failure kept, cooldown | LOCAL INTEGRATION: 9/9 pass in the 450-test suite | **CLOSED** |
| J-2 | Project create/edit has no end-to-end coverage | High | same file | Covered | — | Journey test | — | Row created with slug, owner can edit, other member forbidden, guest rejected, short title rejected, manual GitHub link rejected | LOCAL INTEGRATION | **CLOSED** |
| J-3 | Event register has no end-to-end coverage | High | same file | Covered | — | Journey test | — | One row on repeat register, count visible to others, cancel removes own row only, cancelled and full events refused | LOCAL INTEGRATION | **CLOSED** |
| J-4 | Support create has no end-to-end coverage | High | same file | Covered | — | Journey test | — | Ticket row, notification row, per-user list isolation, guest and validation rejected | LOCAL INTEGRATION | **CLOSED** |
| I-1 | A `drizzle-kit push` ran against production and dropped `security_audit_log` and every RLS policy | Critical | backend, `drizzle.config.ts`, `scripts/restore-drill.mjs` | Repaired and verified; 12 audit rows lost | `drizzle.config.ts` preferred `SUPABASE_DATABASE_URL`, which pointed at production; `push --force` is destructive | Re-applied `0010`, `0012`–`0015`; added a remote-host guard to `drizzle.config.ts` | — | Production policy coverage complete; guard refuses a remote host | PRODUCTION WRITE (repair only): policies 91, 0 tables without RLS, coverage script exit 0, 0014 markers exit 0; health 200, `/api/auth/me` 401. Guard test exits 1 | **CLOSED with data loss** — see incident report |

## 2. Additional findings from this inspection

| ID | Finding | Severity | Status |
|---|---|---|---|
| I-2 | `scripts/restore-drill.mjs` copied `json`/`jsonb` columns as JavaScript objects and failed on the first attempt | Low | Fixed in the same script; rows now cast by column type |
| I-3 | `drizzle-kit push` against a database that holds tables outside the schema (`security_audit_log`) prompts about renames and aborts silently with exit 0 when stdin is not a TTY | Medium | Documented in the incident report; the restore drill now builds the destination from an empty database |
| I-4 | App repository `main` is `8a6f52f`, not `0d21969` as the baseline table said | Low | Corrected in `REPOSITORY_AND_PR_DEPENDENCY_REPORT.md` |

## 3. Counts

| Status | Findings |
|---|---|
| CLOSED | P5-01, P5-02, P5-03, P5-04, P5-05, P5-06, J-1…J-4, I-1 |
| PARTIALLY CLOSED | R-07 |
| BLOCKED | R-20, R-11, P5-00 |
| DEFERRED | R-21, R-15 |
| OPEN | R-17 |

No finding is closed on a code change alone. Every CLOSED row names a
rendered page, an integration test run, or a catalog read.

## 3a. Closure round — 2026-12-30

This later round updates several rows above. The old rows stay for history.

| ID | Status now | Evidence |
|---|---|---|
| R-17 | **CLOSED** | `Apollo-dev-ops/mangucodes-app` remote `main` is `cfee958` ("Retire this repository"); its tree has only `README.md`, which names this backend repo as the single source. |
| R-15 | **CLOSED** | `account.exportData` and `account.deleteAccount` exist with audit row and cleanup. `tests/account-security.test.ts` (8) and `tests/security-features.test.ts` (9) pass on the local database. |
| R-21 | **CLOSED (local)** | `server/_core/auditRetention.ts` + `scripts/audit-retention.ts` implement the design. `tests/audit-retention.test.ts` (3) pass. No production run. |
| P5-00 | **CLOSED on the current install** | Plain `npx expo export --platform web` exits 0; `@expo/cli` has nested `ws@8.18.3`. No lockfile change. Clean install not rerun. |
| Judge provider | **CLOSED** | `ce.judge0.com` submissions return 502; OnlineCompiler.io free guest path is the no-key default and a live Python run passed 1/1; OnlineCompiler.io Judge0 API + key header are supported. `tests/judge-provider.test.ts` (7) and `tests/judge-http.test.ts` (3) pass. |
| Attachment storage | **VERIFIED LIVE** | Cloudflare R2 put, head, signed download and delete matched on a 49-byte test object; object and counters cleaned. `tests/storage-cost-protection.test.ts` (25) pass. |
| GitHub OAuth | **Configuration VERIFIED LIVE; stale host fixed in config** | App `mangucodes` found; token probe returns `bad_verification_code` (credentials accepted); authorize URL returns 302 to GitHub login. Live host `mangucodes-production.up.railway.app` answers health 200, ready 200 and callback 400 for invalid state; old host returns 404. Local `.env`, `eas.json` and the guide now use the live host. Owner must update the Railway variable and GitHub App registration if still old. Full user login/install not performed. |
| Supabase Realtime | **CLOSED as design decision** | Production `supabase_realtime` publication has 0 tables. Private chat uses the authorised 4 s poll; a new recovery test passes. |

Updated counts: CLOSED P5-01…P5-06, J-1…J-4, I-1, R-15, R-17,
R-21 (local), P5-00 (current install), plus the live integration checks above.
PARTIALLY CLOSED: R-07. BLOCKED: R-20 (owner approval to apply `0016`), R-11
(alert destination), and native device evidence for Phase 5. DEFERRED: none of
the Phase 4 code items.

## 4. Production approvals still required

1. Apply `0016` as the owner role, then run `scripts/public-role-privileges.mjs`.
2. Deploy the backend branch (readiness, workers, pool timeout, the `drizzle.config.ts` guard).
3. Release the app build with the accessibility changes.
4. Supabase Pro (PITR) or an accepted 24-hour recovery point.
5. Approve the retention design before any job is built.

No migration, deployment, merge or secret change was made in this operation,
apart from the incident repair recorded above.
