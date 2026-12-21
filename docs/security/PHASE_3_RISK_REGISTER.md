# Phase 3 Risk Register

Date: 2026-12-21

## Open findings

### F-01 High - Database runtime role has BYPASSRLS
- File/area: server/db.ts, production connection string
- Root cause: app connects as postgres role which has BYPASSRLS=true; RLS not enforced at runtime.
- Impact: any SQL injection or ORM misuse bypasses row-level policies.
- Remediation: create least-privilege role, grant only needed tables, remove BYPASSRLS, update DATABASE_URL. Requires migration-user approval and testing.
- Status: BLOCKED (role creation + verification needed). Not fixed.

### F-02 Medium - No double-submit CSRF token
- Area: server/_core (CSRF guard)
- Root cause: origin/Sec-Fetch-Site guard only; no synchronizer token.
- Impact: relies on SameSite cookies; weaker against certain cross-site scenarios.
- Remediation: issue CSRF token in session, validate on state-changing requests.
- Status: PARTIAL (origin guard present).

### F-03 Medium - No unified durable audit log
- Area: database schema / server
- Root cause: audit spread across bot_audit_log, tool_audit_log, ai_security_incidents, moderation_actions.
- Impact: incomplete forensic trail for security events.
- Remediation: create security_audit_log table + helper, log auth/security events.
- Status: NOT STARTED.

### F-04 Medium - No request IDs
- Area: server middleware
- Root cause: no X-Request-Id generation/propagation.
- Impact: harder to correlate logs and incidents.
- Remediation: add middleware generating request ID, include in logs/responses.
- Status: NOT STARTED.

### F-05 Medium - Backup/restore unverified
- Area: operations
- Root cause: no pg_dump binary; Supabase managed backups not verified; no restore drill.
- Impact: unverified RPO/RTO (target 24h/4h).
- Remediation: obtain pg_dump or verify Supabase managed backups; perform isolated restore drill.
- Status: BLOCKED.

### F-06 Medium - GitHub CI not executed
- Area: .github/workflows/ci.yml
- Root cause: workflow file untracked/not pushed; 0 runs on GitHub.
- Impact: CI claims are local only.
- Remediation: push workflow, trigger run, record result.
- Status: NOT RUN.

### F-07 Low - FORCE RLS not enabled
- Area: database
- Root cause: RLS enabled but FORCE RLS off on all 89 tables.
- Impact: table owner (postgres) bypasses RLS; combined with F-01.
- Remediation: enable FORCE RLS where appropriate after F-01.
- Status: NOT STARTED.

### F-08 Low - Realtime publication empty
- Area: database
- Root cause: supabase_realtime has 0 members.
- Impact: none (app does not use Supabase Realtime for data; uses custom transport).
- Status: ACCEPTED.

## Accepted risks

- P3-06 malware scanning: DEFERRED by owner decision. Residual risk: malicious uploads not scanned.
- Forge presigned URL TTL: Forge-controlled, not independently verified.
- Ad-hoc LiveKit rooms: open to authenticated users by design.

## Closed/verified

- Atomic channel creation, direct dedup, group creation: VERIFIED (tests).
- LiveKit room authorization: VERIFIED (7 tests).
- CSRF origin guard: IMPLEMENTED (H5).
- IP hashing (sha256): VERIFIED.
- Shared rate limiter (DB): IMPLEMENTED.
- channels.slug unique: VERIFIED (production).
- dmKey unique: VERIFIED (production).
- Session lifecycle + password-change revocation: IMPLEMENTED + tested.
- Storage proxy (private/attachments): IMPLEMENTED.