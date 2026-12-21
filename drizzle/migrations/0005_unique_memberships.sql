-- P3-10: one membership row per user per channel and per conversation.
--
-- The application checks membership before it inserts, but two rows are still
-- possible from a race or a direct script. A unique index makes the database the
-- last line of defence.
--
-- Run only after this query returns no rows:
--
--   SELECT "channelId", "userId", count(*) FROM commons_channel_members
--     GROUP BY 1, 2 HAVING count(*) > 1;
--   SELECT "conversationId", "userId", count(*) FROM commons_conversation_members
--     GROUP BY 1, 2 HAVING count(*) > 1;
--
-- The script stops with a notice when duplicates exist, so it never fails
-- halfway. Re-running it is safe.
--
-- Rollback:
--   DROP INDEX IF EXISTS commons_channel_members_member_unique;
--   DROP INDEX IF EXISTS commons_conversation_members_member_unique;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM commons_channel_members GROUP BY "channelId", "userId" HAVING count(*) > 1
  ) THEN
    RAISE NOTICE 'duplicate channel membership rows found: skipping unique index';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS commons_channel_members_member_unique
      ON commons_channel_members ("channelId", "userId");
  END IF;

  IF EXISTS (
    SELECT 1 FROM commons_conversation_members GROUP BY "conversationId", "userId" HAVING count(*) > 1
  ) THEN
    RAISE NOTICE 'duplicate conversation membership rows found: skipping unique index';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS commons_conversation_members_member_unique
      ON commons_conversation_members ("conversationId", "userId");
  END IF;
END
$$;
