-- P3 session lifecycle: idle tracking and device label.
ALTER TABLE auth_sessions ADD COLUMN IF NOT EXISTS "lastUsedAt" timestamp NOT NULL DEFAULT now();
ALTER TABLE auth_sessions ADD COLUMN IF NOT EXISTS "deviceLabel" varchar(120);
UPDATE auth_sessions SET "lastUsedAt" = COALESCE("lastUsedAt", "createdAt");
