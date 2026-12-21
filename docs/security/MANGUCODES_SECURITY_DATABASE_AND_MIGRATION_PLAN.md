# ManguCodes Security Database and Migration Plan

## Migration inventory

- 0005, 0006: previously applied in production. Do not rewrite or reapply.
- 0007_direct_conversation_key.sql: applied 2026-12-21. Adds dmKey column + unique index.
- 0008_channel_slug_unique.sql: applied 2026-12-21. Unique index on channel slug.

## Least-privilege role (not yet applied)

Plan:
1. Create application role `mangucodes_app` with CONNECT, USAGE on schema, and SELECT/INSERT/UPDATE/DELETE on required tables.
2. Revoke BYPASSRLS from runtime role.
3. Keep migration role separate with DDL privileges.
4. Enable RLS policies as second layer for commons_conversations and commons_messages.
5. Test in isolated DB before production.

Status: BLOCKED (requires role creation approval and testing).

## Backup and restore

- Supabase managed backups: unverified in this run.
- No pg_dump binary available locally.
- Restore drill: not performed.
