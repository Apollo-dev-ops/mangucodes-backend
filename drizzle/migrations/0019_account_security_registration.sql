-- Account security, student identity and email verification.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "emailVerified" boolean NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "deletedAt" timestamp;

-- Existing accounts keep access; new registrations start unverified.
UPDATE "users" SET "emailVerified" = true WHERE "deletedAt" IS NULL;

ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "admissionNumber" varchar(10);
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "form" text;

CREATE UNIQUE INDEX IF NOT EXISTS "profiles_admission_number_unique"
  ON "profiles" ("admissionNumber")
  WHERE "admissionNumber" IS NOT NULL;