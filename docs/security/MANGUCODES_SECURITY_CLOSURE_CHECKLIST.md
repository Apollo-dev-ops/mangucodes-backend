# ManguCodes Security Closure Checklist

Status values: NOT STARTED, INVESTIGATING, IMPLEMENTED, TESTING, VERIFIED, BLOCKED, DEFERRED, ACCEPTED RISK.

Evidence rule: a status marked VERIFIED needs a command result or a deployed
check with a commit and deployment id. "Documented" means a report claims it but
this Phase 0 pass did not re-run it.

## Foundation
- Full repository reassessment: VERIFIED (source review of both repositories)
- Threat model: IMPLEMENTED (docs)
- Security architecture documentation: IMPLEMENTED

## Authorization
- LiveKit room authorization: VERIFIED (7 tests)
- Atomic channel creation: VERIFIED (8 tests)
- Direct conversation deduplication: VERIFIED (8 tests)
- Group creation integrity: VERIFIED (11 tests)
- Private-resource access: IMPLEMENTED (server-side checks)
- Membership consistency: VERIFIED (tests)

## Authentication
- Session rotation: NOT STARTED
- Idle expiration: IMPLEMENTED (7-day idle, `sessions.ts`; tests)
- Absolute expiration: IMPLEMENTED (30-day TTL; tests)
- Session listing: IMPLEMENTED (`listSessions`)
- Session revocation: IMPLEMENTED (logout, per-session revoke)
- Sign out everywhere: IMPLEMENTED (`revokeAllForUser`)
- Password-change revocation: IMPLEMENTED (7 session tests)
- Compromised-account handling: NOT STARTED
- Admin MFA: NOT STARTED
- Step-up authentication: NOT STARTED

## Database
- Least-privilege runtime role: VERIFIED (local; production documented)
  - Local: role `mangucodes_app` has `NOBYPASSRLS`, `NOSUPERUSER`; coverage
    check exit 0 over 90/90 public tables (Phase 0, 2026-12-22).
  - Production: role switch and row-count parity recorded for deployment
    `1d8e6038`; not re-run in this pass.
- RLS second-layer protections: VERIFIED (local)
  - 31 private tables carry `owner_access`; the other tables carry the
    role-scoped `app_access` policy.
  - `scripts/rls-per-user-check.mjs` 10/10, `tests/rls-user-scope.test.ts` 4/4.
- Statement timeouts: IMPLEMENTED (`statement_timeout` 30 s,
  `idle_in_transaction_session_timeout` 120 s in `userScope.ts`)
- Connection-pool safeguard: IMPLEMENTED (`DB_POOL_MAX - 2` transaction
  slots, `DB_TX_WAIT_MS` queue limit, 40-request burst test)
- Transaction safety: VERIFIED (channel/group/direct)
- Unique constraints: VERIFIED (0005, 0007, 0008)
- Foreign-key integrity: IMPLEMENTED
- Channel backfill preparation: IMPLEMENTED (0007)
- Migration validation: VERIFIED (local 0001-0014 applied in order)
- Audit-log integrity: IMPLEMENTED AND VERIFIED (local); production migration
  pending
  - Migration `0015_security_audit_log_append_only.sql` replaces the permissive
    `app_access` policy with `audit_read` (SELECT) and `audit_append` (INSERT),
    and revokes all table privileges from the runtime role before granting
    `SELECT, INSERT` back.
  - Local evidence (`phase01_rls`): `scripts/audit-log-immutability.mjs` 18/18
    checks pass as `mangucodes_app`; UPDATE, DELETE and TRUNCATE fail with
    `42501`. `tests/audit-log-immutability.test.ts` 4/4 pass.
  - Production: APPLIED 2026-12-22 with deploy `a11af1ec` (commit `01c658d`).
    `scripts/audit-log-immutability.mjs` run as `mangucodes_app` on the
    production database: 18/18 checks pass, exit 0. Audit rows stayed at 12.
  - Residual: the table owner and superusers can still change rows. Retention
    must be a separate, reviewed owner-run job.

## API
- CSRF token protection: VERIFIED (local)
  - Double-submit token, canonical cookie/header names only, Origin /
    Fetch Metadata guard, and binding to the session token hash.
  - `tests/csrf.test.ts` 29 tests; production rejection rows recorded.
- Secure cookies: IMPLEMENTED (HttpOnly, Secure, SameSite)
- CORS restrictions: IMPLEMENTED
- Input validation: IMPLEMENTED (Zod)
- Output filtering: IMPLEMENTED (conversations.list explicit fields)
- API rate limits: IMPLEMENTED
- IP hashing: VERIFIED (sha256)
- Rate-limit cleanup: IMPLEMENTED
- Safe errors: IMPLEMENTED
- Request IDs: IMPLEMENTED (`X-Request-Id`, validated or generated; test)
  - Production 2026-12-22 after deploy `a11af1ec`: `GET /api/health` returned
    200 with `x-request-id: d54f1990-eb58-4301-85ce-8b131a0cc2fa`. Propagation
    is confirmed. The earlier missing header came from the older build.

## Storage
- Presigned URL TTL: ACCEPTED RISK (Forge-controlled)
- Access authorization: IMPLEMENTED (storageProxy blocks private/attachments)
- Object-key isolation: IMPLEMENTED
- Upload validation: IMPLEMENTED (size/type)
- File-size restrictions: IMPLEMENTED
- External provider verification: DOCUMENTED

## Reliability
- Query optimization: PARTIAL
- N+1 removal: PARTIAL
- Pagination: PARTIAL
- Graceful shutdown: IMPLEMENTED
- Background worker reliability: IMPLEMENTED
- Idempotency: IMPLEMENTED

## DevSecOps
- GitHub Actions: IMPLEMENTED
  - `mangucodes-app`: typecheck, lint, tests, build, dependency audit, secret scan.
  - `mangucodes-backend`: typecheck, lint, schema + migrations, seed, RLS
    coverage, per-user RLS, tests, build.
- Dependency audit: IMPLEMENTED in `mangucodes-app` CI (`--audit-level=high`).
  The backend lockfile still has older ranges; its CI does not run the audit.
- Secret scanning: IMPLEMENTED (gitleaks, app CI)
- Static analysis: NOT STARTED
- Branch protection recommendations: DOCUMENTED
- Secure CI credentials: IMPLEMENTED (least-privilege permissions)

## Operations
- Security audit trail: VERIFIED (local; `security_audit_log`, request id)
- Error tracking: NOT STARTED
- Security monitoring: NOT STARTED
- Alerting: BLOCKED (no destination)
- Backup verification: DOCUMENTED (production drill: 90 tables, 15,793 rows,
  0 mismatches; policy in `BACKUP_POLICY.md`). No tool-level proof was
  available in this pass.
- Restore drill: DOCUMENTED (same drill; not re-run)

## Privacy
- Account export: NOT STARTED
- Account deletion: NOT STARTED
- Retention policy: NOT STARTED
- Administrative access auditing: PARTIAL

## Explicitly deferred
- P3-06 malware scanning: DEFERRED (owner decision; keep explicit)
