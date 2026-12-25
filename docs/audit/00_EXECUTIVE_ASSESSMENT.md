# ManguCodes final audit — executive assessment

Date: 2026-12-24

> **Status after the fix, 2026-12-25.** P0-1 and P1-1 are closed. Commit
> `23a3201` (deployed, Railway deployment `c5d12c51`, status SUCCESS) accepts a
> request whose `Origin` matches the request host in `cors.ts` and in the CSRF
> guard. Live checks: `POST /api/auth/login` with the app's own origin answers
> `401 INVALID_CREDENTIALS` (before: 403); the same call from `https://evil.example`
> still answers 403; the Feather icon font loads with 200 (before: 403);
> `/council-review` loads and shows "Sign in required" for a guest (before:
> "Unmatched Route"). CI run `51692112357` on `main` is green. The verdict below
> describes the 2026-12-24 state and stays the baseline for the repeat audit at
> the end of Stage 3. See `docs/ROADMAP_TO_LAUNCH_PHASE_3.md`.
Auditor: one AI agent (Freebuff). See "Method and limits" at the end.
Verdict: **E — NOT PRODUCTION READY** (2026-12-24 baseline; P0-1 and P1-1
closed on 2026-12-25 — see the note above).

## 1. The answer to the final question

**No.** If ManguCodes were handed to real users today, with no developer
standing by, it would not deliver the promised experience.

The public pages load and look right. But a visitor cannot sign in on the web:
the browser gets HTTP 403 on `POST /api/auth/login`. The same 403 hits every
browser write request (sign-up, post, message, upload, review) and every font
and icon file. A user cannot get past the sign-in screen, and the page renders
without its brand fonts and icons.

That is a configuration fault, and it has a small fix. Until it is fixed and
re-verified, no user-facing workflow is complete.

## 2. Repository and deployment baseline

| Item | Value |
| --- | --- |
| Backend repo | `work/backend` → `Apollo-dev-ops/mangucodes-backend` |
| Backend branch / HEAD | `phase-3/reliability-and-operations` at `2132a69`, same as `origin/main` |
| Backend uncommitted | `app/council-review.tsx` (new), `app/(tabs)/community.tsx` (link), `docs/GAP_SWEEP_2026_12_24.md`, `docs/audit/*`, `tmp/` |
| Backend open PRs | 0 |
| App repo | `work/app` → `Apollo-dev-ops/mangucodes-app`, branch `phase-3/reliability-and-operations`, HEAD `a409afe` |
| Deployed service | Railway `mangucodes-backend`, deployment `41f83d14` SUCCESS at `2132a69` |
| Deployed web build | Served by the backend at `https://mangucodes-backend-production.up.railway.app` |
| Production config | 36 Railway variables; origin allowlist variables absent |
| CI (main) | **FAILING** — run `51681651709`, 1 test failed of 497 |
| Database | Supabase PostgreSQL, 92 public tables, all 92 with RLS, 93 policies |
| Migrations in repo | 17 (`0001`–`0017`); applied state not verifiable (no migration table found in the database) |

Two facts matter most:

1. The deployed web frontend is the copy inside `mangucodes-backend/app`. The
   newer `mangucodes-app` repository (a11y headings, landmarks, titles) is not
   deployed. The two copies have diverged (finding P1-2).
2. CI on `main` is red, and the deployed commit is that red commit.

## 3. Critical evidence: the origin fault (P0-1)

`server/_core/cors.ts` builds its allowlist from `EXPO_PACKAGER_PROXY_URL` and
`EXPO_WEB_PREVIEW_URL`, plus preview hosts `freebuff.site` / `agent37.app`.
Neither origin variable is set on Railway. The app's own public origin is not
on the list, so any request that carries `Origin` is refused.

Evidence:

| Test | Result |
| --- | --- |
| Browser: click "Sign in" with a probe name | Network `POST /api/auth/login → 403`; UI shows "Request failed. Try again." |
| `curl -X POST` with `Origin: <app origin>` to `/api/trpc/...` | `403 {"error":"origin_not_allowed"}` |
| `curl` with no `Origin` | passes CORS |
| Browser: font and icon requests (they send `Origin`) | 10 font faces and the Feather icon font → 403 (each page, all 3 widths) |
| `curl` same font without `Origin` | 200 `font/ttf` |

Scope: every browser POST (all tRPC mutations and `/api/auth/*`: sign in, sign
up, reset, post, comment, vote, follow, message, upload, council review) and
all fonts and icons. Native apps send no `Origin`, so they are not affected by
this exact rule.

This is an availability fault, not a data leak. It blocks the whole web login
path and so blocks most role journeys in Phase Seven and Eight.

## 4. Five auditor passes

Note: these five reports were written in five separate analytical passes by one
agent. They are not independent agents, and each pass saw the same evidence
gathered above. The council independence rule in the brief cannot be met in
this environment. Treat agreement between passes as weaker evidence than
agreement between independent people.

### Auditor 1 — Principal Software Architect and Systems Engineer

Overall: the architecture is coherent for its size (one tRPC router file of
about 3,800 lines with 171 procedures and 42 sub-routers, Drizzle schema with 92
tables, Expo Router client with 63–66 routes, two storage buckets, a council
fan-out). The split between the two repositories is the main architectural
defect: two copies of the server and the client exist, the deployed one is the
older copy, and a test still asserts the old storage-proxy text.

Verdict: **D — INCOMPLETE** (backend architecture sound; deployment topology
diverged).

### Auditor 2 — Principal Cybersecurity Engineer

Overall: the database hardening is real and verified today, not just claimed.
RLS is on for all 92 tables; `anon` and `authenticated` hold 0 table grants
(migration `0016` is in effect); the runtime role `mangucodes_app` cannot bypass
RLS; the audit table grants the app role only `SELECT, INSERT`; the storage proxy
now uses an allowlist (`avatars/`, `generated/`) and refuses the rest; the
storage tests cover private attachment access. No SQL injection was found; the
one raw SQL insert (audit log) uses parameters. No secret reaches the client.

Weaknesses: no admin MFA, no step-up, no session rotation, no malware scan, no
error tracking, no alert destination; `service_role` keeps full privileges
including `TRUNCATE` on all tables (Supabase default); FORCE RLS is off on all
tables (owner bypasses). The "post-quantum login" idea has no implementation
and no need at this threat model: sessions are opaque, server-side and revoked;
TLS is transport. Marketing wording is not crypto.

Verdict: **C — CONDITIONALLY COMPLETE** on security (strong baseline, open
operational controls).

### Auditor 3 — Senior Product Engineer and Functional QA

Overall: guest read paths work (22 routes loaded, 200 each, live data shown).
Interactive identity flows do not work in production web because of P0-1. In
the deployed frontend the "Council review" screen does not exist yet; it is in
the working tree and is built for the next deploy. `/problems` returns Expo's
"Unmatched Route" page; no internal link to it was found. Automated tests:
496 of 497 pass; the one failure is a stale source-text guard, not a security
hole, but it leaves `main` red.

Verdict: **E — NOT PRODUCTION READY** (driven by P0-1).

### Auditor 4 — Senior Product Designer and Accessibility

Overall: the visual language is consistent and there is no horizontal overflow
at 390, 768 or 1440 px on /, /community and /welcome, and no undersized tap
target detected there. However, in the deployed build **no page has a `<h1>`, a
`<main>` landmark or a document title** (0 of 22 routes). The font and icon
failures remove the intended typography and iconography. The login error is
safe but says nothing useful ("Request failed. Try again."). The Google sign-in
button does not exist. The a11y fixes exist only in the app repository.

Verdict: **D — INCOMPLETE** (design system good; deployed accessibility
regressed).

### Auditor 5 — Principal Site Reliability Engineer

Overall: the service is up (health 200, ready 200). API timings measured from
this VM: health 0.11 s, ready 0.26 s, `contests.list` 1.11 s. Railway deploy is
reproducible from `main`, but `main` is red in CI. Backups: no export workflow in
the repository; the recovery bucket, the runbook and a restore drill exist, but
the provider schedule and PITR are unconfirmed (R-07 partly closed). No error
tracking, no alert destination, no retention job. No rollback plan is written in
the repo.

Verdict: **D — INCOMPLETE** (operable for development; not for real users).

## 5. Consolidated council finding

- Unanimous: the origin fault (P0-1) blocks web sign-in and most actions.
- Unanimous: security hardening at the database is real and verified today.
- Unanimous: the two repositories diverged and the deployed frontend is the
  older, less accessible copy.
- Single-pass findings (need confirmation by a person): `contests.list` latency
  is a cold-start guess and not measured under load.

## 6. Completion percentage

No honest number can be given from this audit. Feature coverage is broad (most
screens and 136 client calls over 171 server procedures exist), but the web
entry point to every authenticated journey is broken, CI is red, and a11y is
missing in the deployed build. A percentage would imply a precision the
evidence does not support.

## 7. Prioritised roadmap

### P0 — blocking

| ID | Finding | Affected | Fix | Acceptance |
| --- | --- | --- | --- | --- |
| P0-1 | Production origin rejected by CORS → every browser POST and all fonts 403 | `server/_core/cors.ts`, Railway env | Either set `EXPO_WEB_PREVIEW_URL` to the public origin, or add an explicit `APP_ORIGIN`/`CORS_ALLOWED_ORIGINS` read in `cors.ts` | Browser `POST /api/auth/login` returns a normal auth answer (not 403); fonts 200; `curl -H "Origin: <app>"` passes |

### P1 — important

| ID | Finding | Evidence | Fix |
| --- | --- | --- | --- |
| P1-1 | CI on `main` red | run `51681651709`, `security-phase2.test.ts` F-01 | Update the guard to assert the new allowlist (`PUBLIC_PREFIXES` without `attachments/`) |
| P1-2 | Deployed web lacks a11y headings, landmarks and titles | 0 h1, 0 main, empty title on 22 routes; backend has 0 `level={1}` sites, app repo has 14 | Deploy the app repo frontend, or port the a11y commits |
| P1-3 | Two server copies diverge (R-17) | app repo lacks `0013`–`0017`, `userScope.ts`, `backgroundWorkers.ts` | Pick one source for the server; record the plan |
| P1-4 | Phone push notifications absent | no `expo-notifications` / push token code | Build or drop from scope |
| P1-5 | Admin MFA, step-up, session rotation absent | no code | Build, or record an accepted risk |
| P1-6 | Account export and deletion absent (R-15) | no endpoint | Product and legal decision, then build |
| P1-7 | Backup workflow not built (R-07) | no export workflow in repo; Supabase Free has no PITR | Build Stage 3 of the roadmap |

### P2 — significant

- Malware scan for uploads (deferred by owner).
- Audit-log retention job (R-21, design only).
- Error tracking and a security alert destination (R-11).
- Discord inbound, GitHub commit/branch views, org requests and teams.
- Achievements in the feed; instructor dashboard; course analytics.
- Moderation appeals; community moderation centre; community guidelines and
  announcements.
- `service_role` keeps full table privileges (consider revoking what is unused).
- Migration state is not recorded in the database in a form I could read.

### P3 — polish

- Login error copy: "Request failed. Try again." gives no hint.
- `/problems` route alias, or remove the path from any deep links.
- `contests.list` 1.1 s: check the query and indexes.

## 8. Method and limits

Performed: repository and CI inspection through the GitHub API; Railway deploy
state through the Railway API; read-only database checks using the connection
string present in `mangucodes/.env` (owner role; no writes); source review;
the test suite result from the CI log; live browser checks on production as a
guest (22 routes at 1440 px, 3 routes at 390/768/1440 px, console and network
capture, one sign-in attempt with probe input, two screenshots).

Not performed, with reason:

- **The uploaded register `Notes_261217_194044.txt` is not in this workspace.**
  I used the fifteen headings in the request. I could not read the original
  document.
- **No authenticated browser journey.** Sign-in is blocked by P0-1, and the
  brief forbids production writes. Role journeys (user, learner, creator,
  moderator, community owner, admin) were checked by source only.
- **No mobile or native run.** No Android or iOS device or emulator here.
- **No load, failure-injection or latency test beyond six timings.**
- **No independent agents.** Five passes by one agent.
- **No production change of any kind** was made during the audit.
