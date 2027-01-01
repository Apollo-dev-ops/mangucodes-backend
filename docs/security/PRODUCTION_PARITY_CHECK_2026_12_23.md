# Production Parity Check — Read-Only, 2026-12-23

Scope: compare the live production database catalog to a freshly built local
schema (drizzle push from `drizzle/schema.ts` + migrations 0001-0016) and to the
expected production architecture. Strictly read-only against production: no
migration, push, DDL, DML, seed or deploy command was run. Local build used
DDL only on the throw-away `parity_build` database.

Repositories: `Apollo-dev-ops/mangucodes-backend`, `Apollo-dev-ops/mangucodes-app`.
Branch: `phase-3/reliability-and-operations`.

Evidence classes used: PRODUCTION READ-ONLY, LOCAL BUILD, DOCUMENTED.

## 1. Connection and identity (PRODUCTION READ-ONLY)

Check: `select current_database(), current_user, version()` and role flags.
Expected: database `postgres`, PostgreSQL 17.x, connected role `postgres`,
`rolbypassrls = true`.
Actual: database `postgres`, PostgreSQL 17.12, role `postgres`,
`rolbypassrls = true`, `rolsuper = false`.
Result: PASS.

## 2. Tables, RLS and FORCE RLS (PRODUCTION READ-ONLY vs LOCAL BUILD)

Check: count rows in `pg_class` where `relkind='r'` and `nspname='public'`;
RLS via `relrowsecurity`; FORCE RLS via `relforcerowsecurity`.
Expected: 90 tables, RLS on all, FORCE RLS off (per `RLS_POLICY_PROGRAMME.md`).
Actual: 90 tables, RLS on 90, RLS off 0, FORCE RLS on 0.
Result: PASS.

Fresh local build (same query): 90 tables, RLS on 90, FORCE RLS on 0.
Result: PASS (no table-level difference).

## 3. Columns

Check: compare `information_schema.columns` (table, column, data type,
nullability) between production and the local build.
Expected: identical.
Actual: 693 columns on each side; 0 production-only, 0 local-only.
Result: PASS.

## 4. Indexes

Check: compare `pg_indexes.indexname` for `schemaname='public'`.
Expected: identical.
Actual: production 191, local 192. Production is missing
`rate_limit_counters_window_start_idx` (defined in migration 0006).
Result: FAIL — one index missing in production.

## 5. Constraints

Check: compare `pg_constraint` names/types for `connamespace = public`.
Expected: identical primary keys and unique constraints.
Actual: primary keys 89 and unique constraints 9 on both sides; 0 name
differences for contype `p`/`u`/`f`/`c`. The `contype='n'` (NOT NULL)
entries exist only in the local build because it runs PostgreSQL 19; production
runs 17. This is a server-version difference, not a schema difference.
Result: PASS for PK/unique/FK/check; INCONCLUSIVE only for NOT NULL
catalog representation (environment, not schema).

## 6. Sequences

Check: count `pg_class` with `relkind='S'` in `public`.
Expected: 88.
Actual: 88 on both sides.
Result: PASS.

## 7. Functions

Check: list `pg_proc` in `public`.
Expected from migrations 0013/0014: `current_user_id`, `is_service_request`.
Actual production: `current_user_id`, `is_service_request`,
`rls_auto_enable` (3). Local build: `current_user_id`, `is_service_request`
(2).
`rls_auto_enable` is a Supabase-managed event-trigger function, not defined in
this repository's migrations. Its presence in production only is expected.
Result: PASS for repository functions; the extra Supabase function is
environment, not a regression.

## 8. Triggers

Check: count non-internal triggers on `public` tables.
Expected: 0 (no migration creates a trigger).
Actual: 0 on both sides.
Result: PASS.

## 9. Policies

Check: count and group `pg_policy` in `public`.
Expected from migrations 0012-0015 plus 0003/0004: 31 `owner_access`,
58 `app_access`, 2 audit policies, 9 `public read`.
Actual production: 31 `owner_access`, 58 `app_access`, `audit_read`,
`audit_append` = 91 total. No `public read` policy.
Actual local build: 31 `owner_access`, 58 `app_access`, `audit_read`,
`audit_append`, 9 `public read` = 100 total.
Result: FAIL — production is missing the 9 `public read` SELECT policies on
`commons_discussions`, `courses`, `flashcard_decks`, `kahoot_quizzes`,
`learning_paths`, `lessons`, `posts`, `problems`, `resources`. These were
created by migration 0003 and survived 0004 (which only removed them from the
Commons tables); they were dropped by the 2026-12-23 push and not restored
because the repair re-applied only 0010 and 0012-0015.

## 10. RLS coverage (PRODUCTION READ-ONLY)

Check: `scripts/rls-coverage.mjs`.
Expected: 90 tables, 0 without RLS, 0 without a policy for `mangucodes_app`,
exit 0.
Actual: 90 tables, 0 without RLS, 0 without a policy, exit 0.
Result: PASS.

## 11. Migration 0014 markers (PRODUCTION READ-ONLY)

Check: `scripts/verify-migration-0014.mjs`.
Expected: `current_user_id` and `is_service_request` exist, PUBLIC has no
EXECUTE, 31/31 `owner_access`, exit 0.
Actual: all checks PASS, exit 0.
Result: PASS.

## 12. Migration markers 0007-0011, 0015 (PRODUCTION READ-ONLY)

Checks:
- 0007: `commons_conversations.dmKey` column and unique index present → PASS.
- 0008: `commons_channels_slug_unique` index present → PASS.
- 0009: `auth_sessions.lastUsedAt` and `deviceLabel` columns present → PASS.
- 0010: `security_audit_log` table present → PASS.
- 0011: `auth_sessions.csrfTokenHash` column present → PASS.
- 0015: `audit_read` and `audit_append` policies present → PASS.

## 13. security_audit_log (PRODUCTION READ-ONLY)

Check: catalog (structure, owner, RLS, policies, grants, row count) plus the
documented append-only verification.
Expected: 8 columns as in migration 0010; owner `postgres`; RLS on; policies
`audit_read` (SELECT) and `audit_append` (INSERT); `mangucodes_app` holds
SELECT + INSERT only; PUBLIC holds nothing; 0 rows.
Actual: 8 columns match; owner `postgres`; RLS on, FORCE RLS off; policies
`audit_read` (SELECT) and `audit_append` (INSERT); `mangucodes_app` SELECT +
INSERT only; PUBLIC 0 grants; 0 rows.
Append-only behaviour was verified earlier as `mangucodes_app` (local,
`scripts/audit-log-immutability.mjs`, exit 0); it was not re-run against
production in this pass to keep the check strictly read-only.
Result: PASS (catalog); append-only behaviour INCONCLUSIVE in production this
pass (verified on the local runtime role and documented).

## 14. Privileges (PRODUCTION READ-ONLY)

Check: `information_schema` table/function/sequence grants per role, plus
`pg_roles` flags.

| Role | Table grants | Function grants | Sequence grants | bypassrls/superuser |
|---|---|---|---|---|
| PUBLIC | 0 | 1 (`rls_auto_enable`) | 0 | n/a |
| anon | 630 | 3 (`rls_auto_enable`, `current_user_id`, `is_service_request`) | 88 | false/false |
| authenticated | 630 | 3 (same) | 88 | false/false |
| mangucodes_app | 358 | 2 (`current_user_id`, `is_service_request`) | 88 | false/false |

Difference between 358 and 630: `mangucodes_app` holds the four DML
privileges it actually uses (SELECT/INSERT/UPDATE/DELETE, and only SELECT +
INSERT on `security_audit_log`), 358 in total. `anon`/`authenticated` hold
all seven default Supabase API privileges (SELECT, INSERT, UPDATE, DELETE,
TRUNCATE, REFERENCES, TRIGGER) on every table, 630 in total. The extra three
(TRUNCATE, REFERENCES, TRIGGER) are dangerous: TRUNCATE bypasses row-level
security, REFERENCES lets a role attach a foreign key, TRIGGER lets a role
attach a trigger that runs as the table owner. Migration 0016 removes them.
Result: PASS for recording the state; 0016 remains unapplied (see section 16).

## 15. Realtime publication (PRODUCTION READ-ONLY)

Check: `pg_publication` and `pg_publication_tables`.
Expected: private Commons tables are not published; Supabase-managed
`messages` publication may exist.
Actual: `supabase_realtime` has 0 members; `supabase_realtime_messages_publication`
has 1 member (`realtime.messages`, Supabase-managed).
Result: PASS — no private application table is published.

## 16. Migration 0016 status (PRODUCTION READ-ONLY)

Check: `scripts/public-role-privileges.mjs`.
Expected: exit 1, 1260 table grants (630 per role) while unapplied.
Actual: exit 1, 1260 table grants, 6 function grants, anon/authenticated hold
full privileges on all 90 tables.
Result: PASS (confirms 0016 is NOT applied).

## 17. HTTP endpoints (PRODUCTION)

Checks:
- `GET https://mangucodes-backend-production.up.railway.app/api/health`
  → HTTP 200, body `{"ok":true,...}`, `X-Request-Id` present.
- `GET .../api/auth/me` (no session) → HTTP 401.

Result: PASS.

## 18. Differences from the previous restoration report

The previous report recorded: 90 tables, 0 without RLS, 91 policies,
`mangucodes_app` 358 grants, anon/authenticated 630/630, 0014 markers pass,
health 200, auth/me 401, 0016 not applied. All of those are confirmed again.

New findings from this fresh check:
1. Production is missing 9 `public read` SELECT policies (migration 0003 net of
   0004). The repair re-applied only 0010 and 0012-0015.
2. Production is missing the index `rate_limit_counters_window_start_idx`
   (migration 0006). The repair did not re-apply 0006.
3. Columns, primary keys, unique constraints, sequences and triggers are
   otherwise identical to a fresh build.
4. `rls_auto_enable` (Supabase-managed) is present in production only; this is
   environment, not a regression.

No other drift was found. The 12 lost `security_audit_log` rows remain
permanently lost (no point-in-time recovery).

## 19. Remaining risks and required approvals

1. Missing 9 `public read` policies and 1 index: restore by re-applying the
   relevant statements from migrations 0003 (net of 0004) and 0006 as the owner.
   Low risk, read-only-facing. Required approval: owner.
2. R-20: apply migration 0016 to revoke all privileges from `anon` and
   `authenticated`. Required approval: owner confirms no external client uses
   the anon key. Runbook: `MIGRATION_0016_REVIEW_AND_RUNBOOK.md`.
3. Supabase Pro / point-in-time recovery: paid owner decision. Without it the
   worst case is one day of member data lost (demonstrated in small by this
   incident).
4. R-11: no security alert destination configured.
5. R-17: the app lacks migrations 0013-0016, `userScope.ts`, `health.ts` and
   `backgroundWorkers.ts` (port plan needed).
6. R-21 (audit retention job) and R-15 remain deferred.

This report is not a release approval. Production is not declared fully secure
on the basis of RLS counts or HTTP status codes alone; the missing policies and
index above must be restored first.
"