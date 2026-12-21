# ManguCodes Security Phase 3: Remediation Report

## 1. Scope

Fixes applied to the working tree on branch `security/phase-2-remediation`, commit `0bcb63b30c74e732396d811278f7347f37565465` plus uncommitted changes. No commits, pushes, deploys or production changes were made.

## 2. Fixes implemented

| ID | File | Change |
|---|---|---|
| H1 | `drizzle/migrations/0008_channel_slug_unique.sql` | Removed the skip-on-duplicates logic. The migration now fails clearly if duplicates exist, so a false-success state is impossible. |
| H2 | `server/routers.ts` (`voice.token`) | Channel room: the channel is loaded first; a missing channel returns `FORBIDDEN` before any membership check. |
| H3 | `server/routers.ts` (`voice.token`) | Conversation room: the conversation must exist and must not be a channel conversation. |
| M1 | `server/_core/firebaseAuth.ts` | The client IP is hashed (SHA-256, 16 hex chars) before it is written to the rate-limit key. |
| M4 | `.github/workflows/ci.yml` | Added `permissions: contents: read` at the workflow level. |
| Doc | `docs/security/PHASE_2_SECURITY_REMEDIATION.md` | Updated test counts, added the R-14 row, recorded the 0008 migration and the new voice-token test file. |

## 3. Files changed in this audit

- `drizzle/migrations/0008_channel_slug_unique.sql`
- `server/routers.ts`
- `server/_core/firebaseAuth.ts`
- `.github/workflows/ci.yml`
- `docs/security/PHASE_2_SECURITY_REMEDIATION.md`
- Five new audit documents under `docs/security/`.

## 4. Behaviour preserved

No legitimate product functionality was removed. Ad-hoc LiveKit rooms remain available to authenticated users by name. Channel, direct and group creation behaviour is unchanged apart from the hardening above.

## 5. Checks run

See `MANGUCODES_SECURITY_PHASE_3_TEST_EVIDENCE.md`.

## 6. Remaining work

See `MANGUCODES_SECURITY_PHASE_3_REMAINING_RISKS.md`.
