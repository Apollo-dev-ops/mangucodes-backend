-- 0049: record the role-membership grant that lets `postgres` (the migration
-- and emergency role) SET ROLE to `mangucodes_app` (the runtime role) for
-- local RLS verification. Idempotent: re-running the grant is a no-op.
--
-- Applied to the shared Supabase instance on 2026-12-30.

GRANT mangucodes_app TO postgres WITH SET TRUE, INHERIT TRUE;

-- Rollback (run manually if the grant must be removed):
-- REVOKE SET OPTION FOR mangucodes_app FROM postgres;
-- REVOKE INHERIT OPTION FOR mangucodes_app FROM postgres;
