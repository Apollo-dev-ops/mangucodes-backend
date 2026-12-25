-- Notification centre additions
ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS "readAt" timestamp,
  ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "dismissedAt" timestamp;

CREATE INDEX IF NOT EXISTS notifications_user_created_idx
  ON notifications ("userId", "createdAt" DESC);
