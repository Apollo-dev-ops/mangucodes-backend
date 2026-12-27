-- R-01: make the least-privilege runtime role login-capable.
--
-- Problem
--   Migration 0012 created `mangucodes_app` as NOLOGIN, on the assumption that
--   a later step would enable LOGIN and set a password from a secret. Until
--   that step runs, the runtime cannot connect as `mangucodes_app` and keeps
--   using a BYPASSRLS role (postgres/mangu), which defeats every RLS policy.
--
-- What this migration does
--   1. Enables LOGIN on `mangucodes_app` if the role exists. It never sets a
--      password: the password is a secret and must be applied out of band with
--      `ALTER ROLE mangucodes_app WITH PASSWORD '<secret>'` (see the deployment
--      runbook). A role with LOGIN but no password cannot authenticate over a
--      password connection, so a missing secret fails closed instead of
--      silently granting access.
--   2. Re-asserts the least-privilege flags (NOSUPERUSER, NOBYPASSRLS,
--      NOCREATEDB, NOCREATEROLE, NOINHERIT) so an accidental upgrade of the
--      role is reverted on the next migration run.
--
-- Idempotent: safe to run more than once.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mangucodes_app') THEN
    EXECUTE 'ALTER ROLE mangucodes_app WITH LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT';
  END IF;
END $$;
