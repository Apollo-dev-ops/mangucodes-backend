CREATE TABLE IF NOT EXISTS xp_ledger (
  id serial PRIMARY KEY,
  "userId" integer NOT NULL,
  "activityType" varchar(64) NOT NULL,
  "activityRef" varchar(128) NOT NULL,
  amount integer NOT NULL,
  category varchar(32) NOT NULL,
  "idempotencyKey" varchar(128) NOT NULL UNIQUE,
  "ruleVersion" varchar(32) NOT NULL,
  metadata jsonb,
  "reversedBy" integer,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS xp_ledger_user_idx ON xp_ledger ("userId");
CREATE INDEX IF NOT EXISTS xp_ledger_activity_idx ON xp_ledger ("activityType", "activityRef");
CREATE INDEX IF NOT EXISTS xp_ledger_created_idx ON xp_ledger ("createdAt");

CREATE TABLE IF NOT EXISTS xp_rules (
  "activityType" varchar(64) PRIMARY KEY,
  amount integer NOT NULL,
  category varchar(32) NOT NULL,
  "ruleVersion" varchar(32) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  "updatedAt" timestamp NOT NULL DEFAULT now()
);
