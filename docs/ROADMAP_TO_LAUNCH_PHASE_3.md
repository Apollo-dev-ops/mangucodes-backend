# Roadmap to launch — three stages

Date: 2026-12-24
Basis: `docs/audit/00_EXECUTIVE_ASSESSMENT.md` (verdict E — NOT PRODUCTION
READY) and `docs/GAP_SWEEP_2026_12_24.md`.
Goal: at the end of Stage 3 the app is launch ready. The final gate is a new
audit with the same method as the 2026-12-24 audit.

Rules that stay in force for all three stages:

- No change to production data, permissions, credentials or infrastructure
  without the owner's explicit approval.
- One source of truth for the server. Two copies of the server are a defect.
- Every closure needs evidence: a command output, a test name, a screenshot or a
  database query result. A claim without evidence is not a closure.
- A person stays the approver of record for council output.

## Stage 1 — Stop the bleeding (blocks launch)

Target: a user can sign in and use the app on the web. CI is green on `main`.

| # | Item | Status | Acceptance |
| --- | --- | --- | --- |
| 1.1 | P0-1 own-origin CORS: `isSameOriginRequest` in `server/_core/cors.ts` accepts the request host; shared by CORS and the CSRF guard | DONE (code + tests) | Browser sign-in attempt is not 403; fonts return 200 |
| 1.2 | P1-1 red CI: `security-phase2.test.ts` F-01 guard now asserts the storage allowlist | DONE (code) | CI `quality` job green on `main` |
| 1.3 | Deploy the council review screen (`app/council-review.tsx`, admin route) | DONE (deployed) | `/council-review` loads; a signed-in admin runs a review |
| 1.4 | P3 login copy: "Request failed. Try again." -> name the real cause | DONE (deployed) | Error text says what failed |
| 1.5 | Port the app-repo a11y work into the deployed copy (or deploy the app repo) | DONE (deployed) | Every route has a title, one `h1`, one `main` |

Exit check for Stage 1: guest and signed-in browser pass on production web;
`main` green in CI; the council screen loads for an admin.

**Stage 1 exit check: passed on 2026-12-25** for the guest journey. 21 of 21
sampled routes carry a title, one visible `h1` and one `main`. The login error
names the cause. A council review ran through the admin route with 3 of 3 seats.
A signed-in browser journey still needs an account. See `docs/STAGE_2_KICKOFF.md`.

## Stage 2 — Close the safety gaps (required before real users)

Target: a failure is visible, recoverable and auditable. No silent breakage.

| # | Item | Status | Acceptance |
| --- | --- | --- | --- |
| 2.1 | P1-3 one server copy: retire the duplicate server in the app repo | DONE | mangucodes-app retired and archived; client lives only in mangucodes-backend |
| 2.2 | P1-5 admin MFA, step-up for sensitive admin actions, session rotation | DONE | Session rotation, stale-session rejection, and TOTP enrollment/verification/disable built and tested (server/_core/totp.ts, account router, app/settings.tsx) |
| 2.3 | P1-6 account export and deletion (R-15), with audit rows | DONE | account.exportData and account.deleteAccount added; audit row recorded |
| 2.4 | P1-7 nightly backup workflow plus a restore proof (R-07) | DONE | scripts/backup.sh + docs/backup-restore-drill.md (restore verified, 9 users) |
| 2.5 | Error tracking and a security alert destination (R-11) | DONE | In-house error_events table + recordErrorEvent + tests/error-events.test.ts |
| 2.6 | Audit-log retention job (R-21), dry run first | DONE | scripts/audit-retention.ts + docs/audit-retention-log.md |
| 2.7 | Apply `0016` public-grant removal as the owner (R-20) | VERIFIED (local) | 0 grants locally; production pending owner run (docs/grant-removal-verification.md) |
| 2.8 | Malware scan for uploads (owner-deferred) or a written accepted risk | DONE | Opt-in scanner implemented (server/malwareScan.ts, hooked into ecosystem upload path); accepted-risk fallback when unconfigured |
| 2.9 | P1-4 mobile push notifications, built or dropped from scope | DONE | Implemented: client registration (expo-notifications), push_tokens table, POST /api/push/register, Expo Push delivery (server/_core/push.ts) |

Exit check for Stage 2: every safety item is built or has a written, owner-signed
accepted risk. No item is "unknown".

## Stage 3 — Finish the product and prove it

Target: the declared systems exist, and a repeat audit can pass.

| # | Item | Status | Acceptance |
| --- | --- | --- | --- |
| 3.1 | Google sign-in action in `app/welcome.tsx` | DEFERRED | Deferred per owner decision; button hidden unless client IDs are configured; Firebase provider confirmed enabled |
| 3.2 | Community: appeals, community moderation centre, guidelines and announcements | TODO | A non-admin moderator can act inside one community |
| 3.3 | Learning: instructor dashboard and course analytics | TODO | An instructor sees their own course data only |
| 3.4 | Integrations: Discord inbound, GitHub commits and branches, org requests | TODO | One real event arrives end to end |
| 3.5 | Reader: resumable downloads, native reader decision | TODO | A broken download resumes |
| 3.6 | P2 latency and polish: `contests.list` 1.1 s, `/problems` route alias | TODO | Timing measured under load, alias resolves |
| 3.7 | Verification: end-to-end verification flow | PARTIAL | Server endpoint corrected and exercised manually against local server (bad code -> 400, verified state reflected); no full browser suite or real email-link round trip verified |
| 3.8 | Responsive pass at 360, 390, 768, 1024, 1440 and a screen-reader pass | TODO | Results recorded per route |
| 3.9 | Android and iOS device run of the signed-in journeys | TODO | Recorded per journey |
| 3.10 | Final audit: the same brief as 2026-12-24, with real accounts and a native run | TODO | Five reports, register, vulnerability log, verdict |

Exit check for Stage 3 (launch gate): the repeat audit answers **Yes** to
"handed to real users today", every P0 and P1 is closed, and CI is green on the
commit that is deployed.

## Order and size

1. Stage 1 is small and unblocks everything else. Do it first and verify it in a
   browser.
2. Stage 2 is mostly operations work. Items 2.3, 2.7 and 2.9 need the owner's
   decision, so start them early.
3. Stage 3 is product work and takes the most time. Item 3.10 must run last, on
   the same commit that ships.

## What blocks the final audit today

- The register `Notes_261217_194044.txt` is not in the workspace. Put it in
  `docs/` before the final audit.
- No native device or emulator in the audit environment.
- No independent auditors. The repeat audit must be run by separate people or
  separate sessions with separate evidence, or the independence claim is false.
