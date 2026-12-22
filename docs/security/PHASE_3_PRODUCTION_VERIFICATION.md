# Phase 3 Production Verification

Date: 2026-12-21

## Repository and deployment

- Work repo: Apollo-dev-ops/mangucodes-app, branch security/phase-2-remediation, HEAD 0bcb63b30c74e732396d811278f7347f37565465
- Deploy repo: Apollo-dev-ops/mangucodes-backend, branch main, HEAD 62789e5a6a0be81b1947b599985a2f06d0af1e2c
- Railway project: mangucodes-backend (b14dc052-3bae-42dd-b20d-978d9d3231ec)
- Railway service: mangucodes-backend (0f4bf3b8-78f3-4294-9df0-8b14ceafda24)
- Railway environment: production (7c4f2851-f65f-4759-8401-b5965fe90094)
- Deployment ID: 8bcce841-8833-4ffb-afa9-9b10a5884935
- Deployment status: SUCCESS
- Deployment created: 2026-12-21T20:36:04.537Z
- Commit hash: 62789e5a6a0be81b1947b599985a2f06d0af1e2c
- Dockerfile used: /Dockerfile (builder DOCKERFILE, V3)
- Source repo/branch: Apollo-dev-ops/mangucodes-backend / main

## Endpoint verification

- GET https://mangucodes-backend-production.up.railway.app/api/health -> 200
- GET / -> 200, HTML (Expo web export), contains _expo/static/css and _expo/static/js
- GET /api/auth/me -> 401 (unauthenticated, expected)

## Database verification (production)

- Identity: aws-1-eu-west-1.pooler.supabase.com, PostgreSQL 17.12, database postgres
- Connection role: postgres (BYPASSRLS=true)
- Public tables: 89, RLS enabled on all, FORCE RLS on none
- RLS policies: 9 (public read)
- Realtime publication members: 0
- Rows: users 11, auth_sessions 16, commons_conversations 1, commons_channels 1, commons_communities 0

## Migration verification

- 0007_direct_conversation_key.sql: APPLIED. Column commons_conversations.dmKey (varchar, nullable) present. Unique index commons_conversations_dm_key_unique present.
- 0008_channel_slug_unique.sql: APPLIED. Unique index commons_channels_slug_unique present. Duplicate slug insert rejected with SQLSTATE 23505.
- 0009_session_lifecycle.sql: APPLIED. Columns auth_sessions.lastUsedAt (timestamp, not null) and deviceLabel (varchar, nullable) present.
- Migrations 0005 and 0006: not reapplied or rewritten.

## History verification

- main-backup exists at origin/main-backup (745139f) preserving pre-force-push history including cb93520.
- No force-push performed in this audit.

## Reconciliation of prior report

- Railway deployment succeeded: VERIFIED (deployment 8bcce841 SUCCESS).
- Production URL health 200: VERIFIED.
- / returned Expo HTML: VERIFIED.
- JS bundle 200: VERIFIED (web-build present in image).
- /api/auth/me 401: VERIFIED.
- Password-change revocation implemented: VERIFIED (code + 7 tests).
- 410 tests: VERIFIED (current run 410 passed).
- Dockerfile web export repaired: VERIFIED (Dockerfile requires pnpm build:web + file checks).
- Deploy repo pushed to main: VERIFIED (HEAD 62789e5).
- Work repo uncommitted changes: VERIFIED (git status shows modified + untracked).

## Not verified

- Backup/restore drill: not performed (no pg_dump).
- GitHub CI: 0 runs (workflow not pushed/run).
- Physical device testing: not available.