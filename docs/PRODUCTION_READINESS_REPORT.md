# Production Readiness Report - ManguCodes

Date: 2026-12-18
Branch: `qa/production-readiness` (separate worktree, so `project/` stays untouched), 217 commits ahead of `main` (`af8b98c`). Not merged or deployed.

## What was checked

| Check | Command | Result |
| --- | --- | --- |
| Install | `pnpm install --frozen-lockfile` | PASS |
| Types | `pnpm check` | PASS (exit 0) |
| Lint | `pnpm lint` | PASS (0 errors, 8 pre-existing warnings) |
| Server build | `pnpm build` | PASS (`dist/index.js`, 525.7 KB) |
| Web export | `pnpm build:web` (`expo export --platform web`) | PASS (59 HTML pages, 14 MB, 58 JS chunks) |
| Tests | `pnpm test` | PASS (20 files, 150 tests) |
| Production start | `NODE_ENV=production node dist/index.js` | PASS (health 200, pages 200) |
| Docker build | `docker build -t mangucodes-qa .` | NOT RUN - Docker is not installed in this environment |

## What changed

1. **Docker image now builds the web export.** The build stage runs `pnpm build && pnpm build:web`, so `web-build/` exists before the runtime image copies it. The image also bakes public web config (`EXPO_PUBLIC_API_BASE_URL`, `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`) at build time.
2. **Build fails when the export is incomplete.** The Dockerfile now checks for `web-build/index.html`, `dist/index.js` and at least one web chunk. `.dockerignore` keeps build outputs out of the build context but the build stage creates them.
3. **Server file serving hardened.** `resolveWebFile` (in `server/_core/index.ts`) stays inside the web root, handles a missing directory, and logs where it served the export.
4. **Authorization tightened.** Moderation list/resolve require an admin; bot audit access is restricted; `revokeScope` returns `{ok, reason}` and checks community owner/admin rights.
5. **Touch targets and accessibility.** Small buttons, chips, segments, tabs and section actions are at least 44 px tall. The password reveal control is larger and wider. Non-admins get a clear message on the moderation page.
6. **Tests and tooling.** Added `tests/web-static.test.ts` and `tests/authorization.test.ts`; raised the integration test timeout to 30 s for the remote database pooler.
7. **Docs.** Added `docs/PRODUCTION_READINESS_REPORT.md` with the exact commands, results and the items that were not verified.

## Verified at runtime

Started the production build (`node dist/index.js`) and checked it with `curl`:

- `/api/health`, `/`, `/about`, `/legal`, `/saved`, `/study` and `/courses` return 200 with the pre-rendered HTML.
- `/nope` and `/sign-in` return 200 with the app shell (SPA fallback) so the client router can handle them.
- Every script and stylesheet reference in the returned HTML resolves to a file in the export: 0 broken references across 7 routes.
- 59 HTML pages in the export; 58 JS chunks; `index.html` has the root div and entry script.
- `/manus-storage/private/x` returns 404.
- A request with a foreign `Origin` and a foreign `Host` returns 403; with our preview origin and `Sec-Fetch-Site: same-origin` it returns 200.
- tRPC batch `/api/trpc/learn.paths,commons.moderation.list?batch=1` returns 207: the public procedure succeeds, the protected one returns `-32001` without a session.

## Not verified

- **Docker build and in-image runtime**: `docker` is not installed in this environment, so I could not build the image or run it. The build stage was checked outside Docker: a clean copy of the repo installs with the lockfile, `pnpm build` and `pnpm build:web` both exit 0, the export contains `index.html` plus 58 JS chunks, and a copy of `dist` and `web-build` starts and serves pages with no broken asset references.
- **Android/iOS builds and real devices** were not run.
- **OAuth and Firebase logins** were not exercised with live accounts; the authorization logic is covered by unit and integration tests only.
- **Browser checks** were done with `curl`; no browser automation was available in this environment. Earlier manual checks covered layout at 320-1440 px, focus outlines and dark mode.
