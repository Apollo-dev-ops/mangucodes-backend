-- P3-03: shared rate limit counters.
--
-- One row per key and window. Two server processes increment the same row, so
-- the limit holds across instances, and a restart no longer clears it.
--
-- Rollback:
--   DROP TABLE IF EXISTS rate_limit_counters;
--
-- Notes:
-- - Old rows are removed by the server once a day; this migration keeps none.
-- - The table is server-only. It is written through the API connection, which
--   bypasses RLS, so no policy is added.

CREATE TABLE IF NOT EXISTS rate_limit_counters (
  "key" varchar(200) NOT NULL,
  "windowStart" timestamp NOT NULL,
  "count" integer DEFAULT 0 NOT NULL,
  CONSTRAINT rate_limit_counters_window_unique UNIQUE ("key", "windowStart")
);

CREATE INDEX IF NOT EXISTS rate_limit_counters_window_start_idx
  ON rate_limit_counters ("windowStart");

ALTER TABLE rate_limit_counters ENABLE ROW LEVEL SECURITY;
