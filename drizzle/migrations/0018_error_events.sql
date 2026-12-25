-- Stage 2 item 2.5: in-house error tracking. No vendor required.
CREATE TABLE IF NOT EXISTS error_events (
  id serial PRIMARY KEY,
  level varchar(16) NOT NULL DEFAULT 'error',
  message text NOT NULL,
  stack text,
  "route" varchar(200),
  "requestId" varchar(128),
  "userId" integer,
  metadata jsonb,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS error_events_created_idx ON error_events ("createdAt");
CREATE INDEX IF NOT EXISTS error_events_level_idx ON error_events (level);