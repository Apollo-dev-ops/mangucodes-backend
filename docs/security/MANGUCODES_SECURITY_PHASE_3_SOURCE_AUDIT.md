# ManguCodes Security Phase 3: Independent Source Audit

Date: 2026-12-21. Auditor: repository inspection on branch `security/phase-2-remediation`.

## 1. Repository and commit reviewed

- Repository: `Apollo-dev-ops/mangucodes-app`, package `mangucodes`.
- Branch: `security/phase-2-remediation`.
- Baseline commit SHA (last committed): `0bcb63b30c74e732396d811278f7347f37565465`.
- Remote: `origin/security/phase-2-remediation`, up to date with the baseline before edits.
- Working tree at audit start: 4 modified tracked files plus 9 untracked files (the Phase 3.2 batch). All preserved; no commits, pushes, deploys or production changes were made.
- Database used for tests: `postgresql://mangu:mangu@127.0.0.1:55432/mangucodes_test` (loopback only). No production database was accessed.

## 2. Method

This audit inspected the actual source, migrations, tests, CI workflow and git history. It did not rely on the implementation report as proof. Commands run: `git status`, `git diff`, `git log`, `tsc --noEmit`, full Vitest suite, `expo lint`, `pnpm build`, focused tests.

## 3. Scope reviewed

- Channel creation (`channels.create`), direct-message deduplication (`createDirect`), group creation (`createGroup`).
- LiveKit room authorization (`voice.token`).
- Migrations `0007` and `0008`, Drizzle schema.
- CI workflow `.github/workflows/ci.yml`.
- Surrounding controls: rate limiting, client IP, CSRF, CORS, security headers, session handling, storage proxy, Realtime guard, test database guard.

## 4. Findings

### Critical
None found in the inspected code.

### High

- H1. Migration `0008_channel_slug_unique.sql` skipped index creation when duplicate slugs existed, while application code assumed uniqueness. This could leave a production database without the constraint. **Fixed**: migration now fails clearly on duplicates.
- H2. `voice.token` for a channel room checked `channelMembers` only, without verifying the channel still exists. A stale membership row for a deleted channel could mint a token. **Fixed**: channel existence is checked first.
- H3. `voice.token` for a conversation room did not verify the conversation exists or its kind. A member of a channel conversation could mint a `conv-<id>` token. **Fixed**: conversation must exist and must not be a channel conversation.

### Medium

- M1. Raw client IP was stored in the `rate_limit_counters` key. **Fixed**: the IP is hashed before it is written.
- M2. Open (ad-hoc) LiveKit rooms are reachable by any authenticated user who knows or guesses the room name. This is a documented product decision for the live screen. Recommendation: keep ad-hoc rooms but issue unguessable server-generated names, or move them to entity-backed rooms. Not changed, to avoid removing functionality.
- M3. `channels.slug` unique index is global, not per community. Two channels in different communities cannot share a slug. This is stricter than strictly necessary but safe. Documented as an accepted constraint.
- M4. CI workflow had no explicit `permissions` block, so it used the default token scope. **Fixed**: `permissions: contents: read`.

### Low

- L1. `storageProxy` passes `req.params[0]` to Forge as a path. The storage keys are already normalized by callers, but a direct request with `..` segments is not rejected at the proxy. Low risk because Forge validates the path. Not changed.
- L2. `storageGetSignedUrl` expiry is controlled by Forge and is not bounded by this application. Documented.
- L3. `createGroup` allows up to 50 entries in `userIds` and rejects at runtime when the total exceeds 50. The rejection is late but correct. Not changed.
- L4. The `gitleaks` action may require a license for private repositories. Operational, not a code defect.

## 5. Verified controls

- Channel creation is transactional and rolls back on failure.
- Direct conversations use a canonical `lowId:highId` key with a unique index; reversed order reuses the same row; declined requests stay declined.
- Group creation validates self, duplicates, non-positive ids, missing users, the 50-person cap and reciprocal blocks, in one transaction.
- `conversations.list` returns explicit fields and never exposes `dmKey`.
- CSRF guard checks the origin whenever the session cookie is present.
- Client IP is taken from `X-Real-IP` only when `TRUST_RAILWAY_EDGE=true`.
- Rate limiter is shared through the database and fails closed on auth routes in production.
- Test database guard refuses non-loopback hosts.
- Realtime guard warns when private tables are published.

## 6. Assumptions

- The Phase 3.2 batch is the "latest implementation" under review.
- Migrations `0005` and `0006` are already applied to production and were not touched.
- Malware scanning is explicitly deferred and was not implemented.
- Production database access is not available in this sandbox.
