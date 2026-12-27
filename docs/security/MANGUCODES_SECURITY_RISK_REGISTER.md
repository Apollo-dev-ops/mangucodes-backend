# ManguCodes Security Risk Register

| ID | Risk | Severity | Status |
|---|---|---|---|
| R-01 | Least-privilege DB role not implemented; runtime uses BYPASSRLS | High | RESOLVED |
| R-02 | Session lifecycle implemented (idle expiry, revoke, password-change revocation) | High | RESOLVED |
| R-03 | No double-submit CSRF token (origin guard only) | Medium | OPEN |
| R-04 | Open LiveKit ad-hoc rooms reachable by any authenticated user | Medium | ACCEPTED RISK |
| R-05 | Forge presigned URL expiry controlled by provider | Low | ACCEPTED RISK |
| R-06 | No unified durable audit log table | Medium | OPEN |
| R-07 | Backup/restore not verified | High | BLOCKED |
| R-08 | CI not executed in GitHub | Medium | OPEN |
| R-09 | Application not redeployed with security branch | High | OPEN |
| R-10 | Malware scanning deferred (P3-06) | Medium | DEFERRED |
| R-11 | Security alerting no destination | Low | BLOCKED |
| R-12 | channels.slug uniqueness global not per community | Low | ACCEPTED RISK |
| R-13 | storageProxy relies on Forge validation for path traversal | Low | ACCEPTED RISK |
| R-14 | Request IDs not implemented | Low | OPEN |
| R-16 | Post-quantum cryptography for application login and sessions | Low | OUT OF SCOPE (DECIDED) |

## R-01 resolution note

Resolved in code on 2026-12-27. Migration `0029_app_role_login.sql` enables LOGIN on `mangucodes_app` (NOSUPERUSER, NOBYPASSRLS, NOCREATEDB, NOCREATEROLE, NOINHERIT) without setting a password; the password is applied out of band from a secret. In the code and test environment the runtime connection uses `mangucodes_app` instead of a BYPASSRLS role, so every RLS policy in migrations 0012-0014 and 0015 applies to application queries. Verified by `tests/rls-non-owner-read.test.ts`, which now drops to `mangucodes_app` with `SET LOCAL ROLE` on the admin connection (no runtime-role password), and by `scripts/rls-coverage.mjs` (role bypassrls=false).

Outstanding deployment step: the production `DATABASE_URL` still has to be switched to `mangucodes_app` with the secret password, and the application redeployed. That cutover is tracked by R-09. Until it runs, production queries still connect as a BYPASSRLS role and the RLS policies do not apply there.

## R-16 decision note

Decided out of scope on 2026-12-27. The application does not implement post-quantum cryptography in its login or session path, and none is needed:

- TLS terminates at the hosting edge (Railway). Post-quantum TLS is an edge/infrastructure concern, not application code. The application cannot upgrade it.
- User sessions are opaque random 32-byte identifiers stored only as a SHA-256 hash in `auth_sessions`. There is no signature to forge, so a quantum break of a signature scheme does not forge a session.
- The only signed tokens are the cron callback JWT (HS256, symmetric, 256-bit secret) and LiveKit access tokens (HS256, symmetric). Symmetric HMAC is not broken by Shor's algorithm; Grover's algorithm only halves the effective key strength, which stays above 128 bits for a 256-bit secret.
- Passwords are handled by Firebase Authentication, not by this application.
- Token-at-rest encryption for connected providers (GitHub, Discord, Slack) uses AES-256-GCM with a 256-bit key; same reasoning as above.
- The one post-quantum control that does exist is the backup encryption key (`age1pq1...`), verified by `scripts/verify-recovery-connections.py`.

The risks that matter for login are session theft, credential reuse, and account takeover. Those are covered by CSRF (double-submit, origin + fetch-metadata), rate limiting, idle and absolute session expiry, revocation on password change, TOTP MFA, and password policy. Revisit only if a real threat and asset are named.
