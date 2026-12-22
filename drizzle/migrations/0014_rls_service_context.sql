-- F-01 phase 2b: per-user policies on the remaining private tables, with an
-- explicit service context for the few cross-user call sites.
--
-- What changes
--   Migration 0013 gave an owner policy to the seven tables whose every access
--   is the signed-in member's own rows. This migration extends the same rule
--   to the remaining private tables and adds a second, explicit way in:
--
--     owner   the row belongs to `current_user_id()` (the request transaction
--             sets `app.user_id`), or
--     service the row is reached from code that asked for the service context
--             with `withServiceAccess()` and set `app.service = 'on'`.
--
--   The service flag is set only inside a transaction or a savepoint of the
--   request transaction, and it is cleared before that savepoint is released.
--   A query that runs without either setting reads 0 rows and writes nothing.
--
--   Call sites that use the service context (each is marked `// service`):
--     - the session lookup before the caller is known (sessions.ts, sdk.ts)
--     - notifications and their preferences for another member (notifications.ts)
--     - GitHub and Discord OAuth hand-offs and connection lookups (github.ts,
--       discord.ts, ecosystem.ts)
--     - public counts, leaderboards and the follow feed (routers.ts,
--       learning.ts)
--     - attachment lists, download and the admin review queue (ecosystem.ts)
--     - moderation reports and actions for admins, bot reports (routers.ts,
--       bots.ts)
--     - the seed task (seed/index.ts)
--
-- Owner column per table
--   Most tables carry `"userId"`. `attachments` carries `"ownerId"`,
--   `commons_moderation_reports` `"reporterId"`, `commons_moderation_actions`
--   `"actorId"`. A follow and a block belong to both sides, so those two
--   tables list both columns.
--
-- Fail closed
--   With no user context and no service context, `current_user_id()` is NULL
--   and `is_service_request()` is false, so the policy matches no row and an
--   insert has no valid WITH CHECK.
--
-- Idempotent: safe to run more than once.
--
-- Rollback:
--   DROP FUNCTION IF EXISTS public.is_service_request() CASCADE;
--   Then for every table below, drop `owner_access` and re-create the
--   `app_access` policy from migration 0012:
--     CREATE POLICY app_access ON public.<table>
--       FOR ALL TO mangucodes_app USING (true) WITH CHECK (true);
--   and drop `current_user_id()` if the 0013 tables also go back.

CREATE OR REPLACE FUNCTION public.current_user_id()
RETURNS integer
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::integer
$$;

REVOKE ALL ON FUNCTION public.current_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_id() TO mangucodes_app;

CREATE OR REPLACE FUNCTION public.is_service_request()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(current_setting('app.service', true), '') IN ('on', '1', 'true')
$$;

REVOKE ALL ON FUNCTION public.is_service_request() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_service_request() TO mangucodes_app;

DO $$
DECLARE
  target text;
  owner_rule text;
  entries text[][] := ARRAY[
    ['auth_sessions',                    '"userId" = public.current_user_id()'],
    ['notifications',                    '"userId" = public.current_user_id()'],
    ['commons_notification_prefs',       '"userId" = public.current_user_id()'],
    ['enrollments',                      '"userId" = public.current_user_id()'],
    ['course_enrollments',               '"userId" = public.current_user_id()'],
    ['lesson_progress',                  '"userId" = public.current_user_id()'],
    ['practice_submissions',             '"userId" = public.current_user_id()'],
    ['contest_registrations',            '"userId" = public.current_user_id()'],
    ['event_registrations',              '"userId" = public.current_user_id()'],
    ['kahoot_registrations',             '"userId" = public.current_user_id()'],
    ['post_votes',                       '"userId" = public.current_user_id()'],
    ['commons_poll_votes',               '"userId" = public.current_user_id()'],
    ['social_follows',                   '"followerId" = public.current_user_id() OR "followingId" = public.current_user_id()'],
    ['commons_user_blocks',              '"blockerId" = public.current_user_id() OR "blockedId" = public.current_user_id()'],
    ['commons_thread_followers',         '"userId" = public.current_user_id()'],
    ['commons_typing_indicators',        '"userId" = public.current_user_id()'],
    ['github_connections',               '"userId" = public.current_user_id()'],
    ['github_oauth_states',              '"userId" = public.current_user_id()'],
    ['discord_connections',              '"userId" = public.current_user_id()'],
    ['discord_oauth_states',             '"userId" = public.current_user_id()'],
    ['attachments',                      '"ownerId" = public.current_user_id()'],
    ['reports',                          '"userId" = public.current_user_id()'],
    ['commons_moderation_reports',       '"reporterId" = public.current_user_id()'],
    ['commons_moderation_actions',       '"actorId" = public.current_user_id()'],
    -- Phase 2 tables: add the service branch to keep one policy shape.
    ['offline_entitlements',             '"userId" = public.current_user_id()'],
    ['library_shelf',                    '"userId" = public.current_user_id()'],
    ['legal_acceptances',                '"userId" = public.current_user_id()'],
    ['flashcard_reviews',                '"userId" = public.current_user_id()'],
    ['support_tickets',                  '"userId" = public.current_user_id()'],
    ['commons_saved_items',              '"userId" = public.current_user_id()'],
    ['commons_saved_collections',        '"userId" = public.current_user_id()']
  ];
  i integer;
BEGIN
  FOR i IN 1 .. array_length(entries, 1) LOOP
    target := entries[i][1];
    owner_rule := entries[i][2];
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', target);
    EXECUTE format('DROP POLICY IF EXISTS app_access ON public.%I', target);
    EXECUTE format('DROP POLICY IF EXISTS owner_access ON public.%I', target);
    EXECUTE format(
      'CREATE POLICY owner_access ON public.%I FOR ALL TO mangucodes_app '
      'USING ((%s) OR public.is_service_request()) '
      'WITH CHECK ((%s) OR public.is_service_request())',
      target, owner_rule, owner_rule
    );
  END LOOP;
END $$;
