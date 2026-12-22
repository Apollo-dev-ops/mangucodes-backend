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

Tables that still keep `app_access` (role-scoped, not per-user) and why:

| Table | Reason |
| --- | --- |
| `auth_sessions` | The session token is looked up before the user is known |
| `notifications`, `commons_notification_prefs` | The server writes a notice for another user |
| `enrollments`, `lesson_progress`, `practice_submissions`, `contest_registrations`, `event_registrations`, `kahoot_registrations` | Leaderboards and counts read every user's rows |
| `post_votes`, `user_follows`, `commons_user_blocks`, `commons_typing_indicators` | Feeds, counts and presence read across users by design |
| `github_connections`, `discord_connections`, OAuth state tables | The OAuth callback looks the state up before the user is known |
| `attachments`, `reports`, `commons_moderation_*` | Admin and moderator views read every user's rows |

These need an explicit service context (`app.service`) split at the few
genuine cross-user call sites. That split is the next pass; until then the tRPC
layer authorises those rows.

Roll back phase 2 by dropping `current_user_id()` (which drops the owner
policies) and re-creating `app_access` with migration 0012's policy shape.

### Phase 3 - FORCE RLS

Not done. `support_tickets` now has an owner policy, so it is a candidate. The
other three are not: `auth_sessions` and `github_connections` still need the
pre-auth lookup, and `bot_tokens` is a server-only table. FORCE RLS would also
make migrations and emergency queries as `postgres` (the table owner) read 0
rows, so it needs an owner-side policy first.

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
