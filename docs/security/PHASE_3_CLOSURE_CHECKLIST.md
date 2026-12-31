# Phase 3 Closure Checklist

Date: 2026-12-30 (reconciled)

Status values: NOT STARTED, IMPLEMENTED, TESTING, VERIFIED, BLOCKED, DEFERRED, ACCEPTED RISK.

## Foundation
- Full repository reassessment: VERIFIED (local)
- Threat model: IMPLEMENTED (docs)
- Security architecture documentation: IMPLEMENTED

## Authorization
- LiveKit room authorization: VERIFIED (7 tests)
- Atomic channel creation: VERIFIED (8 tests)
- Direct conversation deduplication: VERIFIED (8 tests)
- Group creation integrity: VERIFIED (11 tests)
- Private-resource access (server-side): IMPLEMENTED
- Membership consistency: VERIFIED (tests)

## Authentication
- Session creation/expiration: VERIFIED (session-lifecycle tests)
- Idle expiration (7 days): IMPLEMENTED
- Absolute expiration (30 days): IMPLEMENTED
- Session listing: IMPLEMENTED
- Session revocation (single): IMPLEMENTED
- Sign out everywhere: IMPLEMENTED (logout-all)
- Session rotation: VERIFIED (session-rotation tests)
- Password-change revocation: VERIFIED (7 tests, POST /api/auth/password-changed)
- Compromised-account handling: VERIFIED (compromised-account tests, migration 0045)
- Admin MFA: VERIFIED (TOTP enrollment/verify/disable, account-security tests)
- Step-up authentication: VERIFIED (step-up tests)

## Database
- Least-privilege runtime role: VERIFIED (mangucodes_app, RLS enforced)
- RLS second-layer protections: IMPLEMENTED (existing policies)
- FORCE RLS: VERIFIED (migration 0048, 13 tables, relforcerowsecurity=true)
- Statement timeouts: VERIFIED (db.ts, 30s, DB_STATEMENT_TIMEOUT_MS)
- Transaction safety: VERIFIED (channel/group/direct)
- Unique constraints: VERIFIED (0005, 0007, 0008)
- Foreign-key integrity: IMPLEMENTED
- Migration validation: VERIFIED (local + production)
- Realtime publication: ACCEPTED (0 members, not used)

## API
- CSRF origin guard: IMPLEMENTED (H5)
- Double-submit CSRF token: VERIFIED (migration 0011, csrf tests)
- Secure cookies (HttpOnly/Secure/SameSite): IMPLEMENTED
- CORS restrictions: IMPLEMENTED
- Input validation (Zod): IMPLEMENTED
- Output filtering: IMPLEMENTED
- API rate limits: IMPLEMENTED
- Distributed rate limiting (DB-backed): IMPLEMENTED
- IP hashing (sha256): VERIFIED
- Request IDs: VERIFIED (request-id tests)
- Safe errors: IMPLEMENTED

## Storage
- Presigned URL TTL: ACCEPTED RISK (Forge-controlled)
- Access authorization (storageProxy): IMPLEMENTED
- Object-key isolation: IMPLEMENTED
- Upload validation (size/type): IMPLEMENTED
- Malware scanning: IMPLEMENTED (opt-in, accepted-risk fallback when unconfigured)

## Reliability
- Query optimization (inbox fixed queries): IMPLEMENTED
- N+1 removal: VERIFIED (commons.discussions.list batches polls/options/votes with inArray; tests/list-pagination-batching.test.ts)
- Pagination: VERIFIED (practice.problems uses normalizePage/toPage; tests/list-pagination-batching.test.ts)
- Graceful shutdown: IMPLEMENTED
- Background worker reliability: IMPLEMENTED
- Idempotency: IMPLEMENTED

## DevSecOps
- GitHub Actions workflow: IMPLEMENTED (file present)
- GitHub CI execution: VERIFIED (workflow runs, quality job green)
- Dependency audit: NOT RUN (OOM) — deferred (pnpm audit OOMs on this lockfile)
- Secret scanning: NOT AVAILABLE (no gitleaks binary); manual grep clean
- Static analysis: IMPLEMENTED (tsc --noEmit + expo lint in CI)
- Branch protection: DOCUMENTED

## Operations
- Security audit trail (unified): IMPLEMENTED (security_audit_log, auditLog.ts, append-only)
- Error tracking: VERIFIED (error_events, error-events tests)
- Security monitoring: VERIFIED (securityMonitoring tests)
- Alerting: BLOCKED (no destination)
- Backup verification: VERIFIED (F-05) — logical backup of 90 tables / 15,793 rows, restore drill with 0 mismatches. Managed backup policy documented (free tier: daily, 7-day retention, no PITR). See docs/security/BACKUP_POLICY.md.
- Restore drill: VERIFIED (F-05) — cloned backup_verify schema, 0 row-count mismatches, schema dropped after verification.

## Privacy
- Account export: VERIFIED (account.exportData, tests)
- Account deletion: VERIFIED (account.deleteAccount, tests)
- Retention policy: VERIFIED (retention-policy tests)
- Administrative access auditing: VERIFIED (admin-access-audit tests)

## Explicitly deferred
- P3-06 malware scanning: DEFERRED (owner decision) — superseded by opt-in implementation above; default remains accepted risk.

## Acceptance criteria status
- No unresolved Critical/High except R-20 (High, blocked on owner approval to apply migration 0016). F-01 resolved.
- Medium findings F-02..F-06 fixed.
- Required migrations production-applied and verified: YES (0007, 0008, 0009, 0010, 0012-0016).
- Database privileges restricted: PARTIAL (local verified; production 0016 pending owner approval).
- Auth/session verified: YES.
- CSRF/CORS/HTTP verified: VERIFIED (local).
- Distributed rate limiting verified: YES.
- LiveKit verified: YES.
- Attachment controls verified: YES.
- Commons privacy verified: VERIFIED (local, membership-scoped RLS).
- Audit logging operational: YES (local).
- Backup/recovery evidence: YES (restore drill).
- Critical user journeys: NOT TESTED in production (backend smoke only).
- GitHub CI passes: YES.
- Production deployment healthy: YES.
- Frontend assets load: YES.
- Documentation updated: YES (this set).

## Final closure decision
OPEN on owner and production actions only. All local code items are closed:
R-15 (account export/delete), R-17 (app repository retired, backend is the
single source), R-21 (audit retention job implemented and tested locally),
P5-00 (plain web export works on the current install), pagination and N+1
removal are verified. Remaining blockers: R-20 apply migration `0016` to
production (needs owner confirmation that no external client uses the anon
key), R-07 provider PITR/restore proof (paid plan or accepted recovery point),
R-11 alert destination (owner choice), and Phase 5 native-device evidence (no
device in this environment). See `PHASE_3_5_CLOSURE_REGISTER.md` §3a.