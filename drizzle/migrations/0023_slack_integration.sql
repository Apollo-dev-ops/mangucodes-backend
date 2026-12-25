CREATE TABLE IF NOT EXISTS slack_connections (
  id serial PRIMARY KEY,
  "userId" integer NOT NULL UNIQUE,
  "teamId" varchar(32) NOT NULL UNIQUE,
  "teamName" varchar(120) NOT NULL,
  "botUserId" varchar(32),
  scope text,
  "encryptedBotToken" text NOT NULL,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS slack_oauth_states (
  id serial PRIMARY KEY,
  "stateHash" varchar(64) NOT NULL UNIQUE,
  "userId" integer NOT NULL,
  "returnUrl" text NOT NULL,
  "expiresAt" timestamp NOT NULL,
  "consumedAt" timestamp,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS slack_oauth_state_user_idx ON slack_oauth_states ("userId");
CREATE INDEX IF NOT EXISTS slack_oauth_state_expiry_idx ON slack_oauth_states ("expiresAt");

CREATE TABLE IF NOT EXISTS slack_bridges (
  id serial PRIMARY KEY,
  "channelId" integer NOT NULL UNIQUE,
  "slackChannelId" varchar(32) NOT NULL,
  "createdBy" integer NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  "createdAt" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS slack_relay_queue (
  id serial PRIMARY KEY,
  "bridgeId" integer NOT NULL,
  "messageId" integer NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  detail text,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS slack_relay_status_idx ON slack_relay_queue (status);

CREATE TABLE IF NOT EXISTS slack_event_deliveries (
  id serial PRIMARY KEY,
  "eventId" varchar(64) NOT NULL UNIQUE,
  type varchar(60) NOT NULL,
  "teamId" varchar(32),
  "channelId" varchar(32),
  status text NOT NULL,
  detail text,
  "createdAt" timestamp NOT NULL DEFAULT now()
);