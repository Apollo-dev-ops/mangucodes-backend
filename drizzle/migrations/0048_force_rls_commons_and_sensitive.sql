-- F-01 phase 3: FORCE ROW LEVEL SECURITY on the tables that hold per-user
-- secrets or per-user state. FORCE RLS makes the table owner (postgres) subject
-- to policy too, so an accidental direct connection as the owner cannot read
-- or write rows that the runtime role could not.
--
-- Idempotent and additive: touches no stored row.

ALTER TABLE public.auth_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.github_connections FORCE ROW LEVEL SECURITY;
ALTER TABLE public.bot_tokens FORCE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets FORCE ROW LEVEL SECURITY;

ALTER TABLE public.commons_typing_indicators FORCE ROW LEVEL SECURITY;
ALTER TABLE public.commons_user_blocks FORCE ROW LEVEL SECURITY;
ALTER TABLE public.commons_notification_prefs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.commons_saved_items FORCE ROW LEVEL SECURITY;
ALTER TABLE public.commons_saved_collections FORCE ROW LEVEL SECURITY;
ALTER TABLE public.commons_thread_followers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.commons_poll_votes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.commons_moderation_reports FORCE ROW LEVEL SECURITY;
ALTER TABLE public.commons_moderation_actions FORCE ROW LEVEL SECURITY;

-- Rollback:
-- ALTER TABLE ... NO FORCE ROW LEVEL SECURITY;
