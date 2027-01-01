-- Phase 4: leaderboards and cosmetic rewards
CREATE TABLE IF NOT EXISTS "reward_unlocks" (
  "id" SERIAL PRIMARY KEY,
  "userId" INTEGER NOT NULL,
  "rewardKey" VARCHAR(64) NOT NULL,
  "rewardType" TEXT NOT NULL CHECK ("rewardType" IN ('frame','title','showcase','effect','badge','decoration')),
  "unlockedAt" TIMESTAMP NOT NULL DEFAULT now(),
  "equipped" BOOLEAN NOT NULL DEFAULT false,
  "metadata" JSONB
);
CREATE UNIQUE INDEX IF NOT EXISTS "reward_unlocks_user_key_unique" ON "reward_unlocks"("userId","rewardKey");
CREATE INDEX IF NOT EXISTS "reward_unlocks_user_idx" ON "reward_unlocks"("userId");
CREATE INDEX IF NOT EXISTS "reward_unlocks_type_idx" ON "reward_unlocks"("rewardType");

-- Leaderboard query indexes on xp_ledger
CREATE INDEX IF NOT EXISTS "xp_ledger_user_created_idx" ON "xp_ledger"("userId","createdAt");
CREATE INDEX IF NOT EXISTS "xp_ledger_season_idx" ON "xp_ledger"("seasonId");
CREATE INDEX IF NOT EXISTS "xp_ledger_created_idx2" ON "xp_ledger"("createdAt");
