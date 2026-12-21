# ManguCodes Security Phase 3: Remaining Risks

## 1. External dependencies

- Production migrations `0007` and `0008` are applied and verified (2026-12-21). See deployment runbook.
- Malware scanning (P3-06) is explicitly deferred. No scanner is configured.
- Security alerting needs a destination and a threshold before it can be wired up.

## 2. Open risks

- Open LiveKit rooms are reachable by any authenticated user who knows the room name. The live screen depends on this. Consider server-generated unguessable names.
- Forge presigned URL expiry is controlled by Forge, not by this application.
- The `storageProxy` does not reject `..` segments itself; it relies on Forge validation.
- Database privilege boundary: the backend uses a privileged role with BYPASSRLS. Server-side authorization is the primary boundary. A separate least-privilege role is still pending.
- Session lifecycle items (rotation, revocation on password change) are not fully implemented.
- CSRF token rotation and IP hashing for rate-limit keys are partially addressed.
- `channels.slug` uniqueness is global, not per community.

## 3. Deferred items

- Malware scanning (P3-06).
- Least-privilege database role.
- CSRF token issuance.
- IP hashing (partially done).
- Storage TTL.
- Audit trail.
- Backups.

## 4. What is not claimed

This audit does not declare Phase 3 complete. Tests pass, but production migration readiness, external service configuration and the deferred items above remain open.
