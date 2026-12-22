# Phase 3 Risk Register

Date: 2026-12-22

## Closed / verified

### F-01 High - Database runtime role bypassed RLS: FIXED AND VERIFIED
- Area: PostgreSQL roles and RLS policies.
- Cause: production ran as `postgres` (`rolbypassrls=true`); 81 of 90 public tables had RLS enabled but no policy, so a restricted role read 0 rows.
- Fix: migration `0012_rls_app_role_policies.sql` creates `mangucodes_app` (`NOSUPERUSER`, `NOBYPASSRLS`, `NOCREATEROLE`) and adds one `app_access` policy plus grants per public table. Railway `SUPABASE_DATABASE_URL` and `DATABASE_URL` now use `mangucodes_app`.
- Verification (production): 90/90 tables have RLS enabled and a policy for the role; `scripts/rls-coverage.mjs` exits 0; row-count parity `postgres` vs `mangucodes_app` on 90 tables gives 0 mismatches; insert/update/delete/sequence work for the role; `learn.paths` returns 200 with rows; a CSRF rejection wrote `security_audit_log` id 4 as the app role; `pg_stat_activity` shows the app connections as `mangucodes_app`.
- Verification (local): same migration, 0 mismatches over 90 tables; a policy-less probe role sees 0 rows on every table.
- Phase 2 deployed and applied to production 2026-12-22: commit `f0eab3b8`, Railway deployment `1d8e6038` (SUCCESS, `/api/health` 200), migration `0013` applied as `postgres`. Production checks: `scripts/rls-coverage.mjs` exit 0 (90/90 tables), `scripts/rls-per-user-check.mjs` 6/6 as `mangucodes_app`, and a signed-in `support.tickets` call returned the caller's row and not the other test user's row.
- Phase 2 (per-user policies, 2026-12-22): `server/_core/userScope.ts` sets `app.user_id` in a per-request transaction (`set_config(..., true)`), `getDb()` returns that transaction, and the tRPC base procedure wraps every authenticated request in it. Migration `0013_rls_per_user_policies.sql` adds `current_user_id()` and replaces `app_access` with `owner_access` on seven owner-only tables: `offline_entitlements`, `library_shelf`, `legal_acceptances`, `flashcard_reviews`, `support_tickets`, `commons_saved_items`, `commons_saved_collections`. With no user context the policies fail closed (0 rows, no writes). Verified locally: `scripts/rls-per-user-check.mjs` 6/6 and `tests/rls-user-scope.test.ts` 2/2 run the real procedures as `mangucodes_app`; full suite 430/430 and `tsc --noEmit` clean.
- Residual limit: the remaining cross-user tables (feeds, counts, leaderboards, presence, server notices, OAuth state, admin views, session lookup) keep the role-scoped `app_access` policy until an explicit service-context split lands. The exact table list and reasons are in `docs/security/RLS_POLICY_PROGRAMME.md`.
- Credential: `mangucodes_app` password lives only in Railway variables; it is not in the repository.

### F-02 Medium - No double-submit CSRF token: FIXED AND VERIFIED
- Implementation: `auth_sessions."csrfTokenHash"` (migration 0011) stores the token hash. `issueSession` sets a JavaScript-readable cookie (`__Host-mangucodes_csrf_token` over HTTPS, `mangucodes_csrf_token` locally). The guard requires the cookie value to equal `X-CSRF-Token` in constant time, and keeps the Origin / Fetch Metadata check. Sign-out and password change clear every token cookie.
- Contract: `docs/security/CSRF_CONTRACT.md`.
- Defects found in review and fixed: `X-CSRF-Token` was missing from `Access-Control-Allow-Headers`, so cross-origin web writes could not pass preflight; token comparison was not constant time; the cookie had no `__Host-` prefix; the CSRF rejection audit row had no reason.
- Tests: `tests/csrf.test.ts` now has 25 tests (was 17) covering match, mismatch, missing header, foreign origin, missing origin signal, `__Host-` name, legacy path and the CORS header list. All pass.
- Deployed: commit `109dbf5e`, Railway service `mangucodes-backend` (`0f4bf3b8`), deployment `8514709b`, 2026-12-22. The same commit also built on service `mellow-elegance` (`ade4f3a0`, deployment `fbba5736`), which has no public domain.
- Redeployed from `main`: deployment `ea02f7e6` on commit `68d78f19`, 2026-12-22 10:52 UTC, SUCCESS. Re-checked at 10:55 UTC: mismatch, missing header and missing origin signal each return 403 `{"error":"csrf_rejected"}`; `security_audit_log` ids 10, 11 and 12 carry `reason` = `csrf_token_mismatch`, `missing_csrf_token`, `fetch_metadata_missing`.
- Merged into `main`: merge commit `4f457b3b`, pushed to `Apollo-dev-ops/mangucodes-backend` on 2026-12-22. The conflicts in `server/_core/csrf.ts` and `server/_core/firebaseAuth.ts` were resolved in favour of `security/phase-2-remediation`; `main` keeps the password-change route, the audit events and the request IDs. Type check and 25 CSRF tests pass on the merge. Railway did not start a deploy on this push, so the next `main` deploy carries the fix instead of rolling it back.
- Verification (production, 2026-12-22 09:51 UTC): a forged session plus CSRF cookie and a different `X-CSRF-Token` gets 403 `{"error":"csrf_rejected"}`; so does a missing header and a missing origin signal; an equal token passes the guard (tRPC then answers 405). `security_audit_log` ids 6, 7 and 8 carry `reason` = `csrf_token_mismatch`, `missing_csrf_token`, `fetch_metadata_missing`.
- Session binding deployed 2026-12-22: commit `bf40d0ed`, Railway deployment `4637e31b` (SUCCESS). Production check 13:12 UTC: a matching cookie/header pair that is not the session token gets 403 `{"error":"csrf_rejected"}` and `security_audit_log` id 14 carries `reason = csrf_token_unbound`; the correct pair passes the guard (logout 200, audit id 15) and revokes the session. The guard reads `auth_sessions."csrfTokenHash"` and requires `sha256(cookie) == stored hash`; a pair from another session is refused with `reason: csrf_token_unbound`. The legacy cookie and header aliases (`csrf_token`, `XSRF-TOKEN`, `_csrf`, `X-XSRF-Token`, `X-CSRFToken`) are no longer read. `tests/csrf.test.ts` is now 29 tests (was 25).
- Known gap: sessions from before migration 0011 have no stored hash (origin and cookie/header checks only) until they expire.
- Build fix on the same commit: `react-native-css-interop` is now a direct dependency (0.2.7, the version nativewind 4.2.7 locks) and the Dockerfile copies `.npmrc` before install, so Metro resolves `react-native-css-interop/jsx-runtime` under the hoisted layout.

### F-03 Medium - Durable security audit log: FIXED AND VERIFIED
- Area: database schema / server/_core/auditLog.ts
- Implementation: security_audit_log table (migration 0010), recordAuditEvent helper. Wired into CSRF rejection and auth logout/logout-all/password-change.
- Production: migration applied; insert+read verified; CSRF rejections observed in production.
- Tests: tests/audit-log.test.ts (4 tests) pass.
- Sensitive data: passwords/tokens/cookies/private messages never logged.
- Failure safety: audit failures do not interrupt primary operations.

### F-04 Medium - Request tracing: FIXED AND VERIFIED
- Area: server/_core/requestId.ts
- Implementation: validates/sanitizes incoming X-Request-Id (max 128, safe charset) or generates UUID; sets response header; registered first in middleware chain.
- Production: deployment 70cf48df, commit 4cc7c46; X-Request-Id present and echoes valid incoming id.
- Tests: tests/request-id.test.ts (6 tests) pass, including uniqueness across 20 concurrent requests.

### F-05 Medium - Backup/restore: VERIFIED
- Action: logical backup of all 90 public tables (15,793 rows) created; restore drill into a cloned `backup_verify` schema succeeded with 0 row-count mismatches; drill schema dropped after verification. Evidence: backups/<timestamp>/manifest.json.
- Provider: Supabase Postgres (aws-1-eu-west-1).
- Limit: managed backup frequency, retention and PITR are still not visible without Supabase management access.

## Blocked

### F-06 Medium - GitHub CI not published: BLOCKED (PERMISSIONS)
- Actual state: .github/workflows/ci.yml implemented locally (TypeScript, lint, tests, builds, web export). GitHub token lacks `workflow` scope; publication blocked. 0 CI runs.
- Impact: no automated CI verification; manual checks only.
- Compensating controls: local tsc/lint/vitest/build/web-export all pass.
- Reason not published: token scopes are admin:repo_hook, public_repo, repo:invite, repo:status, repo_deployment, security_events — no `workflow`. Publish attempt via Contents API returned 404 (workflow scope required); push of the branch with the workflow file was rejected.
- Workaround used for the 2026-12-22 deploy: commit `109dbf5e` dropped `.github/workflows/ci.yml` from the pushed branch, because GitHub rejects any push that adds a workflow file without `workflow` scope. The file is still in history at `d5939faf`; restore it with `git checkout d5939faf -- .github/workflows/ci.yml`.
- Future treatment: owner uploads the workflow with a token that has `workflow` scope, or grants it. The new `scripts/rls-coverage.mjs` should then run in CI.
- Owner acceptance: carried into Phase 4.

## Deferred

### P3-06 Malware scanning: DEFERRED (owner decision)
- Not implemented. Excluded from Phase 3 scope by owner. Upload quarantine and admin review remain in place.
