-- P3-14: unique channel slug.
--
-- `commons.channels.create` accepted any slug, so two channels could share one.
-- A unique index makes the database the last line of defence, matching the
-- membership indexes from migration 0005.
--
-- Run only after this query returns no rows:
--
--   SELECT slug, count(*) FROM commons_channels GROUP BY slug HAVING count(*) > 1;
--
-- If duplicates exist, this migration fails and creates nothing. Resolve the
-- duplicates by hand, then re-run. Re-running it is safe once the index exists.
--
-- Run with the migration user, never with the runtime role. Do not re-run
-- migrations 0005, 0006 or 0007.
--
-- Rollback:
--   DROP INDEX IF EXISTS commons_channels_slug_unique;

CREATE UNIQUE INDEX IF NOT EXISTS commons_channels_slug_unique
  ON commons_channels (slug);
