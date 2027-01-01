-- Group conversation administration: explicit role on conversation members.
ALTER TABLE commons_conversation_members
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'member';

-- Backfill: earliest member of each group conversation becomes owner.
UPDATE commons_conversation_members cm
SET role = 'owner'
WHERE cm.id IN (
  SELECT DISTINCT ON ("conversationId") id
  FROM commons_conversation_members
  ORDER BY "conversationId", "joinedAt" ASC
) AND EXISTS (SELECT 1 FROM commons_conversations c WHERE c.id = cm."conversationId" AND c.kind = 'group');

-- RLS: RBAC tables default-deny for anon/authenticated; service role (postgres) bypasses.
ALTER TABLE role_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_audit_log ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  -- Authenticated read of their own assignments only (if role exists).
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='role_assignments' AND policyname='role_assignments_self_read') THEN
      CREATE POLICY role_assignments_self_read ON role_assignments FOR SELECT TO authenticated USING ("principalId" = (current_setting('request.jwt.claim.sub', true))::int);
    END IF;
  END IF;
END $$;