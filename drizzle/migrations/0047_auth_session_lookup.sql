-- One-statement session lookup for the API.
--
-- The session row is read before the caller is known, and the owner policy on
-- auth_sessions needs the service flag. Opening a service transaction for that
-- one read costs three extra round trips to the remote database on every
-- signed-in request. This function runs with the definer's rights and returns
-- only the one user that matches a valid session token hash.
--
-- The caller must already hold the exact hash of a 256-bit session token, so
-- the function gives no more than the service-level select it replaces.

CREATE OR REPLACE FUNCTION public.auth_session_user(p_token_hash text)
RETURNS SETOF public.users
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.*
  FROM public.auth_sessions s
  JOIN public.users u ON u.id = s."userId"
  WHERE s."tokenHash" = p_token_hash
    AND s."revokedAt" IS NULL
    AND s."expiresAt" > now()
    AND u."deletedAt" IS NULL
    AND u."compromisedAt" IS NULL
    AND u."accountLocked" = false
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.auth_session_user(text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mangucodes_app') THEN
    GRANT EXECUTE ON FUNCTION public.auth_session_user(text) TO mangucodes_app;
  END IF;
END $$;
