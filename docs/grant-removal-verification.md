# Public-grant removal verification (Stage 2 item 2.7)

Migration: `drizzle/migrations/0016_revoke_public_api_role_privileges.sql`.

## Local verification (2026-12-25)

```
SELECT grantee, count(*) FROM information_schema.role_table_grants
WHERE grantee IN ('anon','authenticated') GROUP BY grantee;
```

Result: 0 rows. `anon` and `authenticated` hold 0 table grants.

## Production

The owner must run migration 0016 as the database owner (the runtime role
cannot revoke its own grants). After running, re-run the query above and
confirm 0 rows. Until then, this item stays open on production.