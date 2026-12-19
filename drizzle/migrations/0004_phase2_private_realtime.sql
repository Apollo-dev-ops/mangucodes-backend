-- ManguCodes 2.0 Phase 2 security remediation (F-01, F-02, F-06).
-- PROPOSED ONLY: review and run in a non-production database first.
--
-- Context: the API server connects with a BYPASSRLS role and enforces access in
-- tRPC. Direct clients hold the public anon key. Every table below therefore
-- needs default-deny for anon/authenticated clients, and the three private
-- message tables must leave the Realtime publication because Realtime cannot
-- check app-session membership (there are no Supabase Auth users, so
-- auth.uid() is null).
--
-- Rollback: re-create "public read" policies with
--   CREATE POLICY "public read" ON "<table>" FOR SELECT USING (true);
-- and re-add the Realtime tables with
--   ALTER PUBLICATION supabase_realtime ADD TABLE "<table>";
-- Rollback restores the vulnerable posture. Only do it for local testing.

-- 1. Direct-client read access to private Commons tables.
DROP POLICY IF EXISTS "public read" ON "commons_messages";
DROP POLICY IF EXISTS "public read" ON "commons_conversations";
DROP POLICY IF EXISTS "public read" ON "commons_conversation_members";
DROP POLICY IF EXISTS "public read" ON "commons_channel_members";
DROP POLICY IF EXISTS "public read" ON "commons_communities";
DROP POLICY IF EXISTS "public read" ON "commons_profiles";
DROP POLICY IF EXISTS "public read" ON "commons_channels";

-- 2. Remove private message tables from the Realtime publication.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'commons_messages') THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE "commons_messages";
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'commons_conversations') THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE "commons_conversations";
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'commons_conversation_members') THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE "commons_conversation_members";
  END IF;
END $$;

-- RLS stays enabled on all tables. No policy means default-deny, which is the
-- intended posture for these tables. FORCE ROW LEVEL SECURITY is not needed
-- while the application connects with the bypass role.
