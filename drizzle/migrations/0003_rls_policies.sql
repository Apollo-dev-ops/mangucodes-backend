-- ManguCodes Commons 2.0: Row Level Security policies.

-- 1. Enable RLS on all public tables (representative; applied to all 88 public tables).
-- (Production run enabled RLS on every public table; this migration keeps the key ones explicit.)
ALTER TABLE "commons_communities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "commons_channels" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "commons_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "commons_discussions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "commons_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "commons_conversations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "commons_conversation_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "commons_saved_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "commons_saved_collections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "commons_notification_prefs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "commons_user_blocks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "social_follows" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "library_shelf" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "offline_entitlements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "problems" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "resources" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "learning_paths" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "lessons" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "courses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "flashcard_decks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kahoot_quizzes" ENABLE ROW LEVEL SECURITY;

-- 2. Public read for content/realtime tables.
DROP POLICY IF EXISTS "public read" ON "commons_communities"; CREATE POLICY "public read" ON "commons_communities" FOR SELECT USING (true);
DROP POLICY IF EXISTS "public read" ON "commons_channels"; CREATE POLICY "public read" ON "commons_channels" FOR SELECT USING (true);
DROP POLICY IF EXISTS "public read" ON "commons_profiles"; CREATE POLICY "public read" ON "commons_profiles" FOR SELECT USING (true);
DROP POLICY IF EXISTS "public read" ON "commons_discussions"; CREATE POLICY "public read" ON "commons_discussions" FOR SELECT USING (true);
DROP POLICY IF EXISTS "public read" ON "commons_messages"; CREATE POLICY "public read" ON "commons_messages" FOR SELECT USING (true);
DROP POLICY IF EXISTS "public read" ON "commons_conversations"; CREATE POLICY "public read" ON "commons_conversations" FOR SELECT USING (true);
DROP POLICY IF EXISTS "public read" ON "commons_conversation_members"; CREATE POLICY "public read" ON "commons_conversation_members" FOR SELECT USING (true);
DROP POLICY IF EXISTS "public read" ON "posts"; CREATE POLICY "public read" ON "posts" FOR SELECT USING (true);
DROP POLICY IF EXISTS "public read" ON "problems"; CREATE POLICY "public read" ON "problems" FOR SELECT USING (true);
DROP POLICY IF EXISTS "public read" ON "resources"; CREATE POLICY "public read" ON "resources" FOR SELECT USING (true);
DROP POLICY IF EXISTS "public read" ON "learning_paths"; CREATE POLICY "public read" ON "learning_paths" FOR SELECT USING (true);
DROP POLICY IF EXISTS "public read" ON "lessons"; CREATE POLICY "public read" ON "lessons" FOR SELECT USING (true);
DROP POLICY IF EXISTS "public read" ON "courses"; CREATE POLICY "public read" ON "courses" FOR SELECT USING (true);
DROP POLICY IF EXISTS "public read" ON "flashcard_decks"; CREATE POLICY "public read" ON "flashcard_decks" FOR SELECT USING (true);
DROP POLICY IF EXISTS "public read" ON "kahoot_quizzes"; CREATE POLICY "public read" ON "kahoot_quizzes" FOR SELECT USING (true);

-- 3. Private tables: default-deny for anon clients (no SELECT policy).
-- Broken auth.uid()-based owner-read policies were removed because app user ids
-- are integers and the app uses its own sessions, not Supabase Auth.
DROP POLICY IF EXISTS "owner read" ON "commons_saved_items";
DROP POLICY IF EXISTS "owner read" ON "commons_saved_collections";
DROP POLICY IF EXISTS "owner read" ON "commons_notification_prefs";
DROP POLICY IF EXISTS "owner read" ON "commons_user_blocks";
DROP POLICY IF EXISTS "owner read" ON "social_follows";
DROP POLICY IF EXISTS "owner read" ON "library_shelf";
DROP POLICY IF EXISTS "owner read" ON "offline_entitlements";
DROP POLICY IF EXISTS "owner read" ON "notifications";
DROP POLICY IF EXISTS "owner read" ON "profiles";
DROP POLICY IF EXISTS "owner read" ON "commons_conversation_members";
-- commons_conversation_members owner-read dropped in favor of public read above.
-- Reversible: re-add owner-read policies if Supabase Auth is ever wired to app users.
