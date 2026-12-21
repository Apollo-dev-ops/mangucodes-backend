-- P3-13: one direct conversation per participant pair.
--
-- `createDirect` used to insert a new conversation on every call, so a double
-- tap, a retry or a reversed order (B -> A) made a second thread for the same
-- two people. The application now writes a canonical key "lowId:highId" into
-- `commons_conversations."dmKey"` and lets a unique index decide the winner.
--
-- This migration is forward-only and safe on a database that already holds
-- duplicates:
--   1. It adds the column.
--   2. It fills the key only for direct conversations with exactly two members.
--   3. When several conversations share one pair (old duplicates), only the
--      oldest one (lowest id) gets the key. The others keep a NULL key, so
--      their history stays readable and no row is deleted.
--   4. It then creates the unique index. NULL keys do not collide in
--      PostgreSQL, so channel and group conversations are unaffected.
--
-- Check before running (optional, read-only):
--
--   SELECT count(*) FROM commons_conversations WHERE kind = 'direct';
--
-- Run with the migration user, never with the runtime role. Do not re-run
-- migrations 0005 or 0006.
--
-- Rollback:
--   DROP INDEX IF EXISTS commons_conversations_dm_key_unique;
--   ALTER TABLE commons_conversations DROP COLUMN IF EXISTS "dmKey";

ALTER TABLE commons_conversations ADD COLUMN IF NOT EXISTS "dmKey" varchar(32);

WITH pair_members AS (
  SELECT
    c.id,
    count(*) AS member_count,
    min(cm."userId") AS low_id,
    max(cm."userId") AS high_id
  FROM commons_conversations c
  JOIN commons_conversation_members cm ON cm."conversationId" = c.id
  WHERE c.kind = 'direct'
  GROUP BY c.id
),
ranked AS (
  SELECT
    id,
    low_id || ':' || high_id AS dm_key,
    row_number() OVER (PARTITION BY low_id, high_id ORDER BY id) AS position
  FROM pair_members
  WHERE member_count = 2
)
UPDATE commons_conversations c
SET "dmKey" = r.dm_key
FROM ranked r
WHERE c.id = r.id
  AND r.position = 1
  AND c."dmKey" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS commons_conversations_dm_key_unique
  ON commons_conversations ("dmKey");
