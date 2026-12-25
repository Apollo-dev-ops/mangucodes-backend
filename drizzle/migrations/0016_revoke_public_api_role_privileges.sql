-- R-20: take every table privilege away from the Supabase API roles.
--
-- Finding (production, read-only catalog read, 2026-12-23)
--   `anon` and `authenticated` hold SELECT, INSERT, UPDATE, DELETE, TRUNCATE,
--   REFERENCES and TRIGGER on all 90 public tables (7 grants each, 630 rows in
--   information_schema.table_privileges). Supabase grants this by default.
--
--   Row-level security covers SELECT/INSERT/UPDATE/DELETE: both roles have no
--   policy, so those statements read and write nothing. Three things are not
--   covered:
--     * TRUNCATE ignores row-level security entirely. A single statement with
--       the public anon key and a SQL path would empty a table.
--     * REFERENCES lets a role attach a foreign key to a table it cannot read.
--     * TRIGGER lets a role attach a trigger that runs as the table owner.
--
--   ManguCodes does not use Supabase Auth and does not use the anon key from
--   the app or the server. The runtime role is `mangucodes_app`. So these
--   grants are unused attack surface.
--
-- What this migration does
--   1. Revokes every privilege on every table, sequence and function in
--      `public` from `anon` and `authenticated`.
--   2. Removes the default privileges that recreate those grants on each new
--      table created by the owner.
--   3. Grants nothing back. Realtime does not need table privileges; it uses
--      its own subscription role.
--
-- Not applied. Migration 0016 changes production grants, so it needs its own
-- approval and a rollback plan (see the deployment runbook, "Phase 3 grant
-- revocation"). Local and CI databases prove it is idempotent and that the
-- runtime role keeps working afterwards.
--
-- Idempotent: REVOKE of a missing privilege is a no-op.

DO $$
DECLARE
  api_role text;
  target record;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      RAISE NOTICE 'role % does not exist; skipping', api_role;
      CONTINUE;
    END IF;

    FOR target IN
      SELECT c.relname, c.relkind
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
    LOOP
      IF target.relkind = 'S' THEN
        EXECUTE format('REVOKE ALL PRIVILEGES ON SEQUENCE public.%I FROM %I', target.relname, api_role);
      ELSE
        EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM %I', target.relname, api_role);
      END IF;
    END LOOP;

    FOR target IN
      SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
    LOOP
      EXECUTE format('REVOKE ALL PRIVILEGES ON FUNCTION public.%I(%s) FROM %I', target.proname, target.args, api_role);
    END LOOP;

    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', api_role);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', api_role);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', api_role);
  END LOOP;
END
$$;

-- The runtime role must keep its own access; refine its grants to the least it
-- needs. These statements are already true in production and are repeated here
-- so the file is self-contained. Nothing is granted to anon or authenticated.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mangucodes_app') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA public TO mangucodes_app';
  END IF;
END
$$;
