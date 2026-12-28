-- Phase 2: an account must prove its email address before it can sign in.
--
-- New registrations already start with emailVerified = false. This marks any
-- legacy row that has no flag value. Verification links are sent by
-- scripts/send-reverification.mjs (dry run first).
UPDATE users
SET "emailVerified" = false
WHERE "emailVerified" IS NULL;

-- A session that was issued before this gate must not keep an unverified
-- account signed in. Revoking it is the point of the gate: sign-in now fails
-- until the address is proven.
DELETE FROM auth_sessions
WHERE "userId" IN (
  SELECT id FROM users
  WHERE "emailVerified" = false AND "deletedAt" IS NULL
);

-- Existing unverified accounts are now the set the script reports. The column
-- keeps its not-null default; no table or dependency is added.
