-- Phase 3: database-backed persistence for AI usage, reservations, storage
-- quotas, global/provider governors.

CREATE TABLE IF NOT EXISTS ai_daily_usage (
  id serial PRIMARY KEY,
  "userId" integer NOT NULL,
  day varchar(10) NOT NULL,
  tokens integer NOT NULL DEFAULT 0,
  requests integer NOT NULL DEFAULT 0,
  reserved integer NOT NULL DEFAULT 0,
  "updatedAt" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ai_daily_usage_user_day_unique ON ai_daily_usage ("userId", day);
CREATE INDEX IF NOT EXISTS ai_daily_usage_user_idx ON ai_daily_usage ("userId");

CREATE TABLE IF NOT EXISTS ai_reservations (
  id varchar(64) PRIMARY KEY,
  "userId" integer NOT NULL,
  amount integer NOT NULL DEFAULT 0,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_reservations_user_idx ON ai_reservations ("userId");

CREATE TABLE IF NOT EXISTS ai_storage_quotas (
  "userId" integer PRIMARY KEY,
  "bytesUsed" bigint NOT NULL DEFAULT 0,
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_global_state (
  id integer PRIMARY KEY,
  requests integer NOT NULL DEFAULT 0,
  concurrency integer NOT NULL DEFAULT 0,
  "queueSize" integer NOT NULL DEFAULT 0,
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_provider_state (
  provider varchar(32) PRIMARY KEY,
  concurrency integer NOT NULL DEFAULT 0,
  requests jsonb NOT NULL DEFAULT '[]'::jsonb,
  "updatedAt" timestamp NOT NULL DEFAULT now()
);