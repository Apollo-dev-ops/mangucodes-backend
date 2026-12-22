-- Phase 0.1 R-16: make security_audit_log append-only for the runtime role.
--
-- Problem
--   Migration 0010 created the table. Migration 0012 gave `mangucodes_app`
--   `SELECT, INSERT, UPDATE, DELETE` on every public table and one permissive
--   `app_access` policy. So a runtime request could rewrite or erase audit
--   rows, which destroys the value of the audit trail.
--
-- Target privilege model for `mangucodes_app`
--   SELECT    yes  (read the trail)
--   INSERT    yes  (append an event)
--   UPDATE    no
--   DELETE    no
--   TRUNCATE  no
--   REFERENCES no
--   TRIGGER   no
--
-- What this migration does
--   1. Fails loudly if the table is missing (apply 0010 first).
--   2. Moves ownership away from the runtime role if it ever held it, so the
--      role cannot bypass its own grants as table owner.
--   3. Replaces `app_access` (FOR ALL) with two command policies:
--      `audit_read` FOR SELECT and `audit_append` FOR INSERT. A later grant
--      mistake alone therefore still cannot allow UPDATE or DELETE.
--   4. Revokes every table privilege, from PUBLIC and from `mangucodes_app`,
--      then grants back only SELECT and INSERT.
--
-- Not covered here
--   The table owner and any superuser can still change rows. That is the
--   controlled retention path, not an application path: no server code updates
--   or deletes audit rows (see server/_core/auditLog.ts, which only inserts).
--   A future retention job must run as a separate owner role and must delete by
--   age, in batches, with its own audit record. The sequence privilege for the
--   serial column is unchanged (GRANT USAGE, SELECT on all sequences, 0012).
--
-- Idempotent: safe to run more than once.
--
-- Forward-only. Do not roll this back in production. If the runtime role ever
-- must change audit rows for a data repair, do it as the table owner, in a
-- reviewed, logged operation, not by restoring UPDATE and DELETE to the app.
-- Local rollback for development only:
--   DROP POLICY IF EXISTS audit_read ON public.security_audit_log;
--   DROP POLICY IF EXISTS audit_append ON public.security_audit_log;
--   CREATE POLICY app_access ON public.security_audit_log
--     FOR ALL TO mangucodes_app USING (true) WITH CHECK (true);
--   GRANT SELECT, INSERT, UPDATE, DELETE ON public.security_audit_log
--     TO mangucodes_app;

DO $$
DECLARE
  owner_name text;
BEGIN
  SELECT r.rolname
    INTO owner_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_roles r ON r.oid = c.relowner
   WHERE n.nspname = 'public' AND c.relname = 'security_audit_log';

  IF owner_name IS NULL THEN
    RAISE EXCEPTION 'security_audit_log is missing; apply migration 0010 first';
  END IF;

  IF owner_name IN ('mangucodes_app', 'anon', 'authenticated') THEN
    EXECUTE format('ALTER TABLE public.security_audit_log OWNER TO %I', current_user);
    RAISE NOTICE 'security_audit_log ownership moved from % to %', owner_name, current_user;
  END IF;

  EXECUTE 'ALTER TABLE public.security_audit_log ENABLE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS app_access ON public.security_audit_log';
  EXECUTE 'DROP POLICY IF EXISTS audit_read ON public.security_audit_log';
  EXECUTE 'DROP POLICY IF EXISTS audit_append ON public.security_audit_log';
  EXECUTE 'CREATE POLICY audit_read ON public.security_audit_log '
          'FOR SELECT TO mangucodes_app USING (true)';
  EXECUTE 'CREATE POLICY audit_append ON public.security_audit_log '
          'FOR INSERT TO mangucodes_app WITH CHECK (true)';
END $$;

-- Clear every table privilege, then grant back the append-only pair. This also
-- removes any column-level grant and any REFERENCES or TRIGGER privilege.
REVOKE ALL PRIVILEGES ON TABLE public.security_audit_log FROM PUBLIC;
REVOKE ALL PRIVILEGES ON TABLE public.security_audit_log FROM mangucodes_app;
GRANT SELECT, INSERT ON TABLE public.security_audit_log TO mangucodes_app;
