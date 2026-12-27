CREATE TABLE IF NOT EXISTS achievement_definitions (
  id SERIAL PRIMARY KEY,
  key VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  description TEXT NOT NULL,
  category VARCHAR(32) NOT NULL,
  icon VARCHAR(32) NOT NULL DEFAULT 'star',
  tier TEXT NOT NULL CHECK (tier IN ('bronze','silver','gold','platinum','diamond')),
  criteria JSONB NOT NULL,
  "rewardXp" INTEGER NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','hidden')),
  active BOOLEAN NOT NULL DEFAULT true,
  version INTEGER NOT NULL DEFAULT 1,
  "seasonRestricted" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS achievement_defs_category_idx ON achievement_definitions(category);

CREATE TABLE IF NOT EXISTS member_achievements (
  id SERIAL PRIMARY KEY,
  "userId" INTEGER NOT NULL,
  "achievementKey" VARCHAR(64) NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('bronze','silver','gold','platinum','diamond')),
  "unlockedAt" TIMESTAMP NOT NULL DEFAULT now(),
  "bonusXp" INTEGER NOT NULL DEFAULT 0,
  "idempotencyKey" VARCHAR(128) NOT NULL UNIQUE
);
CREATE UNIQUE INDEX IF NOT EXISTS member_achievement_user_key_tier_unique ON member_achievements("userId","achievementKey",tier);
CREATE INDEX IF NOT EXISTS member_achievement_user_idx ON member_achievements("userId");

CREATE TABLE IF NOT EXISTS member_streaks (
  "userId" INTEGER PRIMARY KEY,
  "currentStreak" INTEGER NOT NULL DEFAULT 0,
  "longestStreak" INTEGER NOT NULL DEFAULT 0,
  "lastQualifiedDate" TIMESTAMP,
  timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
  "updatedAt" TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS streak_days (
  id SERIAL PRIMARY KEY,
  "userId" INTEGER NOT NULL,
  day TIMESTAMP NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS streak_days_user_day_unique ON streak_days("userId",day);
CREATE INDEX IF NOT EXISTS streak_days_user_idx ON streak_days("userId");