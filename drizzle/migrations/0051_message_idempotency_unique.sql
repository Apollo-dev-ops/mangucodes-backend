-- One message per author and client idempotency key. NULL keys stay distinct,
-- so messages without a key are unaffected.
CREATE UNIQUE INDEX IF NOT EXISTS commons_messages_idempotency_unique
  ON commons_messages ("authorId", "idempotencyKey")
  WHERE "idempotencyKey" IS NOT NULL;
