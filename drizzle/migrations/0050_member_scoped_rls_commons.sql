-- F-01 Phase 2: membership-scoped RLS for the 13 shared-content commons tables.
--
-- Replaces the `app_access` (USING true) policy with membership-scoped
-- policies. Cross-user reads (admin, discover, search, counts) keep working
-- through `withServiceAccess()` (app.service = 'on'), which sets the service
-- flag inside the request transaction.
--
-- Helper functions are SECURITY DEFINER (owned by postgres, which has
-- BYPASSRLS) so the membership lookups they perform are not themselves
-- subject to the RLS policies of the membership tables.
--
-- Idempotent: safe to run more than once.
--
-- Rollback: drop the helper functions and the member_* policies, then
-- re-create `app_access` from migration 0012 for each of the 13 tables.

-- ---------------------------------------------------------------- helpers
CREATE OR REPLACE FUNCTION public.rls_uid()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$ SELECT public.current_user_id() $$;

CREATE OR REPLACE FUNCTION public.rls_is_service()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$ SELECT public.is_service_request() $$;

CREATE OR REPLACE FUNCTION public.rls_is_community_member(p_community_id integer)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(p_community_id, 0) <> 0 AND EXISTS (
    SELECT 1 FROM public.commons_community_members m
    WHERE m."communityId" = p_community_id
      AND m."userId" = public.current_user_id()
      AND m.status = 'active'
      AND m."revokedAt" IS NULL
      AND (m."expiresAt" IS NULL OR m."expiresAt" > now())
  )
$$;

CREATE OR REPLACE FUNCTION public.rls_is_community_manager(p_community_id integer)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(p_community_id, 0) <> 0 AND EXISTS (
    SELECT 1 FROM public.commons_community_members m
    WHERE m."communityId" = p_community_id
      AND m."userId" = public.current_user_id()
      AND m.status = 'active'
      AND m."revokedAt" IS NULL
      AND (m."expiresAt" IS NULL OR m."expiresAt" > now())
      AND m.role IN ('owner', 'admin', 'moderator')
  )
$$;

CREATE OR REPLACE FUNCTION public.rls_is_channel_member(p_channel_id integer)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(p_channel_id, 0) <> 0 AND EXISTS (
    SELECT 1 FROM public.commons_channel_members cm
    WHERE cm."channelId" = p_channel_id
      AND cm."userId" = public.current_user_id()
  )
$$;

CREATE OR REPLACE FUNCTION public.rls_can_read_channel(p_channel_id integer)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(p_channel_id, 0) <> 0 AND (
    public.is_service_request()
    OR (SELECT c.visibility FROM public.commons_channels c WHERE c.id = p_channel_id) = 'public'
    OR public.rls_is_channel_member(p_channel_id)
    OR public.rls_is_community_manager((SELECT c."communityId" FROM public.commons_channels c WHERE c.id = p_channel_id))
  )
$$;

CREATE OR REPLACE FUNCTION public.rls_is_conversation_member(p_conv_id integer)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(p_conv_id, 0) <> 0 AND EXISTS (
    SELECT 1 FROM public.commons_conversation_members cm
    WHERE cm."conversationId" = p_conv_id
      AND cm."userId" = public.current_user_id()
  )
$$;

CREATE OR REPLACE FUNCTION public.rls_can_read_conversation(p_conv_id integer)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(p_conv_id, 0) <> 0 AND (
    public.is_service_request()
    OR public.rls_is_conversation_member(p_conv_id)
    OR (
      (SELECT c.kind FROM public.commons_conversations c WHERE c.id = p_conv_id) = 'channel'
      AND (SELECT c."channelId" FROM public.commons_conversations c WHERE c.id = p_conv_id) IS NOT NULL
      AND public.rls_can_read_channel((SELECT c."channelId" FROM public.commons_conversations c WHERE c.id = p_conv_id))
    )
  )
$$;

REVOKE ALL ON FUNCTION public.rls_uid() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rls_is_service() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rls_is_community_member(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rls_is_community_manager(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rls_is_channel_member(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rls_can_read_channel(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rls_is_conversation_member(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rls_can_read_conversation(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rls_uid() TO mangucodes_app;
GRANT EXECUTE ON FUNCTION public.rls_is_service() TO mangucodes_app;
GRANT EXECUTE ON FUNCTION public.rls_is_community_member(integer) TO mangucodes_app;
GRANT EXECUTE ON FUNCTION public.rls_is_community_manager(integer) TO mangucodes_app;
GRANT EXECUTE ON FUNCTION public.rls_is_channel_member(integer) TO mangucodes_app;
GRANT EXECUTE ON FUNCTION public.rls_can_read_channel(integer) TO mangucodes_app;
GRANT EXECUTE ON FUNCTION public.rls_is_conversation_member(integer) TO mangucodes_app;
GRANT EXECUTE ON FUNCTION public.rls_can_read_conversation(integer) TO mangucodes_app;

-- ---------------------------------------------------------------- drop old
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'commons_profiles',
    'commons_communities',
    'commons_community_members',
    'commons_channels',
    'commons_channel_members',
    'commons_conversations',
    'commons_conversation_members',
    'commons_messages',
    'commons_message_reactions',
    'commons_threads',
    'commons_discussions',
    'commons_polls',
    'commons_poll_options'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS app_access ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS member_access ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS member_read ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS member_insert ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS member_update ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS member_delete ON public.%I', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------- commons_profiles
CREATE POLICY member_read ON public.commons_profiles
  FOR SELECT TO mangucodes_app
  USING (public.current_user_id() IS NOT NULL OR public.is_service_request());
CREATE POLICY member_insert ON public.commons_profiles
  FOR INSERT TO mangucodes_app
  WITH CHECK (public.is_service_request() OR "userId" = public.current_user_id());
CREATE POLICY member_update ON public.commons_profiles
  FOR UPDATE TO mangucodes_app
  USING (public.is_service_request() OR "userId" = public.current_user_id())
  WITH CHECK (public.is_service_request() OR "userId" = public.current_user_id());
CREATE POLICY member_delete ON public.commons_profiles
  FOR DELETE TO mangucodes_app
  USING (public.is_service_request() OR "userId" = public.current_user_id());

-- ---------------------------------------------------------------- commons_communities
CREATE POLICY member_read ON public.commons_communities
  FOR SELECT TO mangucodes_app
  USING (
    public.is_service_request()
    OR visibility = 'public'
    OR public.rls_is_community_member(id)
  );
CREATE POLICY member_insert ON public.commons_communities
  FOR INSERT TO mangucodes_app
  WITH CHECK (public.is_service_request() OR public.current_user_id() IS NOT NULL);
CREATE POLICY member_update ON public.commons_communities
  FOR UPDATE TO mangucodes_app
  USING (public.is_service_request() OR public.rls_is_community_manager(id))
  WITH CHECK (public.is_service_request() OR public.rls_is_community_manager(id) OR public.current_user_id() IS NOT NULL);
CREATE POLICY member_delete ON public.commons_communities
  FOR DELETE TO mangucodes_app
  USING (public.is_service_request() OR public.rls_is_community_manager(id));

-- ---------------------------------------------------------------- commons_community_members
CREATE POLICY member_read ON public.commons_community_members
  FOR SELECT TO mangucodes_app
  USING (
    public.is_service_request()
    OR "userId" = public.current_user_id()
    OR public.rls_is_community_manager("communityId")
  );
CREATE POLICY member_insert ON public.commons_community_members
  FOR INSERT TO mangucodes_app
  WITH CHECK (public.is_service_request() OR "userId" = public.current_user_id());
CREATE POLICY member_update ON public.commons_community_members
  FOR UPDATE TO mangucodes_app
  USING (public.is_service_request() OR "userId" = public.current_user_id() OR public.rls_is_community_manager("communityId"))
  WITH CHECK (public.is_service_request() OR "userId" = public.current_user_id() OR public.rls_is_community_manager("communityId"));
CREATE POLICY member_delete ON public.commons_community_members
  FOR DELETE TO mangucodes_app
  USING (public.is_service_request() OR "userId" = public.current_user_id() OR public.rls_is_community_manager("communityId"));

-- ---------------------------------------------------------------- commons_channels
CREATE POLICY member_read ON public.commons_channels
  FOR SELECT TO mangucodes_app
  USING (
    public.is_service_request()
    OR visibility = 'public'
    OR public.rls_is_channel_member(id)
    OR public.rls_is_community_manager("communityId")
  );
CREATE POLICY member_insert ON public.commons_channels
  FOR INSERT TO mangucodes_app
  WITH CHECK (
    public.is_service_request()
    OR public.current_user_id() IS NOT NULL
  );
CREATE POLICY member_update ON public.commons_channels
  FOR UPDATE TO mangucodes_app
  USING (public.is_service_request() OR public.rls_is_community_manager("communityId"))
  WITH CHECK (public.is_service_request() OR public.rls_is_community_manager("communityId") OR public.current_user_id() IS NOT NULL);
CREATE POLICY member_delete ON public.commons_channels
  FOR DELETE TO mangucodes_app
  USING (public.is_service_request() OR public.rls_is_community_manager("communityId"));

-- ---------------------------------------------------------------- commons_channel_members
CREATE POLICY member_read ON public.commons_channel_members
  FOR SELECT TO mangucodes_app
  USING (
    public.is_service_request()
    OR "userId" = public.current_user_id()
    OR public.rls_is_channel_member("channelId")
  );
CREATE POLICY member_insert ON public.commons_channel_members
  FOR INSERT TO mangucodes_app
  WITH CHECK (public.is_service_request() OR "userId" = public.current_user_id());
CREATE POLICY member_update ON public.commons_channel_members
  FOR UPDATE TO mangucodes_app
  USING (public.is_service_request() OR "userId" = public.current_user_id())
  WITH CHECK (public.is_service_request() OR "userId" = public.current_user_id());
CREATE POLICY member_delete ON public.commons_channel_members
  FOR DELETE TO mangucodes_app
  USING (public.is_service_request() OR "userId" = public.current_user_id());

-- ---------------------------------------------------------------- commons_conversations
CREATE POLICY member_read ON public.commons_conversations
  FOR SELECT TO mangucodes_app
  USING (
    public.is_service_request()
    OR public.rls_can_read_conversation(id)
  );
CREATE POLICY member_insert ON public.commons_conversations
  FOR INSERT TO mangucodes_app
  WITH CHECK (public.is_service_request() OR public.current_user_id() IS NOT NULL);
CREATE POLICY member_update ON public.commons_conversations
  FOR UPDATE TO mangucodes_app
  USING (public.is_service_request() OR public.rls_is_conversation_member(id))
  WITH CHECK (public.is_service_request() OR public.rls_is_conversation_member(id) OR public.current_user_id() IS NOT NULL);
CREATE POLICY member_delete ON public.commons_conversations
  FOR DELETE TO mangucodes_app
  USING (public.is_service_request());

-- ---------------------------------------------------------------- commons_conversation_members
CREATE POLICY member_read ON public.commons_conversation_members
  FOR SELECT TO mangucodes_app
  USING (
    public.is_service_request()
    OR "userId" = public.current_user_id()
    OR public.rls_is_conversation_member("conversationId")
  );
CREATE POLICY member_insert ON public.commons_conversation_members
  FOR INSERT TO mangucodes_app
  WITH CHECK (public.is_service_request() OR "userId" = public.current_user_id());
CREATE POLICY member_update ON public.commons_conversation_members
  FOR UPDATE TO mangucodes_app
  USING (public.is_service_request() OR "userId" = public.current_user_id())
  WITH CHECK (public.is_service_request() OR "userId" = public.current_user_id());
CREATE POLICY member_delete ON public.commons_conversation_members
  FOR DELETE TO mangucodes_app
  USING (public.is_service_request() OR "userId" = public.current_user_id());

-- ---------------------------------------------------------------- commons_messages
CREATE POLICY member_read ON public.commons_messages
  FOR SELECT TO mangucodes_app
  USING (
    public.is_service_request()
    OR public.rls_can_read_conversation("conversationId")
  );
CREATE POLICY member_insert ON public.commons_messages
  FOR INSERT TO mangucodes_app
  WITH CHECK (
    public.is_service_request()
    OR ("authorId" = public.current_user_id() AND public.rls_can_read_conversation("conversationId"))
  );
CREATE POLICY member_update ON public.commons_messages
  FOR UPDATE TO mangucodes_app
  USING (public.is_service_request() OR "authorId" = public.current_user_id())
  WITH CHECK (public.is_service_request() OR "authorId" = public.current_user_id());
CREATE POLICY member_delete ON public.commons_messages
  FOR DELETE TO mangucodes_app
  USING (public.is_service_request() OR "authorId" = public.current_user_id());

-- ---------------------------------------------------------------- commons_message_reactions
CREATE POLICY member_read ON public.commons_message_reactions
  FOR SELECT TO mangucodes_app
  USING (
    public.is_service_request()
    OR EXISTS (
      SELECT 1 FROM public.commons_messages m
      WHERE m.id = commons_message_reactions."messageId"
        AND public.rls_can_read_conversation(m."conversationId")
    )
  );
CREATE POLICY member_insert ON public.commons_message_reactions
  FOR INSERT TO mangucodes_app
  WITH CHECK (
    public.is_service_request()
    OR ("userId" = public.current_user_id() AND EXISTS (
      SELECT 1 FROM public.commons_messages m
      WHERE m.id = commons_message_reactions."messageId"
        AND public.rls_can_read_conversation(m."conversationId")
    ))
  );
CREATE POLICY member_update ON public.commons_message_reactions
  FOR UPDATE TO mangucodes_app
  USING (public.is_service_request() OR "userId" = public.current_user_id())
  WITH CHECK (public.is_service_request() OR "userId" = public.current_user_id());
CREATE POLICY member_delete ON public.commons_message_reactions
  FOR DELETE TO mangucodes_app
  USING (public.is_service_request() OR "userId" = public.current_user_id());

-- ---------------------------------------------------------------- commons_threads
CREATE POLICY member_read ON public.commons_threads
  FOR SELECT TO mangucodes_app
  USING (
    public.is_service_request()
    OR EXISTS (
      SELECT 1 FROM public.commons_messages m
      WHERE m.id = commons_threads."messageId"
        AND public.rls_can_read_conversation(m."conversationId")
    )
  );
CREATE POLICY member_insert ON public.commons_threads
  FOR INSERT TO mangucodes_app
  WITH CHECK (
    public.is_service_request()
    OR EXISTS (
      SELECT 1 FROM public.commons_messages m
      WHERE m.id = commons_threads."messageId"
        AND public.rls_can_read_conversation(m."conversationId")
    )
  );
CREATE POLICY member_update ON public.commons_threads
  FOR UPDATE TO mangucodes_app
  USING (public.is_service_request() OR public.current_user_id() IS NOT NULL)
  WITH CHECK (public.is_service_request() OR public.current_user_id() IS NOT NULL);
CREATE POLICY member_delete ON public.commons_threads
  FOR DELETE TO mangucodes_app
  USING (public.is_service_request());

-- ---------------------------------------------------------------- commons_discussions
CREATE POLICY member_read ON public.commons_discussions
  FOR SELECT TO mangucodes_app
  USING (
    public.is_service_request()
    OR "authorId" = public.current_user_id()
    OR "conversationId" IS NULL
    OR public.rls_can_read_conversation("conversationId")
  );
CREATE POLICY member_insert ON public.commons_discussions
  FOR INSERT TO mangucodes_app
  WITH CHECK (public.is_service_request() OR "authorId" = public.current_user_id());
CREATE POLICY member_update ON public.commons_discussions
  FOR UPDATE TO mangucodes_app
  USING (public.is_service_request() OR "authorId" = public.current_user_id())
  WITH CHECK (public.is_service_request() OR "authorId" = public.current_user_id());
CREATE POLICY member_delete ON public.commons_discussions
  FOR DELETE TO mangucodes_app
  USING (public.is_service_request() OR "authorId" = public.current_user_id());

-- ---------------------------------------------------------------- commons_polls
CREATE POLICY member_read ON public.commons_polls
  FOR SELECT TO mangucodes_app
  USING (
    public.is_service_request()
    OR EXISTS (
      SELECT 1 FROM public.commons_discussions d
      WHERE d.id = commons_polls."discussionId"
        AND (d."authorId" = public.current_user_id()
             OR d."conversationId" IS NULL
             OR public.rls_can_read_conversation(d."conversationId"))
    )
  );
CREATE POLICY member_insert ON public.commons_polls
  FOR INSERT TO mangucodes_app
  WITH CHECK (
    public.is_service_request()
    OR EXISTS (
      SELECT 1 FROM public.commons_discussions d
      WHERE d.id = commons_polls."discussionId"
        AND d."authorId" = public.current_user_id()
    )
  );
CREATE POLICY member_update ON public.commons_polls
  FOR UPDATE TO mangucodes_app
  USING (public.is_service_request())
  WITH CHECK (public.is_service_request() OR public.current_user_id() IS NOT NULL);
CREATE POLICY member_delete ON public.commons_polls
  FOR DELETE TO mangucodes_app
  USING (public.is_service_request());

-- ---------------------------------------------------------------- commons_poll_options
CREATE POLICY member_read ON public.commons_poll_options
  FOR SELECT TO mangucodes_app
  USING (
    public.is_service_request()
    OR EXISTS (
      SELECT 1 FROM public.commons_polls p
      JOIN public.commons_discussions d ON d.id = p."discussionId"
      WHERE p.id = commons_poll_options."pollId"
        AND (d."authorId" = public.current_user_id()
             OR d."conversationId" IS NULL
             OR public.rls_can_read_conversation(d."conversationId"))
    )
  );
CREATE POLICY member_insert ON public.commons_poll_options
  FOR INSERT TO mangucodes_app
  WITH CHECK (
    public.is_service_request()
    OR EXISTS (
      SELECT 1 FROM public.commons_polls p
      JOIN public.commons_discussions d ON d.id = p."discussionId"
      WHERE p.id = commons_poll_options."pollId"
        AND d."authorId" = public.current_user_id()
    )
  );
CREATE POLICY member_update ON public.commons_poll_options
  FOR UPDATE TO mangucodes_app
  USING (public.is_service_request())
  WITH CHECK (public.is_service_request() OR public.current_user_id() IS NOT NULL);
CREATE POLICY member_delete ON public.commons_poll_options
  FOR DELETE TO mangucodes_app
  USING (public.is_service_request());

-- Rollback:
-- DROP FUNCTION IF EXISTS public.rls_can_read_conversation(integer) CASCADE;
-- DROP FUNCTION IF EXISTS public.rls_is_conversation_member(integer) CASCADE;
-- DROP FUNCTION IF EXISTS public.rls_can_read_channel(integer) CASCADE;
-- DROP FUNCTION IF EXISTS public.rls_is_channel_member(integer) CASCADE;
-- DROP FUNCTION IF EXISTS public.rls_is_community_manager(integer) CASCADE;
-- DROP FUNCTION IF EXISTS public.rls_is_community_member(integer) CASCADE;
-- DROP FUNCTION IF EXISTS public.rls_is_service() CASCADE;
-- DROP FUNCTION IF EXISTS public.rls_uid() CASCADE;
-- then for each table: DROP POLICY member_*; CREATE POLICY app_access ... USING (true) WITH CHECK (true);
