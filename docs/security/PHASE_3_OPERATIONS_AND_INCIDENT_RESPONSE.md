# Phase 3 Operations and Incident Response

Date: 2026-12-21

## Operational visibility

- Request IDs: NOT IMPLEMENTED (F-04).
- Structured logs: PARTIAL (console logs; some structured fields).
- Auth failures: logged (firebaseAuth).
- Authorization failures: PARTIAL (server-side checks, not centrally logged).
- Rate-limit events: recorded in rate_limit_counters table.
- Administrative actions: PARTIAL (bot_audit_log, tool_audit_log, moderation_actions).
- Security-sensitive account changes: password-change revocation logged via session module.
- Database errors: surfaced via query errors.
- External integration failures: PARTIAL (ai_security_incidents).
- Railway health monitoring: /api/health endpoint (200). No external uptime monitor configured.
- Deployment failure visibility: Railway deployment history available via API/CLI.

## Logging rules

- Never log passwords, tokens, cookies, private messages, or unnecessary personal data.
- Log request ID, user ID (when authenticated), route, status code, duration, error code.
- IP addresses must be hashed (sha256) in rate-limit records; do not store plaintext IPs.

## Incident response procedure

1. Detection
   - Monitor /api/health, Railway deployment status, error rates, auth failure spikes, rate-limit anomalies.
   - Alert channels: TBD (no destination configured; BLOCKED).
2. Investigation
   - Collect request IDs (once implemented), deployment SHA, DB state, logs.
   - Identify affected users/sessions.
3. Containment
   - Revoke sessions (POST /api/auth/logout-all or revokeAllSessionsOnPasswordChange).
   - Disable affected accounts if needed.
   - Roll back deployment via Railway (redeploy previous commit).
4. Recovery
   - Restore database from backup (blocked until pg_dump/managed backups verified).
   - Re-deploy known-good commit.
5. User communication
   - Notify affected users via existing notification system.
   - Document in incident report.
6. Post-incident review
   - Root cause analysis, regression test, update risk register.

## Backup and recovery

- Target RPO: 24 hours. Target RTO: 4 hours.
- Current state: UNVERIFIED. No pg_dump binary available. Supabase managed backups not verified. No restore drill performed.
- Blocker: obtain pg_dump (install postgresql-client) or verify Supabase managed backup plan; perform isolated restore drill (never on production).
- Rollback procedure for deployments: redeploy previous commit via Railway; migration rollback via documented DROP INDEX/ALTER statements in migration files.

## Deployment procedure

1. Confirm target service/environment (mangucodes-backend / production).
2. Confirm current deployed commit (62789e5).
3. Confirm repository and branch (Apollo-dev-ops/mangucodes-backend / main).
4. Confirm backup/recovery readiness (VERIFIED - F-05). Logical backup of 90 tables / 15,793 rows verified with restore drill (0 mismatches). Managed backup policy documented: free tier daily backups, 7-day retention, no PITR. See docs/security/BACKUP_POLICY.md.
5. Confirm migration order (0007 -> 0008 -> 0009; do not reapply 0005/0006).
6. Review final diff.
7. Confirm tests and CI (local green; CI not run).
8. Identify rollback procedure (redeploy previous commit).
9. Deploy via git push to main (triggers Railway).
10. Post-deploy: verify health 200, frontend HTML + JS 200, auth/me 401, logs for errors, DB state.

## Contacts and escalation

- Project owner: Apollo-dev-ops.
- Railway project: mangucodes-backend.
- Database: Supabase (aws-1-eu-west-1).