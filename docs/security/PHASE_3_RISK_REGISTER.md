# Phase 3 Risk Register

Date: 2026-12-21

## Closed / verified

### F-03 Medium - Durable security audit log: FIXED AND VERIFIED
- Area: database schema / server/_core/auditLog.ts
- Implementation: security_audit_log table (migration 0010), recordAuditEvent helper. Wired into CSRF rejection and auth logout/logout-all/password-change.
- Production: migration applied; insert+read verified; 0 rows at baseline (cleaned test row).
- Tests: tests/audit-log.test.ts (4 tests) pass.
- Sensitive data: passwords/tokens/cookies/private messages never logged.
- Failure safety: audit failures do not interrupt primary operations.

### F-04 Medium - Request tracing: FIXED AND VERIFIED
- Area: server/_core/requestId.ts
- Implementation: validates/sanitizes incoming X-Request-Id (max 128, safe charset) or generates UUID; sets response header; registered first in middleware chain.
- Production: deployment 70cf48df, commit 4cc7c46; X-Request-Id present and echoes valid incoming id.
- Tests: tests/request-id.test.ts (6 tests) pass, including uniqueness across 20 concurrent requests.

## Formally accepted residual risks

### F-01 High - Database runtime role has BYPASSRLS: ACCEPTED RESIDUAL RISK
- Actual state: production runtime role is `postgres` with rolbypassrls=true, rolcreaterole=true, rolreplication=true. 90 public tables, all with RLS enabled, only 9 have policies.
- Impact: any SQL injection or ORM misuse bypasses row-level policies.
- Compensating controls: server-side authorization on all data access; database not exposed to clients; credentials only in server env; parameterized queries via Drizzle; input validation at boundaries.
- Reason not fixed: switching to a restricted role would default-deny the 81 policy-less tables and break legitimate operations. Building full RLS coverage is a multi-sprint programme beyond this closure pass.
- Future treatment: dedicated RLS policy programme per table, then create least-privilege role and switch DATABASE_URL. Do not enable FORCE RLS without policies.
- Owner acceptance: accepted for Phase 3 closure; tracked for Phase 4.

### F-02 Medium - No double-submit CSRF token: ACCEPTED RESIDUAL RISK
- Actual state: Origin + Sec-Fetch-Site guard (H5) protects all cookie-authenticated writes. Native Bearer clients and unauthenticated writes are out of scope.
- Impact: relies on Origin/Fetch Metadata signals; no synchronizer token.
- Compensating controls: Origin allow-list, Sec-Fetch-Site validation, SameSite cookie handling, CORS.
- Reason not fixed: double-submit token requires client changes across Expo web and native plus session issuance changes; risk of breaking production auth flows.
- Future treatment: add CSRF token to session and validate on state-changing requests after client migration.
- Owner acceptance: accepted for Phase 3 closure; tracked for Phase 4.

### F-05 Medium - Backup/restore unverified: ACCEPTED (PROVIDER-DEPENDENT)
- Actual state: no pg_dump binary available; Supabase management API access not available (no service role / management token). Managed backup frequency, retention, PITR not verifiable.
- Impact: unverified RPO/RTO (target 24h/4h).
- Compensating controls: Supabase managed backups (provider default); deployment repo in Git; migrations versioned.
- Reason not verified: missing provider access and credentials.
- Future treatment: obtain Supabase management access or service role; verify backup frequency/retention/PITR; perform isolated restore drill (never over production).
- Owner acceptance: accepted for Phase 3 closure; tracked for Phase 4.

### F-06 Medium - GitHub CI not published: BLOCKED (PERMISSIONS)
- Actual state: .github/workflows/ci.yml implemented locally (TypeScript, lint, tests, builds, web export). GitHub token lacks `workflow` scope; publication blocked. 0 CI runs.
- Impact: no automated CI verification; manual checks only.
- Compensating controls: local tsc/lint/vitest/build/web-export all pass (420 tests).
- Reason not published: token scopes are admin:repo_hook, public_repo, repo:invite, repo:status, repo_deployment, security_events — no `workflow`.
- Future treatment: owner uploads workflow with a token that has `workflow` scope, or grants it. Then execute and verify.
- Owner acceptance: accepted for Phase 3 closure; carry CI verification into Phase 4.

## Deferred

### P3-06 Malware scanning: DEFERRED (owner decision)
- Not implemented. Excluded from Phase 3 scope by owner.