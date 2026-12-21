# ManguCodes Security Incident Response

## Detection

- Rate-limit fallback logs: `[rateLimit] shared counter unavailable`.
- Auth failures logged in firebaseAuth (provider codes).
- Storage proxy errors: `[StorageProxy]`.
- CSRF rejections return 403 csrf_rejected.

## Immediate actions

1. Identify affected users and sessions.
2. Revoke sessions: update auth_sessions set revokedAt = now() where userId = ... (via migration user).
3. Block offending IP/account at edge if needed.
4. Preserve logs and audit tables (bot_audit_log, tool_audit_log, ai_security_incidents, moderation_actions).

## Evidence collection

- Request IDs not yet implemented; correlate by timestamp and user.
- Database: auth_sessions, rate_limit_counters, moderation_actions.
- Application logs from Railway.

## Recovery

- Restore from Supabase managed backup if data corruption.
- Re-apply migrations 0007/0008 if needed (idempotent: IF NOT EXISTS).
- Rollback migrations using documented statements if a migration itself is faulty.

## Contacts

- Production DB: Supabase dashboard (backup/restore).
- Hosting: Railway (mangucodes-backend).
- Auth: Firebase console.
