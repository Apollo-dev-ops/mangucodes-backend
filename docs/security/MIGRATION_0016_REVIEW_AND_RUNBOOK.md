# Migration 0016 — Independent Review and Production Runbook

Date: 2026-12-23
Migration: `drizzle/migrations/0016_revoke_public_api_role_privileges.sql`
Finding: R-20, High.
Status: reviewed, verified on an isolated database, **not applied to production**.

## 1. What the migration does

1. For each of `anon` and `authenticated`, revokes every privilege on every
   relation in `public` (`r`, `p`, `v`, `m`, `S`), every function in `public`,
   and the matching `ALTER DEFAULT PRIVILEGES` entries.
2. Grants nothing back to those roles.
3. Re-asserts `GRANT USAGE ON SCHEMA public` for `mangucodes_app`, which already
   holds it.

It is idempotent: revoking a missing privilege is a no-op.

## 2. Independent review

### 2.1 Is any direct client access legitimate?

- The app has no `supabase-js` client and no Supabase Auth user. It calls the
  Express/tRPC API; the client bundle contains no anon-key query path
  (**SOURCE**: `work/app` and `work/backend` — no `supabase-js` import, no
  `createClient(` against Supabase).
- Sessions are server cookies bound to `auth_sessions`, not Supabase JWTs
  (**SOURCE**: `server/_core/sessions.ts`).
- Realtime: the app does not open a Realtime channel; chat is server-mediated
  (**SOURCE**: `app/chat.tsx`, `server/commons/*`).
- Therefore the grants serve nothing in this code base.

**Residual risk (C-1 from the previous council):** a client build outside these
repositories that uses the anon key would break. The owner must confirm no such
client exists before applying. This is the one open precondition.

### 2.2 Privileges held today

| Role | Table grants | Notes |
|---|---|---|
| `anon` | 630 | 7 privileges × 90 tables (PRODUCTION READ-ONLY, 2026-12-23) |
| `authenticated` | 630 | same |
| `mangucodes_app` | 358 | the runtime role; unaffected by 0016 |

Why the 630 matters even with RLS on: TRUNCATE bypasses RLS, REFERENCES lets a
role attach a foreign key to a table it cannot read, and TRIGGER lets a role
attach a trigger that runs as the table owner.

### 2.3 Dependencies checked

| Area | Finding |
|---|---|
| Views / matviews | Revoked like tables; none is read by the anon path |
| Functions | `current_user_id`, `is_service_request`, `rls_auto_enable`. `PUBLIC` EXECUTE is already revoked by `0014` for the first two; 0016 revokes the api roles' EXECUTE |
| Sequences | Revoked; only `mangucodes_app` needs them and keeps its grants |
| Realtime | Supabase Realtime uses its own subscription role, not `anon` table grants on `public` |
| Security-definer functions | None in `public` depends on an api-role grant |
| Default privileges | Revoked, so a future table does not recreate the exposure |
| RLS | Unchanged; policies still name `mangucodes_app` only |
| Runtime role | Verified after the migration: 358 grants, rows still readable |

### 2.4 Forward and rollback behavior (ISOLATED DATABASE)

| Step | Command | Result |
|---|---|---|
| Seed the Supabase default | `grant all privileges on all tables/sequences in schema public to anon, authenticated` | 630 + 630 grants |
| Negative control | `DB_URL=<local> node scripts/public-role-privileges.mjs` | exit **1**, lists TRUNCATE/UPDATE/etc. on 90 tables |
| Apply 0016 | run the file | ok |
| Apply 0016 again | run the file | ok — idempotent |
| Check | same script | exit **0**, 0 table grants, 0 function grants |
| Runtime role | catalog + a `select` through the owner connection | `mangucodes_app` keeps 358 grants; data readable |
| Rollback | `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated;` | would restore DML only, never the default privileges |

Rollback restores only the privileges that are removed today and does not
recreate `REFERENCES`, `TRIGGER`, `TRUNCATE` or the default privileges. That is
deliberate: a consumer that suddenly needs TRUNCATE is a finding, not a rollback.

### 2.5 Test credibility

- The check reads the catalog, so it cannot pass on a mock.
- The negative control proves the check detects the defect.
- The same check runs in backend CI after `0016` is applied to the CI database
  (**SOURCE**: `.github/workflows/ci.yml`), so a regression fails the build.
- CI applies `0016` and then seeds the api roles before the check
  (step “Create the Supabase API roles and grant them everything”).

### 2.6 Verdict of the review

Safe to apply, subject to one approval precondition (no external anon-key
client). No schema change, no data change, catalog-only statements, measurable
in seconds.

## 3. Production runbook

Preconditions:

1. Owner confirms no client outside the two repositories uses the anon key or
   the Supabase Data API.
2. A maintenance note is posted; the app does not depend on these grants, so no
   downtime is expected.
3. The operator holds the owner connection string (`postgres.*`), not the
   runtime role.

Steps:

1. Record the before state:
   ```
   DB_URL=<owner> node scripts/public-role-privileges.mjs   # expect exit 1, 1260 grants
   ```
2. Apply the file as the owner, with fail-fast:
   ```
   psql "$OWNER_DATABASE_URL" -v ON_ERROR_STOP=1 -f drizzle/migrations/0016_revoke_public_api_role_privileges.sql
   ```
3. Verify:
   ```
   DB_URL=<owner> node scripts/public-role-privileges.mjs   # expect exit 0
   ```
4. Verify the app is unaffected:
   - `GET /api/health` → 200, `X-Request-Id` present.
   - `GET /api/auth/me` → 401 without a session.
   - `scripts/rls-coverage.mjs` → 0 tables without a policy, exit 0.
   - `scripts/verify-migration-0014.mjs` → exit 0.
5. Record the run: date, operator, before/after counts, script output.

Rollback (only if a real consumer is discovered):

```
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
```

Then open a finding to remove the consumer and re-apply 0016.

## 4. Residual risks after 0016

- Table ownership and superusers can still change data; that is the retention
  path (R-21), not an application path.
- The audit table is not in `drizzle/schema.ts`. A future `drizzle-kit push`
  against a database that holds it will treat it as an unknown table. The new
  guard in `drizzle.config.ts` refuses remote hosts, which removes the
  production case.
