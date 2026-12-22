-- F-02: double-submit CSRF token storage on auth sessions.
ALTER TABLE auth_sessions ADD COLUMN IF NOT EXISTS "csrfTokenHash" varchar(64);