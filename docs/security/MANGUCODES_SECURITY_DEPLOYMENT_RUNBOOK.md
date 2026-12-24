# ManguCodes Security Deployment Runbook

## Production database

Host: aws-1-eu-west-1.pooler.supabase.com:5432 (Supabase, PostgreSQL 17.12)
Database: postgres
Application role: privileged (BYPASSRLS) - runtime

## Migrations applied (2026-12-21)

1. 0007_direct_conversation_key.sql - APPLIED OK
   - Verified: dmKey column present; commons_conversations_dm_key_unique index present.
2. 0008_channel_slug_unique.sql - APPLIED OK
   - Verified: duplicate slug insert rejected with SQLSTATE 23505.

Pre-checks performed (read-only):
- No duplicate channel slugs (0 rows).
- 0 direct conversations; no dmKey conflicts.
- 11 users, 16 auth_sessions.
- Index enforcement test: duplicate slug insert rejected.

Migrations 0005 and 0006 were NOT reapplied or rewritten.

## Rollback

- 0007: DROP INDEX IF EXISTS commons_conversations_dm_key_unique; ALTER TABLE commons_conversations DROP COLUMN IF EXISTS "dmKey";
- 0008: DROP INDEX IF EXISTS commons_channels_slug_unique;

## Application deployment

Status: BLOCKED in this environment.

The security branch (security/phase-2-remediation) contains the code changes and all local checks pass. However:
- The Railway service (mangucodes-backend, 0f4bf3b8-78f3-4294-9df0-8b14ceafda24) has no connected GitHub repo trigger, so a push alone does not deploy.
- No Railway CLI is installed, and source upload via the GraphQL API is not available in this environment.

Manual steps required:
1. Install the Railway CLI or use the Railway dashboard.
2. Push the security branch to GitHub (git push origin security/phase-2-remediation) using a token with push access.
3. Connect the Railway service to the repository/branch or upload the build.
4. Build: pnpm build (esbuild) -> dist/index.js (617.0kb verified locally).
5. Deploy dist/ to Railway.
6. Set environment variables on Railway if changed (none new for these migrations).
7. Run smoke tests: /api/health, /api/auth/me, channel creation, direct message, voice.token.

## Phase 0.1 migrations

Status 2026-12-23: `0015` APPLIED (owner-approved). Backend deployed as
`a11af1ec` (SUCCESS, commit `01c658d`). `0014` is APPLIED in production: the
read-only check `node scripts/verify-migration-0014.mjs` reports both functions,
no PUBLIC EXECUTE, and 31/31 tables with `owner_access`, exit 0 (R-18 closed
2026-12-23).

Order used:

1. `drizzle/migrations/0014_rls_service_context.sql` (risk R-18). Not confirmed
   in production.
2. `drizzle/migrations/0015_security_audit_log_append_only.sql` (risk R-19).
   APPLIED 2026-12-22. Proof: `scripts/audit-log-immutability.mjs` as
   `mangucodes_app`, 18/18 pass, exit 0. Audit rows 12 before and 12 after.

### Migration 0015: audit log append-only

Purpose: the runtime role `mangucodes_app` may `SELECT` and `INSERT` audit rows
and may not `UPDATE`, `DELETE` or `TRUNCATE` them.

Expected change: the `app_access` policy on `security_audit_log` is dropped and
replaced by `audit_read` (SELECT) and `audit_append` (INSERT); table privileges
are revoked from `PUBLIC` and from `mangucodes_app`, then `SELECT, INSERT` are
granted back. No row is changed, moved or deleted. No column or index changes.

Preconditions:

- Migration `0010` has run, so the table exists. The migration raises an
exception if it does not.
- Run as the database owner, not as `mangucodes_app`.
- Take a backup or confirm the provider backup window first.
- No code change is needed with this migration. `recordAuditEvent` only inserts.

Apply:

```
psql "<owner connection string>" -v ON_ERROR_STOP=1 \
  -f drizzle/migrations/0015_security_audit_log_append_only.sql
```

Do not use `pnpm db:push` against production.

Validation queries (read-only, as the owner):

```sql
-- 1. policies: expect only audit_read | SELECT and audit_append | INSERT
select policyname, cmd, roles from pg_policies
 where schemaname = 'public' and tablename = 'security_audit_log';

-- 2. privileges: expect select=t, insert=t, update=f, delete=f, truncate=f
select has_table_privilege('mangucodes_app','public.security_audit_log','SELECT') as sel,
       has_table_privilege('mangucodes_app','public.security_audit_log','INSERT') as ins,
       has_table_privilege('mangucodes_app','public.security_audit_log','UPDATE') as upd,
       has_table_privilege('mangucodes_app','public.security_audit_log','DELETE') as del,
       has_table_privilege('mangucodes_app','public.security_audit_log','TRUNCATE') as tr;

-- 3. no PUBLIC grant: expect 0 rows
select * from information_schema.role_table_grants
 where table_name = 'security_audit_log' and grantee = 'PUBLIC';

-- 4. row count is unchanged from before the migration
select count(*) from security_audit_log;
```

Post-deployment checks:

- `APP_DATABASE_URL=<runtime role> node scripts/audit-log-immutability.mjs`
  exits 0. This is the real proof; the SQL above only shows the catalog state.
- Trigger one auth logout or logout-all. A new `security_audit_log` row appears
  and no error is logged for the audit insert.
- Record the deploy id and commit in `PHASE_4_HANDOVER.md` after the deploy.

Failure handling:

- The migration is idempotent. Re-running it is safe.
- If the post-check fails with `42501` on INSERT, the grant step did not
  complete. Re-run the file as the owner; do not grant UPDATE or DELETE.
- There is no rollback that restores UPDATE or DELETE. Repair forward. If the
  runtime role must change audit rows for a data repair, do it as the table
  owner as a reviewed, logged operation.

## Phase 3 grant revocation (migration 0016, R-20) — APPLIED

Status: APPLIED 2026-12-23. Production now grants `anon` and `authenticated`
zero privileges on public tables and functions.

Purpose: remove the unused Supabase API role grants, including TRUNCATE, which
ignores RLS.

1. Read the target: `DB_URL=<owner> node scripts/public-role-privileges.mjs`
   → expected exit 1 with the grant counts.
2. Apply as the owner: `drizzle/migrations/0016_revoke_public_api_role_privileges.sql`.
3. Re-run step 1 → expected exit 0.
4. Re-run `node scripts/audit-log-immutability.mjs` as `mangucodes_app` → 18/18.
5. Smoke test: `/api/health` 200, `/api/auth/me` 401, one signed-in read.

Expected effect: the app is unaffected; it never uses either role. Realtime
uses its own subscription role and is unaffected.

Rollback (only if a previously unknown consumer breaks):
`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon,
authenticated;` then investigate before leaving it in place.

Risk: low for the app, medium for anything else that uses the public anon key
against PostgREST. Nothing in either repository does so.

### Application record (2026-12-23)

- Operator: automated (owner connection string `postgres.thudtbzglkdkfozyqexo`).
- Pre-check: `DB_URL=<owner> node scripts/public-role-privileges.mjs` → exit 1,
  1,260 table grants + 6 function grants.
- Apply: `node scripts/apply-mig.mjs drizzle/migrations/0016_revoke_public_api_role_privileges.sql`
  → APPLIED OK.
- Post-check: same script → exit 0, 0 table grants, 0 function grants.
- App health: `GET /api/health` → HTTP 200.
- Edge logs: no 401/403 on `/rest/v1` in the 15 minutes after apply.
- R-20 is now closed.

## Health and readiness checks (Phase 3)

- `GET /api/health` — liveness. No I/O. 200 while the process runs.
- `GET /api/ready` — readiness. One `select 1` on the pool. 200 when the
  database answers, 503 when it does not. The body never names a host, a role
  or a driver message.
- Both endpoints carry `X-Request-Id`. Use it to find the matching server log
  line; the client error path reports the same id.
- `/api/ready` was added on `phase-3/reliability-and-operations` and is not
  deployed yet; production returns 404 for it until the next deploy.

## Background worker diagnosis (Phase 3)

- Workers: `bots` (10 s) and `discord` (15 s). One run per task at a time.
- A failure logs `[worker:<name>] run failed: <message> (failures=N)` at most
  once a minute per task. Repeated lines mean a persistent fault.
- Shutdown logs `[worker] stopping with failures: <name>=<count>` when a task
  failed during the process lifetime.
- Overlapping runs are counted as `skippedOverlaps`; a rising count means the
  queue drains slower than the interval.

## Database connection diagnosis (Phase 3)

- Pool: 10 connections by default (`DB_POOL_MAX`), 15 s to acquire, 4 min idle
  timeout, `statement_timeout` 30 s (`DB_STATEMENT_TIMEOUT_MS`, `0` disables).
- Queries appear in `pg_stat_activity` with `application_name = mangucodes-api`.
- `remaining connection slots are reserved` or a 503 from `/api/ready` means the
  pool or the database is saturated. Check `/api/ready` first, then
  `pg_stat_activity` for a long-running statement.
- A `statement timeout` error means one query exceeded 30 s. Find it by
  `application_name` and the request id in the log; do not raise the timeout
  without naming the query.

## Smoke test checklist (production)

- Auth: sign in, /api/auth/me returns user.
- Channel create: new channel succeeds; duplicate slug returns CONFLICT.
- Direct conversation: second call reuses existing conversation.
- voice.token: non-member denied for conv-/channel- rooms.

## Backup note

No pg_dump binary is available in this environment. Supabase managed backups must be confirmed in the dashboard before any future destructive operation. A restore drill was not performed.
