DROP INDEX IF EXISTS miko_messages_idempotency_idx;
CREATE UNIQUE INDEX IF NOT EXISTS miko_messages_idempotency_unique
  ON miko_messages ("conversationId", "idempotencyKey")
  WHERE "idempotencyKey" IS NOT NULL;
