-- Storage cost protection for the two Cloudflare R2 buckets.
--
-- Adds two server-only counter tables. They hold the application's own
-- estimate of stored bytes and monthly operations, so the app can stay under
-- the R2 free allowance. Cloudflare's dashboard stays the authoritative
-- source; these tables never read it.
--
-- Rollback:
--   DROP TABLE IF EXISTS storage_operation_counters;
--   DROP TABLE IF EXISTS storage_usage_counters;
--
-- Notes:
-- - The tables are server-only, but the runtime role `mangucodes_app` does not
--   bypass RLS (migration 0012 removed BYPASSRLS). RLS without a policy would
--   deny every read and write, and every upload would then fail closed. So the
--   migration adds the same permissive `app_access` policy that
--   `rate_limit_counters` has, and names only the runtime role.
-- - No existing table or row is changed. No data is migrated.
-- - Idempotent: safe to run more than once.

CREATE TABLE IF NOT EXISTS storage_usage_counters (
  "bucket" varchar(128) NOT NULL,
  "scope" varchar(80) NOT NULL,
  "bytesUsed" bigint DEFAULT 0 NOT NULL,
  "updatedAt" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT storage_usage_counters_bucket_scope_unique UNIQUE ("bucket", "scope")
);

CREATE TABLE IF NOT EXISTS storage_operation_counters (
  "bucket" varchar(128) NOT NULL,
  "periodStart" timestamp NOT NULL,
  "classA" bigint DEFAULT 0 NOT NULL,
  "classB" bigint DEFAULT 0 NOT NULL,
  "uploads" bigint DEFAULT 0 NOT NULL,
  "downloads" bigint DEFAULT 0 NOT NULL,
  "deletes" bigint DEFAULT 0 NOT NULL,
  "multipart" bigint DEFAULT 0 NOT NULL,
  "blocked" bigint DEFAULT 0 NOT NULL,
  CONSTRAINT storage_operation_counters_bucket_period_unique UNIQUE ("bucket", "periodStart")
);

ALTER TABLE storage_usage_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage_operation_counters ENABLE ROW LEVEL SECURITY;

-- The runtime role keeps access when it exists (local and CI databases).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mangucodes_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE ON storage_usage_counters TO mangucodes_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE ON storage_operation_counters TO mangucodes_app';
    -- Without this policy, RLS denies the runtime role and every upload fails.
    EXECUTE 'DROP POLICY IF EXISTS app_access ON storage_usage_counters';
    EXECUTE 'CREATE POLICY app_access ON storage_usage_counters FOR ALL TO mangucodes_app USING (true) WITH CHECK (true)';
    EXECUTE 'DROP POLICY IF EXISTS app_access ON storage_operation_counters';
    EXECUTE 'CREATE POLICY app_access ON storage_operation_counters FOR ALL TO mangucodes_app USING (true) WITH CHECK (true)';
  END IF;
END
$$;

-- The Supabase API roles gain access by default on some projects. These tables
-- are server-only, so those roles must stay at default deny.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON storage_usage_counters, storage_operation_counters FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON storage_usage_counters, storage_operation_counters FROM authenticated';
  END IF;
END
$$;
