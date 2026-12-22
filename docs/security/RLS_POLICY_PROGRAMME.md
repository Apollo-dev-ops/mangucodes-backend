# RLS policy programme (F-01)

Date: 2026-12-22

## Why

The production runtime role was `postgres`, which has `BYPASSRLS`. Row Level
Security was enabled on all 90 public tables, but 81 had no policy. Any SQL
injection or ORM mistake would therefore reach every row, and a restricted role
could not replace it: with no policy, the role reads 0 rows and the app stops.

## State after this pass

| Item | Value |
| --- | --- |
| Runtime role | `mangucodes_app` (`NOSUPERUSER`, `NOBYPASSRLS`, `NOCREATEROLE`) |
| Runtime database URL | Railway `SUPABASE_DATABASE_URL` and `DATABASE_URL` point at `mangucodes_app` |
| Public tables | 90 |
| Tables with RLS enabled | 90 |
| Tables with a policy for `mangucodes_app` | 90 |
| Tables with no policy at all | 0 |
| Supabase `anon` / `authenticated` | Default-deny, except the 9 tables with a `public read` policy |
| Migrations | `0012` and `0013` applied locally and in production (documented). `0014` applied locally and in source only; no production deploy evidence yet. |
| Owner policies | 31 private tables (phase 2 + phase 2b) |
| Coverage check | `node scripts/rls-coverage.mjs` (exit 0 = covered) |
| Per-user check | `node scripts/rls-per-user-check.mjs` (exit 0 = 10 checks pass) |
| CI guard | `mangucodes-backend` workflow: coverage + per-user check on an isolated PostgreSQL service |

## Phase 0 re-verification (2026-12-22)

Run on a fresh local PostgreSQL 19 cluster, schema pushed from
`drizzle/schema.ts`, then migrations `0010`, `0012`, `0013`, `0014`:

- `scripts/rls-coverage.mjs`: role `mangucodes_app` (`bypassrls=false`,
  `superuser=false`), 90 public tables, 0 without RLS, 0 without a policy.
  The script now exits 1 if the runtime role can bypass RLS or is superuser.
- `scripts/rls-per-user-check.mjs`: 10/10 checks pass as the runtime role.
- Full suite as the owner role with `APP_DATABASE_URL` on the runtime role:
  45 files, 436 tests pass, including `tests/rls-user-scope.test.ts` (4/4).
- Full suite pointed at the runtime role for every query: 15 tests fail with
  `42501` (permission denied by WITH CHECK). This is correct behaviour, and the
  reason CI keeps two URLs: an owner URL to build fixtures, and
  `APP_DATABASE_URL` for the RLS checks.

Gaps this pass found:

- CLOSED IN SOURCE: migration 0012 gave every table one permissive `app_access`
  policy and full DML grants, so the runtime role could `UPDATE` and `DELETE`
  `security_audit_log` rows. Migration
  `0015_security_audit_log_append_only.sql` replaces that policy with
  `audit_read` (SELECT) and `audit_append` (INSERT) and grants only
  `SELECT, INSERT`. `scripts/audit-log-immutability.mjs` checks it as the
  runtime role and is a CI step. Production still needs the deploy (R-19).
- Migration `0014` has no recorded production deploy. The last development
  deployment with RLS evidence is `4637e31b` (commit `bf40d0e`), before 0014.

Policy shape on the tables that still carry the role-scoped policy:

```sql
CREATE POLICY app_access ON public."<table>"
  FOR ALL TO mangucodes_app USING (true) WITH CHECK (true);
```

Private tables now carry `owner_access` instead; see phase 2 below.

Only the app role is named, so a direct Supabase client still sees nothing on
the private tables.

## What this closes and what it does not

Closed: the runtime role can no longer bypass RLS. A SQL injection now runs as
`mangucodes_app` and must pass a policy, and a compromise of the app role cannot
change roles, create databases, or turn RLS off.

Not closed: the `app_access` policy allows every row to the app role. RLS does
not yet limit rows per user; the tRPC layer still authorises each request. That
is the next phase below.

## Phases

### Phase 0 - coverage and role switch (done 2026-12-22)

1. Create the role `mangucodes_app` with no login and no bypass.
2. Add the `app_access` policy and grants to every public table.
3. Verify: row-count parity between `postgres` and `mangucodes_app` on all 90
   tables (0 mismatches), a policy-less probe role sees 0 rows everywhere, and
   DML (insert, update, delete, sequence) works inside a rolled-back transaction.
4. Switch `SUPABASE_DATABASE_URL` and `DATABASE_URL` in Railway, redeploy, and
   check a DB-backed endpoint (`learn.paths` returned 200 with rows), a write
   (`security_audit_log` row from a CSRF rejection) and `pg_stat_activity`
   (connections from `mangucodes_app`).

### Phase 1 - table classes

Group tables before writing per-user policies:

| Class | Examples | Read rule | Write rule |
| --- | --- | --- | --- |
| Public content | `courses`, `lessons`, `problems`, `resources`, `learning_paths` | anyone | admin only |
| Member content | `posts`, `comments`, `projects`, `commons_messages` | members / public where the feature allows | author or moderator |
| User private | `auth_sessions`, `github_connections`, `notifications`, `support_tickets`, `practice_submissions`, `legal_acceptances` | owner | owner |
| Server only | `rate_limit_counters`, `security_audit_log`, `bot_tokens`, `model_versions`, `seed_meta` | app role only | app role only (`security_audit_log`: insert only, no update or delete; migration `0015`) |

### Phase 2 - per-user policies (done 2026-12-22, partial by table)

Per-user policies need the database to know the caller. The app uses one
connection pool, so the user id is set per transaction:

```sql
begin;
select set_config('app.user_id', '42', true);
-- queries here
commit;
```

Implemented:

- `server/_core/userScope.ts`: `withUserDb(userId, fn)` opens one transaction per
  authenticated request, sets `app.user_id` with `set_config(..., true)` (local
  to the transaction, so it cannot leak to the next borrower of the pooled
  connection), and stores the transaction in `AsyncLocalStorage`.
- `getDb()` returns that transaction while the store is active, so every query
  in the request runs with the user identity, with no call-site change. Nested
  `db.transaction()` becomes a savepoint.
- `server/_core/trpc.ts`: the base procedure wraps every authenticated request
  in `withUserDb`. Public requests run without a user id.
- `drizzle/migrations/0013_rls_per_user_policies.sql`: `current_user_id()` plus
  `owner_access` (`USING ("userId" = current_user_id())`, same `WITH CHECK`) on
  the tables where every access is the owner's own rows:
  `offline_entitlements`, `library_shelf`, `legal_acceptances`,
  `flashcard_reviews`, `support_tickets`, `commons_saved_items`,
  `commons_saved_collections`.
- Fail closed: with no user context `current_user_id()` is NULL, so a query
  outside a user transaction reads 0 rows and writes nothing.
- Checks: `scripts/rls-per-user-check.mjs` (no context, own rows, other user's
  rows, rejected insert) and `tests/rls-user-scope.test.ts` (the real tRPC
  procedures as the runtime role).

### Phase 2b - the remaining private tables, with a service context (done 2026-12-22)

Migration `0014_rls_service_context.sql` gives an owner policy to the 24
remaining private tables and adds a second, explicit way in:

```sql
CREATE POLICY owner_access ON public."<table>"
  FOR ALL TO mangucodes_app
  USING ((<owner rule>) OR public.is_service_request())
  WITH CHECK ((<owner rule>) OR public.is_service_request());
```

- `public.current_user_id()` reads `app.user_id`. The request transaction sets
  it with `set_config(..., true)`, so it cannot leak to the next borrower of a
  pooled connection.
- `public.is_service_request()` reads `app.service`. Only
  `withServiceAccess()` in `server/_core/userScope.ts` sets it: inside a
  request it opens a savepoint, sets the flag, runs the callback and sets the
  flag back to `off` before the savepoint is released; outside a request it
  opens its own transaction. The flag never outlives that window.
- Owner rule by table: `"userId"` for most tables, `"ownerId"` for
  `attachments`, `"reporterId"` for `commons_moderation_reports`, `"actorId"`
  for `commons_moderation_actions`, and both `"followerId"`/`"followingId"`
  (or `"blockerId"`/`"blockedId"`) for `social_follows` and
  `commons_user_blocks`.

Tables with an owner policy after this pass (31):

- Phase 2: `offline_entitlements`, `library_shelf`, `legal_acceptances`,
  `flashcard_reviews`, `support_tickets`, `commons_saved_items`,
  `commons_saved_collections`.
- Phase 2b: `auth_sessions`, `notifications`, `commons_notification_prefs`,
  `enrollments`, `course_enrollments`, `lesson_progress`,
  `practice_submissions`, `contest_registrations`, `event_registrations`,
  `kahoot_registrations`, `post_votes`, `commons_poll_votes`, `social_follows`,
  `commons_user_blocks`, `commons_thread_followers`,
  `commons_typing_indicators`, `github_connections`, `github_oauth_states`,
  `discord_connections`, `discord_oauth_states`, `attachments`, `reports`,
  `commons_moderation_reports`, `commons_moderation_actions`.

Cross-user call sites that now use the service context (the code marks each
with a `// service` comment):

| Area | File |
| --- | --- |
| Session lookup before sign-in, CSRF hash, issue and revoke | `_core/sessions.ts`, `_core/sdk.ts` |
| A notice or preference for another member | `notifications.ts` |
| GitHub and Discord OAuth hand-off, connection lookup | `_core/github.ts`, `_core/discord.ts`, `ecosystem.ts` |
| Counts, leaderboards, follow lists, activity feed, vote totals | `routers.ts`, `learning.ts` |
| Attachment list, download and admin review | `ecosystem.ts` |
| Moderation reports and actions, bot reports | `routers.ts`, `bots.ts` |
| Coach reading one attempt by id | `_core/coachStream.ts` |
| Seed task | `seed/index.ts` |

No private table keeps `app_access` after this pass. The tRPC layer still
authorises each action as before; RLS is the second line of defence.

### Connection pool under load

One authenticated request now holds one pooled connection for the length of
its transaction. That is safe only if the pool cannot be taken over:

- `server/db.ts` keeps `DB_POOL_MAX` (default 10) connections.
- `server/_core/userScope.ts` lets at most `DB_POOL_MAX - 2` (default 8)
  request transactions run at once. Two connections stay free for one-off
  queries.
- A surplus request waits in a queue for `DB_TX_WAIT_MS` (default 10 s) and
  then fails with `SERVICE_UNAVAILABLE`, so it never waits forever.
- Each request transaction sets `statement_timeout` (default 30 s) and
  `idle_in_transaction_session_timeout` (default 120 s), so a stuck request
  gives its connection back instead of holding it.
- `dbTransactionStats()` reports the current and peak number of transactions;
  `tests/rls-user-scope.test.ts` sends 40 parallel requests and asserts that
  the peak never passes the limit, that every request returns its own rows and
  that the queue drains.

Roll back phase 2b by dropping `is_service_request()` and `current_user_id()`
(which drops the owner policies) and re-creating `app_access` with migration
0012's policy shape.

### Phase 3 - FORCE RLS

Not done. The 31 owner tables are candidates for the app role, but migrations
and emergency queries run as `postgres` (the table owner), and FORCE RLS would
make those read 0 rows. It needs an owner-side policy first.

### Phase 4 - regression guard

Add `node scripts/rls-coverage.mjs` to CI. It exits 1 when a new table has no
policy, so a migration cannot silently add an uncovered table.

## New table checklist

When a migration adds a table:

1. `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`
2. Add a policy for `mangucodes_app` (or the owner policy, after phase 2).
3. `GRANT SELECT, INSERT, UPDATE, DELETE ... TO mangucodes_app;`
4. Run `node scripts/rls-coverage.mjs`.

Default privileges in migration 0012 cover grants for future tables, but RLS
policies are not inherited, so step 2 is still manual.

## Operational notes

- Migrations still run as `postgres`; `mangucodes_app` has no DDL rights.
- The `postgres` credential stays for migrations and emergency access. Rotate it
  if it leaks.
- App-role password changes need a Railway variable update and a redeploy.
- If a request fails with `permission denied` or an empty result after a
  migration, check `scripts/rls-coverage.mjs` first.
