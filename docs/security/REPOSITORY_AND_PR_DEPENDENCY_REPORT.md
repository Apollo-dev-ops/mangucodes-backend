# Repository and Pull-Request Dependency Report

Date: 2026-12-23
Method: `git` state in this workspace plus the GitHub REST API (read-only).

## 1. Recorded state

| Item | Backend | App |
|---|---|---|
| Remote | `Apollo-dev-ops/mangucodes-backend` | `Apollo-dev-ops/mangucodes-app` |
| `main` | `ffa556c` | `8a6f52f` |
| Working branch | `phase-3/reliability-and-operations` | `phase-3/reliability-and-operations` |
| Branch head (pushed) | `589c578` | `1746961` |
| Branch head (local, with this round) | see §4 | see §4 |
| Migrations | `0001`–`0016` | `0001`–`0012` |
| Open pull requests | #6 (draft) | #7 (draft), #6, #5 |

Correction to the baseline in the mandate: app `main` is `8a6f52f`, not
`0d21969`. `0d21969` is the tip of the app's `phase-0.1/audit-log-immutability`
branch, which PR #6 targets.

## 2. Pull-request dependency chain (app repository)

```
main (8a6f52f)
  └─ PR #5  phase-0/production-readiness            -> main
       └─ PR #6  phase-0.1/audit-log-immutability   -> phase-0/production-readiness
            └─ PR #7  phase-3/reliability-and-operations -> phase-0.1/audit-log-immutability
```

Consequences:

1. PR #7 cannot merge before #5 and #6. Its diff against `main` today would
   include both earlier phases.
2. Merging #7 into `main` directly would leave `main` without the Phase 0 and
   0.1 changes the branch builds on.
3. Do not change the base of #7 in this operation. The correct order is:
   review and merge #5, then #6, then #7, each after its own CI run.
4. Backend PR #6 targets `main` directly and has no dependency.

## 3. Ancestry facts

- Backend `phase-3/reliability-and-operations` is 4 commits ahead of `main`
  (`a827a91`, `589c578` plus the two earlier phase commits it inherits).
- App branch is 1 commit ahead of `phase-0.1/audit-log-immutability`
  (`1746961`, the accessibility commit) plus this round's uncommitted work.
- Neither branch has been force-pushed or rewritten in this operation.

## 4. This round's changes

Backend (uncommitted at the time of writing):
`drizzle.config.ts` (remote-host guard), `scripts/restore-drill.mjs` (new),
`tests/phase4-journeys.test.ts` (new), the docs listed in
`FINAL_VERIFICATION_REPORT.md`.

App (uncommitted at the time of writing): `components/kit.tsx` (heading level,
screen title, `main`/`nav` landmarks, focus ring) and 13 route files with
`level={1}`. The web export itself is not committed.

## 5. Ownership boundaries kept

| Concern | Owner | Status of this round |
|---|---|---|
| Authn, session, server authorization, RLS, migrations, API contracts, Railway | backend | changed only in the backend |
| Expo/React Native UI, navigation, Firebase client, client release | app | changed only in the app |
| Duplicate backend implementations | none added | verified: no new server file in the app |

`R-17` remains open: the app still holds an older copy of the server
(`0012` is its last migration; `server/_core/userScope.ts`, `health.ts` and
`backgroundWorkers.ts` are absent). A deliberate port is required, with the
backend as the source of truth. No file was overwritten.

## 6. Merge and release order recommended

1. App PR #5 → `main`.
2. App PR #6 → `main`.
3. Backend PR #6 → `main` (after CI).
4. App PR #7 → `main` (after CI, now a clean two-commit diff).
5. Apply migration `0016` and deploy the backend (separate approval).
6. Release the app build.

None of these was performed here.
