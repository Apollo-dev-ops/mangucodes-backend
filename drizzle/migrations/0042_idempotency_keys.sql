-- Phase 1: replay-safe mutations. One row per user, procedure and key.
CREATE TABLE IF NOT EXISTS idempotency_keys (
  "key" varchar(128) NOT NULL,
  "scope" varchar(200) NOT NULL,
  "requestHash" varchar(64) NOT NULL,
  "status" varchar(16) NOT NULL DEFAULT 'in_progress',
  "response" jsonb,
  "requestId" varchar(128),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "expiresAt" timestamptz NOT NULL,
  PRIMARY KEY ("scope", "key")
);

CREATE INDEX IF NOT EXISTS idempotency_keys_expires_idx
  ON idempotency_keys ("expiresAt");

ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;

-- Only the API connects to this table, through the database role. No client
-- policy exists, so the default for anon and authenticated is deny.
REVOKE ALL ON idempotency_keys FROM anon, authenticated;
