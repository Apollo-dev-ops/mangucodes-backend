-- Speed up the tab queries.
--
-- The Home, Practice and Learn tabs read with filters on a status or a kind and
-- an order on time or id. Only the single-column indexes existed, so PostgreSQL
-- read whole tables for these screens.
--
-- All statements are safe to run again.

-- Home: latest posts and announcements.
CREATE INDEX IF NOT EXISTS "posts_kind_created_idx" ON "posts" ("kind", "createdAt");
CREATE INDEX IF NOT EXISTS "posts_user_idx" ON "posts" ("userId");

-- Home: unread badge and comment counts.
CREATE INDEX IF NOT EXISTS "notifications_user_read_idx" ON "notifications" ("userId", "read");
CREATE INDEX IF NOT EXISTS "comments_user_idx" ON "comments" ("userId");

-- Home: next contest and coming events.
CREATE INDEX IF NOT EXISTS "contests_status_starts_idx" ON "contests" ("status", "startsAt");
CREATE INDEX IF NOT EXISTS "events_status_starts_idx" ON "club_events" ("status", "startsAt");

-- Learn: lesson counts, progress per path and enrolment counts.
CREATE INDEX IF NOT EXISTS "lessons_path_status_sort_idx" ON "lessons" ("pathId", "status", "sortOrder");
CREATE INDEX IF NOT EXISTS "progress_user_path_idx" ON "lesson_progress" ("userId", "pathId");
CREATE INDEX IF NOT EXISTS "enrollments_path_idx" ON "enrollments" ("pathId");

-- Practice: problem list filters and a member's own attempts.
CREATE INDEX IF NOT EXISTS "problems_status_platform_id_idx" ON "problems" ("status", "platform", "id");
CREATE INDEX IF NOT EXISTS "problems_status_difficulty_id_idx" ON "problems" ("status", "difficulty", "id");
CREATE INDEX IF NOT EXISTS "problems_status_topic_idx" ON "problems" ("status", "topic");
CREATE INDEX IF NOT EXISTS "subs_user_status_idx" ON "practice_submissions" ("userId", "status");
CREATE INDEX IF NOT EXISTS "subs_user_problem_idx" ON "practice_submissions" ("userId", "problemId");
