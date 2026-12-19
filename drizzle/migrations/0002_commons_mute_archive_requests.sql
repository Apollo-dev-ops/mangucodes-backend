-- ManguCodes Commons 2.0: mute/archive/request fields and community links.
-- Applied to production via scripts/apply-schema-migrations.mjs.

-- conversationMembers: mute/archive/request status
ALTER TABLE "commons_conversation_members" ADD COLUMN IF NOT EXISTS "muted" boolean NOT NULL DEFAULT false;
ALTER TABLE "commons_conversation_members" ADD COLUMN IF NOT EXISTS "archived" boolean NOT NULL DEFAULT false;
ALTER TABLE "commons_conversation_members" ADD COLUMN IF NOT EXISTS "requestStatus" text NOT NULL DEFAULT 'accepted';

-- savedItems: archive flag
ALTER TABLE "commons_saved_items" ADD COLUMN IF NOT EXISTS "archived" boolean NOT NULL DEFAULT false;

-- projects / club_events: community link
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "communityId" integer;
ALTER TABLE "club_events" ADD COLUMN IF NOT EXISTS "communityId" integer;

-- communityMembers: membership request workflow
ALTER TABLE "commons_community_members" ADD COLUMN IF NOT EXISTS "status" text NOT NULL DEFAULT 'active';
ALTER TABLE "commons_community_members" ADD COLUMN IF NOT EXISTS "requestedAt" timestamp;
ALTER TABLE "commons_community_members" ADD COLUMN IF NOT EXISTS "approvedAt" timestamp;
ALTER TABLE "commons_community_members" ADD COLUMN IF NOT EXISTS "approvedBy" integer;

-- Re-enable RLS on tables that drizzle push disabled.
ALTER TABLE "attachments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "course_enrollments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "course_paths" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "courses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "discord_bridges" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "discord_connections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "discord_oauth_states" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "discord_relay_queue" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "flashcard_decks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "flashcard_reviews" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "flashcards" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "github_issues" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "github_pull_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "github_webhook_deliveries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kahoot_quizzes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kahoot_registrations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kahoot_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kanban_cards" ENABLE ROW LEVEL SECURITY;

-- Realtime publication.
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE "commons_messages";
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE "commons_conversations";
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE "commons_conversation_members";
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Reversible (manual):
-- ALTER TABLE "commons_conversation_members" DROP COLUMN IF EXISTS "muted", DROP COLUMN IF EXISTS "archived", DROP COLUMN IF EXISTS "requestStatus";
-- ALTER TABLE "commons_saved_items" DROP COLUMN IF EXISTS "archived";
-- ALTER TABLE "projects" DROP COLUMN IF EXISTS "communityId";
-- ALTER TABLE "club_events" DROP COLUMN IF EXISTS "communityId";
-- ALTER TABLE "commons_community_members" DROP COLUMN IF EXISTS "status", DROP COLUMN IF EXISTS "requestedAt", DROP COLUMN IF EXISTS "approvedAt", DROP COLUMN IF EXISTS "approvedBy";
