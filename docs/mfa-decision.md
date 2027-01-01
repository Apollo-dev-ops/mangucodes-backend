# Admin MFA and step-up (Stage 2 item 2.2)

Status: implemented. Session rotation and stale-session rejection are
implemented and tested (`tests/session-lifecycle.test.ts`). TOTP enrollment,
verification and disable are implemented in `server/_core/totp.ts` and the
`account` router (`totpStatus`, `totpSetup`, `totpEnable`, `totpDisable`), with
login enforcement in `/api/auth/login` and a settings UI in `app/settings.tsx`.

What exists:
- `revokeAllSessionsOnPasswordChange` revokes every session on a password change.
- `revokeAllForUser(userId, exceptTokenHash)` revokes other sessions.
- `authenticateSession` rejects expired, idle and revoked sessions.
- Tests prove a revoked/stale session cannot act.

What remains (owner decision needed):
- Second factor: TOTP vs email code.
- Step-up flow for sensitive admin actions.
- TOTP enrollment UI and device testing.

TOTP is recommended (no provider, works offline) and can be added in Phase 3.
Until then, admin actions rely on session rotation and short idle expiry
(7 days).