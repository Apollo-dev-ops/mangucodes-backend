-- Compromised-account handling: track compromise and lock state.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "compromisedAt" timestamp;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "accountLocked" boolean NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "lockedReason" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "lockedAt" timestamp;