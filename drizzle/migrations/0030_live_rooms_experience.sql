-- Migration 0030: Live Rooms experience.
-- Additive only: new nullable columns, new tables and indexes.

ALTER TABLE "live_rooms" ADD COLUMN IF NOT EXISTS "communityId" integer;
ALTER TABLE "live_rooms" ADD COLUMN IF NOT EXISTS "channelId" integer;
ALTER TABLE "live_rooms" ADD COLUMN IF NOT EXISTS "topic" varchar(160);
ALTER TABLE "live_rooms" ADD COLUMN IF NOT EXISTS "capacity" integer NOT NULL DEFAULT 25;
ALTER TABLE "live_rooms" ADD COLUMN IF NOT EXISTS "status" text NOT NULL DEFAULT 'open';
ALTER TABLE "live_rooms" ADD COLUMN IF NOT EXISTS "conversationId" integer;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'live_rooms_status_check') THEN
    ALTER TABLE "live_rooms" ADD CONSTRAINT "live_rooms_status_check" CHECK ("status" IN ('open', 'closed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'live_rooms_capacity_check') THEN
    ALTER TABLE "live_rooms" ADD CONSTRAINT "live_rooms_capacity_check" CHECK ("capacity" BETWEEN 2 AND 100);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "live_rooms_community_idx" ON "live_rooms" ("communityId");

CREATE TABLE IF NOT EXISTS "live_room_members" (
  "id" serial PRIMARY KEY,
  "liveRoomId" integer NOT NULL,
  "userId" integer NOT NULL,
  "role" text NOT NULL DEFAULT 'participant',
  "muted" boolean NOT NULL DEFAULT true,
  "cameraOn" boolean NOT NULL DEFAULT false,
  "handRaised" boolean NOT NULL DEFAULT false,
  "joinedAt" timestamp NOT NULL DEFAULT now(),
  "lastSeenAt" timestamp NOT NULL DEFAULT now(),
  "leftAt" timestamp,
  CONSTRAINT "live_room_members_role_check" CHECK ("role" IN ('host', 'cohost', 'moderator', 'speaker', 'participant', 'audience'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "live_room_members_member_unique" ON "live_room_members" ("liveRoomId", "userId");
CREATE INDEX IF NOT EXISTS "live_room_members_presence_idx" ON "live_room_members" ("liveRoomId", "lastSeenAt");

CREATE TABLE IF NOT EXISTS "live_room_notes" (
  "id" serial PRIMARY KEY,
  "liveRoomId" integer NOT NULL,
  "content" text NOT NULL DEFAULT '',
  "version" integer NOT NULL DEFAULT 1,
  "updatedBy" integer NOT NULL,
  "updatedAt" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "live_room_notes_room_unique" ON "live_room_notes" ("liveRoomId");

CREATE TABLE IF NOT EXISTS "live_room_files" (
  "id" serial PRIMARY KEY,
  "liveRoomId" integer NOT NULL,
  "fileName" varchar(255) NOT NULL,
  "contentType" varchar(120) NOT NULL DEFAULT 'text/plain',
  "content" text,
  "externalUrl" varchar(1000),
  "uploadedBy" integer NOT NULL,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "live_room_files_room_idx" ON "live_room_files" ("liveRoomId");
