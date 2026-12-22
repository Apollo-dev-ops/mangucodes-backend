-- F-01: RLS coverage for the least-privilege runtime role.
--
-- Purpose
--   The runtime role `mangucodes_app` (NOSUPERUSER, NOBYPASSRLS) can only read
--   a table when a policy allows it. Before this migration 81 of 90 public
--   tables had RLS enabled but no policy, so the role read 0 rows and the app
--   could not switch away from `postgres`.
--
-- What this migration does
--   1. Creates `mangucodes_app` as NOLOGIN if it does not exist. A later,
--      separate step sets LOGIN and a password from a secret. No password is
--      ever written in this file.
--   2. Enables RLS on every public table.
--   3. Adds one permissive policy `app_access` for `mangucodes_app` on every
--      public table. Only that role is named, so `anon` and `authenticated`
--      keep their current default-deny posture.
--   4. Grants table and sequence privileges to `mangucodes_app`, plus default
--      privileges for tables created later.
--
-- Scope and limits
--   These policies are role-scoped, not per-user: the API server still
--   authorises each request in tRPC. Their job is to remove BYPASSRLS from the
--   runtime role without breaking it. Per-user policies are Phase 4 work; see
--   docs/security/RLS_POLICY_PROGRAMME.md.
--
-- Idempotent: safe to run more than once.
-- Rollback:
--   DO $$ DECLARE r record; BEGIN
--     FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n
--              ON n.oid = c.relnamespace
--              WHERE c.relkind = 'r' AND n.nspname = 'public' LOOP
--       EXECUTE format('DROP POLICY IF EXISTS app_access ON public.%I', r.relname);
--     END LOOP;
--   END $$;
--   Rollback returns the runtime role to default-deny. Only do it if you also
--   switch DATABASE_URL back to a BYPASSRLS role.

DO $$
DECLARE
  target record;
BEGIN
  -- Create the role only when it is missing. Altering an existing role needs
  -- CREATEROLE, which the Supabase `postgres` connection does not hold. Check
  -- an existing role with scripts/rls-coverage.mjs (it prints bypassrls).
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mangucodes_app') THEN
    CREATE ROLE mangucodes_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;

  FOR target IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'r' AND n.nspname = 'public'
    ORDER BY c.relname
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', target.relname);

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = target.relname
        AND policyname = 'app_access'
    ) THEN
      EXECUTE format(
        'CREATE POLICY app_access ON public.%I FOR ALL TO mangucodes_app USING (true) WITH CHECK (true)',
        target.relname
      );
    END IF;

    EXECUTE format(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO mangucodes_app',
      target.relname
    );
  END LOOP;
END $$;

GRANT USAGE ON SCHEMA public TO mangucodes_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO mangucodes_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO mangucodes_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO mangucodes_app;
