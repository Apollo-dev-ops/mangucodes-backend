-- Phase 3: quests and seasons
ALTER TABLE "xp_ledger" ADD COLUMN IF NOT EXISTS "seasonId" integer;
ALTER TABLE "member_achievements" ADD COLUMN IF NOT EXISTS "seasonId" integer;

CREATE TABLE IF NOT EXISTS "quests" (
  "id" SERIAL PRIMARY KEY,
  "key" VARCHAR(64) NOT NULL UNIQUE,
  "title" VARCHAR(160) NOT NULL,
  "description" TEXT,
  "cadence" TEXT NOT NULL CHECK ("cadence" IN ('daily','weekly','seasonal')),
  "activityType" VARCHAR(64) NOT NULL,
  "targetCount" INTEGER NOT NULL DEFAULT 1,
  "rewardXp" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "seasonId" INTEGER,
  "startsAt" TIMESTAMP,
  "endsAt" TIMESTAMP,
  "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "quests_cadence_idx" ON "quests"("cadence");
CREATE INDEX IF NOT EXISTS "quests_active_idx" ON "quests"("active");

CREATE TABLE IF NOT EXISTS "member_quest_progress" (
  "id" SERIAL PRIMARY KEY,
  "userId" INTEGER NOT NULL,
  "questId" INTEGER NOT NULL,
  "periodKey" VARCHAR(32) NOT NULL,
  "progress" INTEGER NOT NULL DEFAULT 0,
  "completed" BOOLEAN NOT NULL DEFAULT false,
  "claimed" BOOLEAN NOT NULL DEFAULT false,
  "claimedAt" TIMESTAMP,
  "claimIdempotencyKey" VARCHAR(128),
  "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMP NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "member_quest_user_quest_period_unique" ON "member_quest_progress"("userId","questId","periodKey");
CREATE INDEX IF NOT EXISTS "member_quest_user_idx" ON "member_quest_progress"("userId");

CREATE TABLE IF NOT EXISTS "seasons" (
  "id" SERIAL PRIMARY KEY,
  "key" VARCHAR(64) NOT NULL UNIQUE,
  "name" VARCHAR(160) NOT NULL,
  "startsAt" TIMESTAMP NOT NULL,
  "endsAt" TIMESTAMP NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "seasonal_progress" (
  "id" SERIAL PRIMARY KEY,
  "userId" INTEGER NOT NULL,
  "seasonId" INTEGER NOT NULL,
  "xp" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMP NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "seasonal_progress_user_season_unique" ON "seasonal_progress"("userId","seasonId");
CREATE INDEX IF NOT EXISTS "seasonal_progress_season_idx" ON "seasonal_progress"("seasonId");
