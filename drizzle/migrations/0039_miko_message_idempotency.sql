ALTER TABLE miko_messages
  ADD COLUMN IF NOT EXISTS "idempotencyKey" varchar(128);

CREATE INDEX IF NOT EXISTS miko_messages_idempotency_idx
  ON miko_messages ("conversationId", "idempotencyKey");
