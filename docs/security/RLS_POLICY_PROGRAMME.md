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
| Migration | `drizzle/migrations/0012_rls_app_role_policies.sql` (applied local + production) |
| Coverage check | `node scripts/rls-coverage.mjs` (exit 0 = covered) |

Policy shape on every table:

```sql
CREATE POLICY app_access ON public."<table>"
  FOR ALL TO mangucodes_app USING (true) WITH CHECK (true);
```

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
| Server only | `rate_limit_counters`, `security_audit_log`, `bot_tokens`, `model_versions`, `seed_meta` | app role only | app role only |

### Phase 2 - per-user policies

Per-user policies need the database to know the caller. The app uses one
connection pool, so the user id must be set per transaction:

```sql
begin;
select set_config('app.user_id', '42', true);
-- queries here
commit;
```

That needs a Drizzle transaction wrapper that sets the id before the first
statement of every request. Do it in this order:

1. Add a `currentUserId()` SQL helper that reads `current_setting('app.user_id', true)`.
2. Replace `app_access` with `owner_access` (`USING (userId = currentUserId())`)
   on the user-private class only, and keep `app_access` on public content.
3. Run the full test suite against a local database, then a read-only parity
   check in production before the switch.
4. Roll back by dropping `owner_access` and re-adding `app_access`.

### Phase 3 - FORCE RLS

After phase 2, enable `FORCE ROW LEVEL SECURITY` on `auth_sessions`,
`github_connections`, `bot_tokens` and `support_tickets` so even the table owner
is subject to policy.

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

## Status update 2026-12-30

- Migration 0048 enables FORCE ROW LEVEL SECURITY on auth_sessions,
  github_connections, bot_tokens, support_tickets and the owner-access commons
  tables (typing_indicators, user_blocks, notification_prefs, saved_items,
  saved_collections, thread_followers, poll_votes, moderation_reports,
  moderation_actions).
- Coverage verified by scripts/rls-coverage.mjs (exit 0) and
  tests/commons-rls.test.ts (6/6 pass, SET ROLE mangucodes_app).

## Status update 2026-12-30 (Phase 2 membership-scoped RLS)

- Migration `drizzle/migrations/0050_member_scoped_rls_commons.sql` applied to the
  production database. Replaces the `app_access` policy on the 13 shared-content
  commons tables with per-command `member_*` policies scoped to community,
  channel and conversation membership. SECURITY DEFINER helper functions
  (`rls_is_community_member`, `rls_is_community_manager`, `rls_is_channel_member`,
  `rls_can_read_channel`, `rls_is_conversation_member`, `rls_can_read_conversation`)
  are owned by postgres and bypass RLS to avoid policy recursion.
- Cross-user reads (admin lists, discover, search, bot posting, relay workers,
  attachment access) are wrapped in `withServiceAccess()` so the service flag is
  set inside the request transaction. Verified by `tsc --noEmit` (0 errors) and
  the focused commons test suite.
- Tests: `tests/commons-rls.test.ts` extended to 12 cases (non-member sees 0
  messages, member sees own, public channel visible to anonymous, service sees
  all, fail-closed without context); `tests/commons-permissions.test.ts` 12/12;
  `tests/commons-saved-moderation-communities.test.ts` and
  `tests/commons-profile-privacy.test.ts` pass; `scripts/rls-coverage.mjs` exit 0.
- Membership scope: profiles readable by any signed-in user or service; communities
  public or member; channels public, channel member, or community manager;
  conversations, messages, reactions, threads gated by conversation/channel
  membership; discussions and polls gated by authorship, null conversation, or a
  readable conversation.

## Status update 2026-12-30 (Phase 2 closeout)

- Fresh-eyes review wrapped additional cross-user reads in `withServiceAccess()`:
  `server/rbac/router.ts` (member reads in assignRole, revokeRole, expiring),
  `server/routers.ts` (discover admin communities, search admin communities,
  communities.members).
- Browser check: dev server on port 3002 serves `/api/health` (ok: true) and the
  app shell; verified in the Cloud browser.
- Full test suite run under `mangucodes_app` (APP_DATABASE_URL): 94 files,
  799 tests pass after seeding local DB and adding the missing composite primary
  key to `idempotency_keys` (schema + local constraint).
- `drizzle/schema.ts`: added composite primary key (scope, key) to
  `idempotencyKeys` to match migration 0042.
- Local rate-limit and storage counters truncated after the run; test data cleaned.
- Phase 2 per-user policies complete; project ready to enter Phase 3 (FORCE RLS
  already applied by migration 0048; verification remains).

## Status update 2026-12-30 (Phase 3 FORCE RLS verification)

- Verified `FORCE ROW LEVEL SECURITY` is enabled on all 13 tables in
  `drizzle/migrations/0048_force_rls_commons_and_sensitive.sql`:
  `auth_sessions`, `github_connections`, `bot_tokens`, `support_tickets`,
  `commons_typing_indicators`, `commons_user_blocks`,
  `commons_notification_prefs`, `commons_saved_items`,
  `commons_saved_collections`, `commons_thread_followers`,
  `commons_poll_votes`, `commons_moderation_reports`,
  `commons_moderation_actions` (`relforcerowsecurity = true`).
- Full test suite under `mangucodes_app` passes: 94 files, 799 tests.
- Local rate-limit counters truncated after the run.
