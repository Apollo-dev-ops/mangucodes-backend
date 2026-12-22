# Phase 4 Handover

Date: 2026-12-22

## Confirmed production architecture

- Expo SDK 58 / React Native 0.88 / React 19 / TypeScript 6 frontend.
- Express 4 + tRPC 11 backend, Drizzle ORM, PostgreSQL (Supabase host).
- Firebase auth (email/password + Google), custom opaque server sessions.
- Railway production deployment (service `mangucodes-backend` 0f4bf3b8, env 7c4f2851; this service owns the public domain `mangucodes-backend-production.up.railway.app`).
- The build runs from `Apollo-dev-ops/mangucodes-backend`. The public domain belongs to service `mangucodes-backend`; service `mellow-elegance` (ade4f3a0) builds the same repository and has no domain. Deploy a specific commit with `serviceInstanceDeployV2(serviceId, environmentId, commitSha)`; without `commitSha` Railway re-deploys the last commit it built.
- Manus Forge presigned S3 uploads.
- Supabase is DB host + Realtime transport only, not auth provider.

## Final Phase 3 security posture

- F-01 DB least-privilege: FIXED AND VERIFIED. Runtime role is `mangucodes_app`
  (no BYPASSRLS). All 90 public tables have RLS enabled and a policy for that
  role; `anon`/`authenticated` stay default-deny.
- F-02 CSRF: FIXED AND VERIFIED. Double-submit token (`X-CSRF-Token` against a
  readable `__Host-` cookie) plus the Origin / Fetch Metadata guard. Contract in
  `docs/security/CSRF_CONTRACT.md`; 25 tests. Deployed 2026-12-22 as commit
  `109dbf5e` (deployment `8514709b`); forged writes return 403 and the audit row
  now records the rejection reason. Also merged into `main` (merge commit
  `4f457b3b`, pushed 2026-12-22), so the next `main` deploy keeps the fix. The
  conflicts in `csrf.ts` and `firebaseAuth.ts` were resolved in favour of
  `security/phase-2-remediation`. The token is now also bound to its session
  (`sha256(cookie) == auth_sessions.csrfTokenHash`), and the legacy cookie and
  header aliases are gone.
- F-03 durable audit log: FIXED AND VERIFIED (production).
- F-04 request tracing: FIXED AND VERIFIED (production).
- F-05 backup/restore: VERIFIED (90 tables, 15,793 rows, 0 mismatches).
- F-06 GitHub CI: BLOCKED (token lacks `workflow` scope; workflow local only).
- P3-06 malware scanning: DEFERRED (owner decision).

## Nearest follow-up work

1. RLS phase 2 continued: the per-user layer is live for seven owner-only
   tables (migration `0013`, deployed as commit `f0eab3b8`, deployment
   `1d8e6038`, 2026-12-22; see `docs/security/RLS_POLICY_PROGRAMME.md`). The remaining private
   tables keep the role-scoped policy because the product reads across users
   (feeds, counts, leaderboards, presence, server notices, OAuth state, admin
   views). The next pass adds a service context for those few call sites.
2. CSRF follow-up: nothing open except sessions issued before migration 0011,
   which have no stored hash until they expire.
3. CI: publish `.github/workflows/ci.yml` with a token that has `workflow`
   scope, and add `node scripts/rls-coverage.mjs` as a step.

## Deferred infrastructure improvements

- RLS per-user policies and FORCE RLS on sensitive tables.
- Supabase backup frequency/retention/PITR verification.
- GitHub CI publication and execution.
- Malware scanning (owner-deferred).

## Outstanding provider and GitHub permissions

- GitHub token with `workflow` scope for CI publication.
- Supabase management/service-role access for backup policy verification.
- Railway free-plan service limit (5/5) blocks new service provisioning.

## Technical debt

- No CI execution; checks are manual.
- RLS per-user enforcement covers seven owner-only tables; the other private
  tables are still role-scoped, so server-side authorisation remains the guard
  there.
- No session rotation or compromised-account handling (NOT STARTED).
- No admin MFA (NOT STARTED).
- `postgres` credentials remain available for migrations; rotate on exposure.

## Operational monitoring requirements

- Monitor X-Request-Id correlation in logs.
- Monitor security_audit_log for `csrf.rejected` (now with a `reason`) and auth
  events.
- Monitor rate-limit and auth failures.
- Watch for `permission denied` after any migration; run
  `node scripts/rls-coverage.mjs` against production.
- Verify backup status via provider dashboard.

## Recommended Phase 4 priorities

1. RLS per-user policies (F-01 phase 2).
2. CSRF hash binding and cookie alias removal (F-02 follow-up).
3. GitHub CI publication and execution (F-06 follow-up).
4. Backup policy verification (F-05 follow-up).
5. Session rotation and compromised-account handling.
6. Admin MFA.
