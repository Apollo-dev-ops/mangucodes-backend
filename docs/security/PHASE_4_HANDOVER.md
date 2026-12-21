# Phase 4 Handover

Date: 2026-12-21

## Confirmed production architecture

- Expo SDK 58 / React Native 0.88 / React 19 / TypeScript 6 frontend.
- Express 4 + tRPC 11 backend, Drizzle ORM, PostgreSQL (Supabase host).
- Firebase auth (email/password + Google), custom opaque server sessions.
- Railway production deployment (service 0f4bf3b8, env 7c4f2851).
- Manus Forge presigned S3 uploads.
- Supabase is DB host + Realtime transport only, not auth provider.

## Final Phase 3 security posture

- F-03 durable audit log: FIXED AND VERIFIED (production).
- F-04 request tracing: FIXED AND VERIFIED (production).
- F-01 DB least-privilege: ACCEPTED RESIDUAL RISK (postgres role BYPASSRLS; 90 tables, 9 policies).
- F-02 CSRF: ACCEPTED RESIDUAL RISK (Origin + Fetch Metadata guard; no double-submit token).
- F-05 backup/restore: ACCEPTED (provider-dependent, unverified).
- F-06 GitHub CI: BLOCKED (token lacks workflow scope; workflow local only).
- P3-06 malware scanning: DEFERRED (owner decision).

## Accepted residual risks

See PHASE_3_RISK_REGISTER.md. All have compensating controls and owner acceptance.

## Deferred infrastructure improvements

- RLS policy programme for 81 policy-less tables.
- Least-privilege DB role creation and switch.
- Double-submit CSRF token after client migration.
- Supabase backup verification and restore drill.
- GitHub CI publication and execution.
- Malware scanning (owner-deferred).

## Outstanding provider and GitHub permissions

- Supabase management/service-role access for backup verification.
- GitHub token with `workflow` scope for CI publication.
- Railway free-plan service limit (5/5) blocks new service provisioning.

## Technical debt

- 420 tests pass locally; no CI execution.
- FORCE RLS not enabled; relies on server-side auth.
- No session rotation or compromised-account handling (NOT STARTED).
- No admin MFA (NOT STARTED).

## Operational monitoring requirements

- Monitor X-Request-Id correlation in logs.
- Monitor security_audit_log for csrf.rejected and auth events.
- Monitor rate-limit and auth failures.
- Verify backup status via provider dashboard.

## Recommended Phase 4 priorities

1. RLS policy programme (F-01 follow-up).
2. CSRF token migration (F-02 follow-up).
3. Backup verification and restore drill (F-05 follow-up).
4. GitHub CI publication and execution (F-06 follow-up).
5. Session rotation and compromised-account handling.
6. Admin MFA.