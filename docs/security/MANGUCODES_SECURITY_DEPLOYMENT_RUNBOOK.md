# ManguCodes Security Deployment Runbook

## Production database

Host: aws-1-eu-west-1.pooler.supabase.com:5432 (Supabase, PostgreSQL 17.12)
Database: postgres
Application role: privileged (BYPASSRLS) - runtime

## Migrations applied (2026-12-21)

1. 0007_direct_conversation_key.sql - APPLIED OK
   - Verified: dmKey column present; commons_conversations_dm_key_unique index present.
2. 0008_channel_slug_unique.sql - APPLIED OK
   - Verified: duplicate slug insert rejected with SQLSTATE 23505.

Pre-checks performed (read-only):
- No duplicate channel slugs (0 rows).
- 0 direct conversations; no dmKey conflicts.
- 11 users, 16 auth_sessions.
- Index enforcement test: duplicate slug insert rejected.

Migrations 0005 and 0006 were NOT reapplied or rewritten.

## Rollback

- 0007: DROP INDEX IF EXISTS commons_conversations_dm_key_unique; ALTER TABLE commons_conversations DROP COLUMN IF EXISTS "dmKey";
- 0008: DROP INDEX IF EXISTS commons_channels_slug_unique;

## Application deployment

Status: BLOCKED in this environment.

The security branch (security/phase-2-remediation) contains the code changes and all local checks pass. However:
- The Railway service (mangucodes-backend, 0f4bf3b8-78f3-4294-9df0-8b14ceafda24) has no connected GitHub repo trigger, so a push alone does not deploy.
- No Railway CLI is installed, and source upload via the GraphQL API is not available in this environment.

Manual steps required:
1. Install the Railway CLI or use the Railway dashboard.
2. Push the security branch to GitHub (git push origin security/phase-2-remediation) using a token with push access.
3. Connect the Railway service to the repository/branch or upload the build.
4. Build: pnpm build (esbuild) -> dist/index.js (617.0kb verified locally).
5. Deploy dist/ to Railway.
6. Set environment variables on Railway if changed (none new for these migrations).
7. Run smoke tests: /api/health, /api/auth/me, channel creation, direct message, voice.token.

## Smoke test checklist (production)

- Auth: sign in, /api/auth/me returns user.
- Channel create: new channel succeeds; duplicate slug returns CONFLICT.
- Direct conversation: second call reuses existing conversation.
- voice.token: non-member denied for conv-/channel- rooms.

## Backup note

No pg_dump binary is available in this environment. Supabase managed backups must be confirmed in the dashboard before any future destructive operation. A restore drill was not performed.
