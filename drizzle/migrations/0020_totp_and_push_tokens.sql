-- TOTP MFA and push notification tokens.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "totpSecret" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "totpEnabled" boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "push_tokens" (
  "id" serial PRIMARY KEY,
  "userId" integer NOT NULL,
  "token" varchar(256) NOT NULL,
  "platform" varchar(16) NOT NULL DEFAULT 'unknown',
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "push_tokens_token_unique"
  ON "push_tokens" ("token");