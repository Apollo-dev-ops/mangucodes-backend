-- Phases 5-7: governance, collaboration, integrations and performance indexes.
-- Additive only. Safe to run more than once.

-- Phase 5: community home content, community-scoped moderation, appeals.
ALTER TABLE "commons_communities" ADD COLUMN IF NOT EXISTS "guidelines" text;
ALTER TABLE "commons_communities" ADD COLUMN IF NOT EXISTS "announcements" text NOT NULL DEFAULT '[]';
ALTER TABLE "commons_moderation_reports" ADD COLUMN IF NOT EXISTS "communityId" integer;
ALTER TABLE "resources" ADD COLUMN IF NOT EXISTS "communityId" integer;

CREATE TABLE IF NOT EXISTS "commons_moderation_appeals" (
  "id" serial PRIMARY KEY,
  "reportId" integer NOT NULL,
  "userId" integer NOT NULL,
  "reason" text NOT NULL,
  "status" text NOT NULL DEFAULT 'open',
  "resolutionNote" text,
  "resolvedBy" integer,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "resolvedAt" timestamp,
  CONSTRAINT "moderation_appeals_status_check" CHECK ("status" IN ('open', 'upheld', 'overturned', 'dismissed'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "moderation_appeals_open_unique"
  ON "commons_moderation_appeals" ("reportId", "userId") WHERE "status" = 'open';
CREATE INDEX IF NOT EXISTS "moderation_appeals_report_idx"
  ON "commons_moderation_appeals" ("reportId");
CREATE INDEX IF NOT EXISTS "moderation_appeals_user_idx"
  ON "commons_moderation_appeals" ("userId", "createdAt");

-- Phase 6: room kinds (meeting, voice, study, pair).
ALTER TABLE "live_rooms" ADD COLUMN IF NOT EXISTS "kind" text NOT NULL DEFAULT 'meeting';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'live_rooms_kind_check') THEN
    ALTER TABLE "live_rooms" ADD CONSTRAINT "live_rooms_kind_check" CHECK ("kind" IN ('meeting', 'voice', 'study', 'pair'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS "live_rooms_kind_status_idx" ON "live_rooms" ("kind", "status");

-- Phase 7: GitHub organisation access requests.
CREATE TABLE IF NOT EXISTS "github_org_requests" (
  "id" serial PRIMARY KEY,
  "userId" integer NOT NULL,
  "message" text,
  "status" text NOT NULL DEFAULT 'pending',
  "reviewedBy" integer,
  "reviewNote" text,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "reviewedAt" timestamp,
  CONSTRAINT "github_org_requests_status_check" CHECK ("status" IN ('pending', 'approved', 'rejected'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "github_org_requests_pending_unique"
  ON "github_org_requests" ("userId") WHERE "status" = 'pending';
CREATE INDEX IF NOT EXISTS "github_org_requests_status_idx"
  ON "github_org_requests" ("status", "createdAt");

-- Performance: ordered message pages and community resource lookups.
CREATE INDEX IF NOT EXISTS "messages_conversation_created_idx"
  ON "commons_messages" ("conversationId", "createdAt");
CREATE INDEX IF NOT EXISTS "resources_community_idx" ON "resources" ("communityId");

-- Row-level security for the new tables. The API connects as mangucodes_app.
ALTER TABLE "commons_moderation_appeals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "github_org_requests" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'commons_moderation_appeals'
  ) THEN
    CREATE POLICY owner_access ON public."commons_moderation_appeals"
      FOR ALL TO mangucodes_app
      USING (("userId" = public.current_user_id()) OR public.is_service_request())
      WITH CHECK (("userId" = public.current_user_id()) OR public.is_service_request());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'github_org_requests'
  ) THEN
    CREATE POLICY owner_access ON public."github_org_requests"
      FOR ALL TO mangucodes_app
      USING (("userId" = public.current_user_id()) OR public.is_service_request())
      WITH CHECK (("userId" = public.current_user_id()) OR public.is_service_request());
  END IF;
END $$;

DO $$
DECLARE
  api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', 'commons_moderation_appeals', api_role);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', 'github_org_requests', api_role);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mangucodes_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public."commons_moderation_appeals" TO mangucodes_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public."github_org_requests" TO mangucodes_app;
    GRANT USAGE, SELECT ON SEQUENCE public."commons_moderation_appeals_id_seq" TO mangucodes_app;
    GRANT USAGE, SELECT ON SEQUENCE public."github_org_requests_id_seq" TO mangucodes_app;
  END IF;
END $$;

-- Rollback:
-- DROP TABLE IF EXISTS commons_moderation_appeals;
-- DROP TABLE IF EXISTS github_org_requests;
-- DROP INDEX IF EXISTS messages_conversation_created_idx;
-- DROP INDEX IF EXISTS resources_community_idx;
-- DROP INDEX IF EXISTS live_rooms_kind_status_idx;
-- ALTER TABLE live_rooms DROP COLUMN IF EXISTS kind;
-- ALTER TABLE resources DROP COLUMN IF EXISTS communityId;
-- ALTER TABLE commons_moderation_reports DROP COLUMN IF EXISTS communityId;
-- ALTER TABLE commons_communities DROP COLUMN IF EXISTS announcements;
-- ALTER TABLE commons_communities DROP COLUMN IF EXISTS guidelines;
