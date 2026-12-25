CREATE TABLE IF NOT EXISTS reminders (
  id serial PRIMARY KEY,
  "userId" integer NOT NULL,
  kind varchar(40) NOT NULL,
  title varchar(200) NOT NULL,
  body text,
  link varchar(200),
  "dueAt" timestamp NOT NULL,
  "idempotencyKey" varchar(64) NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending',
  "processedAt" timestamp,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reminders_due_idx ON reminders ("dueAt", status);
CREATE INDEX IF NOT EXISTS reminders_user_idx ON reminders ("userId");