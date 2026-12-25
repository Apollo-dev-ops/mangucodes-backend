# Stage 2 kickoff

Date: 2026-12-25
Stage 1 exit check: passed. See the note at the end.
Basis: `docs/ROADMAP_TO_LAUNCH_PHASE_3.md` and `docs/audit/00_EXECUTIVE_ASSESSMENT.md`.

## 1. What Stage 2 must achieve

A failure is visible, recoverable and auditable. No silent breakage. No item may
stay as "unknown": each is either built, or has a written risk the owner signed.

## 2. The two server copies (2.1)

The difference is two-way, so this is a merge, not a deletion.

| Where | Only in the backend repo | Only in the app repo |
| --- | --- | --- |
| Migrations | `0013`–`0017` | — |
| `server/_core` | `backgroundWorkers.ts`, `chatTypes.ts`, `council.ts`, `groq.ts`, `health.ts`, `messageTypes.ts`, `userScope.ts` | `dataApi.ts`, `heartbeat.ts`, `imageGeneration.ts`, `llm.ts`, `notification.ts`, `voiceTranscription.ts` |
| File count | 81 files under `server/` and `drizzle/` | 68 files |

Plan:

1. Take the app repository as the only server, and move the backend-only files
   into it, migration by migration.
2. Move the six app-only files into the backend repository first, so nothing is
   lost when one copy is retired.
3. Delete `server/`, `drizzle/` and `tests/` from the app repository, and keep
   only the client there.
4. Point the Railway service at the surviving repository and record the deploy
   URL in one place.

Acceptance: one repository holds `server/`; the same commit builds the client and
the server; `git grep` finds no second copy of `routers.ts`.

## 3. Owner decisions needed before some items can start

| Item | Decision | Why it is not mine to make |
| --- | --- | --- |
| 2.2 MFA | Which second factor: authenticator app (TOTP) or email code | TOTP needs no provider and works offline; email code needs a mail sender |
| 2.3 Export and delete | Keep or delete a closed account's posts and messages | Legal and product policy |
| 2.4 Backup | Which provider schedule and which plan (PITR is not on the current plan) | Cost and account ownership |
| 2.5 Error tracking | Sentry, or a small in-house error table plus a ping | No error-tracking service is available here; the choice is the owner's |
| 2.8 Malware scan | Scan uploads, or accept the owner-deferred risk in writing | Cost and scope |
| 2.9 Push | Build push notifications, or drop them from scope | Native store work and device testing |

Items 2.1, 2.6 and 2.7 need no provider choice. 2.7 still needs the owner to run
the grant removal as the database owner.

## 4. Order I recommend

1. **2.1 one server copy.** Every later change is currently paid twice.
2. **2.5 error tracking.** Without it, Stage 3 debugging is guesswork. A small
   in-house table is enough to start and needs no vendor.
3. **2.2 MFA with TOTP.** No provider, no cost, testable offline.
4. **2.4 backups** after the provider decision, then 2.6 retention, then 2.7.
5. **2.3 export and delete** last, because it needs the policy first.

## 5. Stage 1 exit check (evidence, 2026-12-25)

| Check | Result |
| --- | --- |
| Login error names the cause | Wrong password: "Username/email or password is incorrect." Offline: "We could not reach the ManguCodes server. Check your connection and try again." |
| Every route has a title | 21 of 21 sampled routes: `<route> · ManguCodes` |
| Every route has one main landmark | 21 of 21 routes, one visible `main` |
| Every route has one level-1 heading | 21 of 21 routes, one visible `h1` |
| Deployed commits | `dc7c352` then `25de6f9`, both deployed SUCCESS |
| Tests | 492 passed, 8 skipped, 0 failed |
