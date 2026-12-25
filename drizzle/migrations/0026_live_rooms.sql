-- Migration 0026: live rooms with optional passcode protection.
-- Additive only: creates a new table, no existing data is changed.

CREATE TABLE IF NOT EXISTS "live_rooms" (
  "id" serial PRIMARY KEY,
  "name" varchar(80) NOT NULL,
  "roomId" varchar(32) NOT NULL,
  "visibility" text NOT NULL DEFAULT 'public',
  "passcodeHash" text,
  "createdBy" integer NOT NULL,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "live_rooms_visibility_check" CHECK ("visibility" IN ('public', 'private'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "live_rooms_name_unique" ON "live_rooms" ("name");
CREATE UNIQUE INDEX IF NOT EXISTS "live_rooms_room_id_unique" ON "live_rooms" ("roomId");
CREATE INDEX IF NOT EXISTS "live_rooms_created_by_idx" ON "live_rooms" ("createdBy");