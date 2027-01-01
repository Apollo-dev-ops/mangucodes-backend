# Incident Report — Production `drizzle-kit push`, 2026-12-23

Severity: Critical (production data loss and loss of a security control)
Status: Repaired, verified, cause fixed. Data loss is permanent.
Author: this operation, on instruction to prove recovery (R-07).

## 1. What happened

While preparing the R-07 restore drill I ran:

```
DATABASE_URL=postgresql://127.0.0.1:55432/restore_drill \
  ./node_modules/.bin/drizzle-kit push --force
```

`drizzle.config.ts` at that time read `SUPABASE_DATABASE_URL ?? DATABASE_URL`.
The shell already had `SUPABASE_DATABASE_URL` set to production, so the command
ignored the local `DATABASE_URL` and pushed the repository schema to the
production database with `--force`.

Observed effects on production:

1. `public.security_audit_log` was dropped. It is created by migration `0010`
   and is not in `drizzle/schema.ts`, so `push` treated it as an unknown table.
2. All row-level security policies were dropped (policy count fell to 0 before
   repair).
3. Table data was not changed by the push itself. Row counts read after the
   incident match the earlier baseline (for example `users` 11).

## 2. What was lost

- **12 `security_audit_log` rows**, the CSRF, auth and rejection events
  recorded before 2026-12-23. They cannot be recovered: the Supabase project is
  on the Free plan with daily backups and no point-in-time recovery, and no
  verified snapshot older than the drop exists in this workspace.
- Nothing else. Every other table, column, constraint, index, function and
  sequence was compared with a database built from the repository schema:
  89/89 base tables, 0 column differences, 0 index differences, 0 constraint
  differences in production, 12 triggers and 3 functions present
  (`current_user_id`, `is_service_request`, `rls_auto_enable`).

## 3. Repair

Executed as the owner role, forward only:

1. `drizzle/migrations/0010_security_audit_log.sql` — recreate the table.
2. `drizzle/migrations/0012_rls_app_role_policies.sql`, `0013`, `0014` —
   restore RLS coverage and the per-user and service-context policies.
3. `drizzle/migrations/0015_security_audit_log_append_only.sql` — restore
   `audit_read`/`audit_append` and the `SELECT, INSERT`-only grant.

Verification after repair (PRODUCTION READ-ONLY):

| Check | Result |
|---|---|
| `scripts/rls-coverage.mjs` | 90 public tables, 0 without RLS, 0 without a policy, exit 0 |
| `scripts/verify-migration-0014.mjs` | 31/31 tables with `owner_access`, PUBLIC has no EXECUTE, exit 0 |
| Policies | 91 |
| Audit table | present, RLS on, owner `postgres`, policies `audit_read` (SELECT) and `audit_append` (INSERT) for `mangucodes_app` only |
| `mangucodes_app` table grants | 358 |
| `anon` / `authenticated` table grants | 630 / 630 — the documented R-20 baseline, unchanged |
| `GET /api/health` | 200 |
| `GET /api/auth/me` | 401 |

Limits of the repair:

- The repair restores the policy set defined by migrations `0012`–`0015`. Any
  policy created outside those migrations before the incident cannot be proven
  identical; the coverage script and the 0014 marker check both pass.
- The 12 lost audit rows are gone. Future alerts cannot cover the gap.

## 4. Root cause and permanent fix

`drizzle.config.ts` trusted whichever URL the environment happened to hold, and
`push --force` deletes objects it does not know. Production schema is supposed
to change only through reviewed SQL migrations.

`drizzle.config.ts` now refuses any non-loopback host unless
`ALLOW_REMOTE_DRIZZLE=1` is set deliberately. Tested: with the production URL
in `SUPABASE_DATABASE_URL`, `drizzle-kit generate` exits 1 with

> Refusing to run drizzle-kit against the remote host "aws-1-eu-west-1.pooler.supabase.com".

The same pattern already exists for the test suite
(`server/_core/testDatabaseGuard.ts`). It stopped the app test run in this
operation from touching production, and it is the model the drizzle guard now
follows.

## 5. Process changes in this operation

1. Never run `drizzle-kit push` or `migrate` against a shared database. Use the
   reviewed SQL files with an explicit `ON_ERROR_STOP` connection.
2. Never rely on a shell variable that may hold production. Pass the local URL
   both as `SUPABASE_DATABASE_URL` and `DATABASE_URL` for local work, and check
   the host before a schema command.
3. Build a drill destination from an empty database. A destination that holds a
   table outside the schema makes `push` ask about a rename and abort with
   exit 0 when stdin is not a terminal — a silent no-op.
4. Read the host of every database command before running it.

## 6. What this incident says about R-07

The recovery position is worse than the earlier R-07 note implied: a real,
small data loss occurred, and it could not be undone. A 12-row loss was
survivable; a 24-hour loss of member data on the Free plan would not be. This
raises the priority of the PITR decision and is recorded in
`R07_RECOVERY_EXERCISE_REPORT.md`.
