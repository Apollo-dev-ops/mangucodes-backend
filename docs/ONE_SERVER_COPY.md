# One server copy

Date: 2026-12-25
Stage 2, item 2.1. Owner of this record: `mangucodes-backend`.

## Decision

This repository is the only repository with a server. It keeps `server/`,
`drizzle/`, `tests/`, the seed data and the Railway deploy. The app repository,
`mangucodes-app`, keeps the client only.

The roadmap first proposed the opposite (the app repository as the only server).
I did not take that route, for three reasons:

1. Railway deploys this repository. Moving the server would need a service
   change on the owner's account.
2. This copy is newer: migrations `0013`–`0017`, the RLS work, the council
   route, the Groq client, the health route and the R2 storage adapter exist only
   here.
3. This repository has the stronger CI: it creates the Supabase roles, applies
   the security migrations and runs the RLS suite.

## What changed

| Repository | Change |
| --- | --- |
| `mangucodes-backend` | `server/search/taxonomy.ts` moved to `shared/search/taxonomy.ts`, with the `SearchItem` type, so the client never imports server code. Added `scripts/export-server-types.mjs` and `scripts/tsconfig.server-types.json`. Archived the six app-only modules in `docs/archive/app-repo-server/`. |
| `mangucodes-app` | Removed `server/`, `drizzle/`, `tests/`, `vitest.config.ts`, `drizzle.config.ts`, `Dockerfile` and the server helper scripts. Added `shared/search/taxonomy.ts` and the generated `server-types/` snapshot. `lib/trpc.ts` now imports the router type from the snapshot. CI builds the client only. |

Nothing was deleted without a copy elsewhere. The app repository's git history
keeps the whole old server at `a409afe`. The six files that existed in no other
place are archived byte for byte with SHA-256 sums, and the one document that
existed only there is in `docs/archive/`.

## Client type snapshot (retired)

The separate client repository is retired and archived, so the type snapshot is
no longer needed. The client now lives in this repository and imports
`AppRouter` directly from `@/server/routers`. The generator
`scripts/export-server-types.mjs` is kept for reference but is not part of any
workflow.

## Acceptance

| Check | Result |
| --- | --- |
| Only one repository holds `server/` | `mangucodes-app` has no `server/`, `drizzle/` or `tests/` |
| One repository builds client and server | This one: `tsc --noEmit`, full test suite, `build:web` |
| Client type safety kept | `mangucodes-app` typechecks against the generated `AppRouter` |
| No unique file lost | Six modules archived with checksums; one document copied |

## Follow-up: resolved

`mangucodes-app` is retired and archived (commit `cfee958`). Native builds run
from this repository, which holds `eas.json`. There is one copy of the client.
