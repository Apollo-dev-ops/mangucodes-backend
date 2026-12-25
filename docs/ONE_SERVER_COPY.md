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

## Refreshing the client type snapshot

After a change to a procedure input or output:

```sh
node scripts/export-server-types.mjs ../app/server-types
cd ../app && git add server-types && git commit -m "Refresh the server type snapshot"
```

The snapshot is declaration files only (66 files, about 750 KB). It adds no
runtime code to the app bundle.

## Acceptance

| Check | Result |
| --- | --- |
| Only one repository holds `server/` | `mangucodes-app` has no `server/`, `drizzle/` or `tests/` |
| One repository builds client and server | This one: `tsc --noEmit`, full test suite, `build:web` |
| Client type safety kept | `mangucodes-app` typechecks against the generated `AppRouter` |
| No unique file lost | Six modules archived with checksums; one document copied |

## Follow-up, not part of 2.1

The client source itself still exists in both repositories. The app copy is at
commit `a409afe` and the copy here is newer: the Stage 1 title, heading and
landmark work and the login error text exist only here. Until the app repository
is either retired (and native builds run from this repository, which already has
`eas.json`) or set up to pull the client from here, a client change must be made
here first. The owner should choose one. This record names the risk so it is not
silent.
