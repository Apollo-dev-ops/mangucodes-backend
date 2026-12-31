# ManguCodes Security Closure Checklist

> Superseded for current status by `PHASE_3_CLOSURE_CHECKLIST.md` (reconciled
> 2026-12-30) and `PHASE_3_5_CLOSURE_REGISTER.md` §3a. This file is kept for
> history; several rows below predate the fixes.

Status values: NOT STARTED, INVESTIGATING, IMPLEMENTED, TESTING, VERIFIED, BLOCKED, DEFERRED, ACCEPTED RISK.

## Foundation
- Full repository reassessment: VERIFIED (local)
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
- Idle expiration: NOT STARTED
- Absolute expiration: IMPLEMENTED (30-day TTL)
- Session listing: NOT STARTED
- Session revocation: IMPLEMENTED (logout)
- Sign out everywhere: NOT STARTED
- Password-change revocation: DONE (POST /api/auth/password-changed, 7 session tests pass)
- Compromised-account handling: NOT STARTED
- Admin MFA: NOT STARTED
- Step-up authentication: NOT STARTED

## Database
- Least-privilege runtime role: BLOCKED (no role created; privileged role in use)
- RLS second-layer protections: IMPLEMENTED (existing)
- Statement timeouts: NOT STARTED
- Transaction safety: VERIFIED (channel/group/direct)
- Unique constraints: VERIFIED (0005, 0007, 0008)
- Foreign-key integrity: IMPLEMENTED
- Channel backfill preparation: IMPLEMENTED (0007)
- Migration validation: VERIFIED (local + production)

## API
- CSRF token protection: PARTIAL (origin guard; no double-submit token) -> IMPLEMENTED (origin-based)
- Secure cookies: IMPLEMENTED (HttpOnly, Secure, SameSite)
- CORS restrictions: IMPLEMENTED
- Input validation: IMPLEMENTED (Zod)
- Output filtering: IMPLEMENTED (conversations.list explicit fields)
- API rate limits: IMPLEMENTED
- IP hashing: VERIFIED (sha256)
- Rate-limit cleanup: IMPLEMENTED
- Safe errors: IMPLEMENTED
- Request IDs: NOT STARTED

## Storage
- Presigned URL TTL: ACCEPTED RISK (Forge-controlled)
- Access authorization: IMPLEMENTED (storageProxy blocks private/attachments)
- Object-key isolation: IMPLEMENTED
- Upload validation: IMPLEMENTED (size/type)
- File-size restrictions: IMPLEMENTED
- External provider verification: DOCUMENTED

## Reliability
- Query optimization: PARTIAL
- N+1 removal: VERIFIED (batched polls in commons.discussions.list)
- Pagination: VERIFIED (practice.problems uses normalizePage/toPage)
- Graceful shutdown: IMPLEMENTED
- Background worker reliability: IMPLEMENTED
- Idempotency: IMPLEMENTED

## DevSecOps
- GitHub Actions: IMPLEMENTED (local file)
- Dependency audit: LOCAL (not run in CI)
- Secret scanning: IMPLEMENTED (gitleaks)
- Static analysis: NOT STARTED
- Branch protection recommendations: DOCUMENTED
- Secure CI credentials: IMPLEMENTED (least-privilege permissions)

## Operations
- Security audit trail: PARTIAL (existing tables)
- Error tracking: NOT STARTED
- Security monitoring: IMPLEMENTED
- Alerting: BLOCKED (no destination)
- Backup verification: VERIFIED (F-05) — logical backup of 90 tables / 15,793 rows, restore drill with 0 mismatches. Managed backup policy documented (free tier: daily, 7-day retention, no PITR). See docs/security/BACKUP_POLICY.md.
- Restore drill: VERIFIED (F-05) — cloned backup_verify schema, 0 row-count mismatches, schema dropped after verification.

## Privacy
- Account export: NOT STARTED
- Account deletion: NOT STARTED
- Retention policy: IMPLEMENTED
- Administrative access auditing: IMPLEMENTED

## Explicitly deferred
- P3-06 malware scanning: DEFERRED
