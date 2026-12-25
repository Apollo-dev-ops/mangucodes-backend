-- F-01 phase 2: per-user Row Level Security policies.
--
-- Purpose
--   Migration 0012 removed BYPASSRLS from the runtime role but kept one
--   `app_access` policy (USING true) per table, so the database did not limit
--   rows per user. This migration adds the per-request user context and
--   replaces `app_access` with an owner policy on the tables where every
--   legitimate access is the signed-in member's own rows.
--
-- Caller identity
--   The server sets `app.user_id` for the length of one transaction:
--     begin;
--     select set_config('app.user_id', '42', true);
--     -- queries here
--     commit;
--   `current_user_id()` reads that setting. The setting is transaction local
--   (third argument true), so it cannot leak to the next request that borrows
--   the same pooled connection.
--
-- Fail closed
--   With no user context `current_user_id()` is NULL, so the owner policy
--   matches no row and an insert has no valid WITH CHECK. A query that runs
--   outside a user transaction reads 0 rows and writes nothing.
--
-- Tables in this pass (owner is the only reader and writer):
--   offline_entitlements, library_shelf, legal_acceptances,
--   flashcard_reviews, support_tickets, commons_saved_items,
--   commons_saved_collections
--   Every access for these tables is scoped to ctx.user.id in the server code.
--   Tables that the product reads across users (feeds, vote counts,
--   leaderboards, presence, server notices) keep `app_access` for now; see
--   docs/security/RLS_POLICY_PROGRAMME.md.
--
-- Idempotent: safe to run more than once.
-- Rollback:
--   DROP FUNCTION IF EXISTS public.current_user_id() CASCADE;  -- drops the
--   dependent owner policies too. Then re-run migration 0012 to restore
--   app_access, or recreate the app_access policy by hand.

CREATE OR REPLACE FUNCTION public.current_user_id()
RETURNS integer
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::integer
$$;

REVOKE ALL ON FUNCTION public.current_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_id() TO mangucodes_app;

DO $$
DECLARE
  target text;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'offline_entitlements',
    'library_shelf',
    'legal_acceptances',
    'flashcard_reviews',
    'support_tickets',
    'commons_saved_items',
    'commons_saved_collections'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', target);
    EXECUTE format('DROP POLICY IF EXISTS app_access ON public.%I', target);
    EXECUTE format('DROP POLICY IF EXISTS owner_access ON public.%I', target);
    EXECUTE format(
      'CREATE POLICY owner_access ON public.%I FOR ALL TO mangucodes_app '
      'USING ("userId" = public.current_user_id()) '
      'WITH CHECK ("userId" = public.current_user_id())',
      target
    );
  END LOOP;
END $$;
