-- RLS policies for the Slack integration tables.
--
-- The Slack tables were created in 0023, after migration 0012 added
-- `app_access` to every table that existed at that time. Migration 0012's
-- default-privilege grant covers tables created later, but policies are
-- not auto-created, so the Slack tables had RLS enabled with no policy.
-- The runtime role `mangucodes_app` (NOSUPERUSER, NOBYPASSRLS) could not
-- read or write them, which broke Connect Slack and every Slack query.
--
-- This migration adds the same policies the Discord and GitHub tables carry:
--   - owner_access on tables with a userId column
--   - app_access on the rest
--
-- Idempotent: safe to run more than once.

DO $$
BEGIN
  -- slack_connections: owner_access (userId)
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'slack_connections' AND policyname = 'owner_access'
  ) THEN
    CREATE POLICY owner_access ON public.slack_connections FOR ALL TO mangucodes_app
      USING (("userId" = public.current_user_id()) OR public.is_service_request())
      WITH CHECK (("userId" = public.current_user_id()) OR public.is_service_request());
  END IF;

  -- slack_oauth_states: owner_access (userId)
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'slack_oauth_states' AND policyname = 'owner_access'
  ) THEN
    CREATE POLICY owner_access ON public.slack_oauth_states FOR ALL TO mangucodes_app
      USING (("userId" = public.current_user_id()) OR public.is_service_request())
      WITH CHECK (("userId" = public.current_user_id()) OR public.is_service_request());
  END IF;

  -- slack_bridges: app_access (no userId)
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'slack_bridges' AND policyname = 'app_access'
  ) THEN
    CREATE POLICY app_access ON public.slack_bridges FOR ALL TO mangucodes_app
      USING (true) WITH CHECK (true);
  END IF;

  -- slack_relay_queue: app_access (no user column)
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'slack_relay_queue' AND policyname = 'app_access'
  ) THEN
    CREATE POLICY app_access ON public.slack_relay_queue FOR ALL TO mangucodes_app
      USING (true) WITH CHECK (true);
  END IF;

  -- slack_event_deliveries: app_access (no user column)
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'slack_event_deliveries' AND policyname = 'app_access'
  ) THEN
    CREATE POLICY app_access ON public.slack_event_deliveries FOR ALL TO mangucodes_app
      USING (true) WITH CHECK (true);
  END IF;
END $$;