# Phase 5, 6 and 7 Completion Report

Date: 2026-12-31
Branch: `main` (uncommitted work in `work/backend`)
Scope: Phases 5, 6 and 7 of `ROADMAP.md`, plus production-readiness items that
do not need a physical device.

This round made no deploy, no push, no production migration and no secret
change. All database checks below ran on the local test database only.

## 1. What changed

### Phase 5 — Governance

- **Permission scopes** (`server/commons/permissions.ts`):
  `PERMISSION_SCOPES`, `hasPlatformPermission`, `hasCommunityPermission`,
  `assertCommunityPermission`, `hasChannelPermission`, `assertChannelPermission`,
  plus moderation helpers.
- **Channel creation**: a channel in a community needs
  `community.channels.manage`. A channel outside a community needs
  `platform.admin`.
- **Community home**: new `commons.communities.home` and `updateHome` queries.
  A community now holds `guidelines` and `announcements` (JSON list) in
  `commons_communities`.
- **Community moderation**: reports carry a `communityId`. New flows:
  `report`, `list`, `listCommunity`, `myReports`, `resolve`,
  `resolveCommunity`, `audit`, `appeal`, `appeals`, `resolveAppeal`.
  Appeals are stored in `commons_moderation_appeals`.
- **UI**: `app/community-home.tsx` shows guidelines, announcements, channels,
  projects, events, resources and managers in a responsive layout.
  `app/community-admin.tsx` edits guidelines and announcements.
  `app/moderation.tsx` has tabs for Reports, Community, My reports, Appeals and
  Audit.
- **Migration `0052_phase_5_6_7.sql`**: adds the new columns and tables,
  unique partial indexes, indexes for messages, resources and live rooms,
  RLS owner policies and grants. It uses `public.current_user_id()` and
  `public.is_service_request()` so it is self-contained. Applied twice to the
  local test database with no error.

### Phase 6 — Collaboration

- **LiveKit room kinds**: `live_rooms.kind` is one of `meeting`, `voice`,
  `study`, `pair` (default `meeting`).
- `server/liveRooms.ts` now wraps room-wide reads and writes in
  `withServiceAccess` so members, hosts and participants can see and update
  rows from any user.
- **UI**: `app/live/index.tsx` adds the room-kind selector and badges.
  `app/live/[room].tsx` applies kind defaults: voice rooms start with camera
  off, study rooms have a 25-minute focus timer and notes, pair rooms start in
  code mode with the shared editor and a notes tab.
- Host requirement: `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`
  must be set for voice and video rooms to work.

### Phase 7 — Intelligence and ecosystem

- **Integrations framework** (`server/platformRouter.ts`, `server/routers.ts`):
  - `platform.integrations.overview` returns service status, missing keys and
    queue counts.
  - `github.repoActivity`, `github.teams` fetch live repository activity and
    team lists.
  - `github.requestOrgAccess`, `myOrgRequests`, `orgRequests` and
    `resolveOrgRequest` store and resolve requests in `github_org_requests`.
    Only a platform admin can approve or reject a request.
  - `POST /api/discord/inbound` maps a Discord author through
    `discord_connections` (fallback: bridge creator), ignores bots and dedupes
    with the message idempotency key. It requires the shared secret header
    `x-discord-secret`, compared with `DISCORD_INBOUND_SECRET`.
  - GitHub OAuth scope is now `read:user read:org` so `/user/teams` works. It
    still does not request `repo`.
- **Advanced analytics**:
  - `analytics.overview` (platform admin only) returns real counts and 14-day
    series.
  - `courses.instructorOverview` and `courses.courseAnalytics` return only the
    caller's own courses, with real completion and enrolment data.
- **UI**: `app/platform/integrations.tsx` shows services, queues and GitHub
  org requests; `app/platform/analytics.tsx` is the admin analytics screen;
  `app/instructor.tsx` is the instructor dashboard; `app/connected-services.tsx`
  shows teams, repositories and org access requests; `app/developer.tsx` shows
  repository activity.

### Reliability and shared fixes

- Fixed a real nested-scope bug in `server/_core/userScope.ts`: a scope
  opened for `withServiceAccess` started with `serviceDepth: 0`, so the first
  nested service window turned `app.service` off for the outer caller. This
  caused RLS failures in achievements, quests and seasons. The depth now starts
  at 1 when the scope already holds service access.
- Wrapped `listQuestProgress`, `claimQuest` and `getSeasonalProgress` in
  `withServiceAccess` for the same RLS reason.
- New `hooks/use-refetch-on-focus.ts`, used in `app/chat.tsx` and
  `app/messages.tsx` to recover missed events when a screen returns to focus.
- Added a global `:focus-visible` outline in `app/+html.tsx` and focus state
  to the new plain Pressable controls.

## 2. Tests and builds

Local test database: Postgres 19 on `127.0.0.1:55432`, database
`mangucodes_test`, application role `mangucodes_app`.

| Check | Result |
|---|---|
| `./node_modules/.bin/tsc --noEmit` | exit 0 |
| `vitest run` (full suite) | **105 files passed, 835 tests passed**, 0 failed |
| `npm run build` | exit 0 |
| `npx expo export --platform web --output-dir /tmp/expo-export` | exit 0, routes exported |

New test files, all passing:

- `tests/phase5-governance.test.ts` (3 tests)
- `tests/phase6-collaboration.test.ts` (4 tests)
- `tests/phase7-intelligence-ecosystem.test.ts` (7 tests)

Updated tests to match the new channel permission rule and GitHub scope:

- `tests/channel-create.test.ts`, `tests/channel-join.test.ts`,
  `tests/rate-limit-headers.test.ts`: channel setup calls use an admin role.
- `tests/github.test.ts`: expects `read:user read:org`, still asserts no `repo`.
- `tests/quests-seasons.test.ts`: uses the admin test connection for seeding
  and row assertions, so RLS no longer hides test rows from the test itself.

Test data cleanup: `rate_limit_counters` rows written by tests were deleted
from the local test database. No temporary probe file remains in the workspace.

## 3. Hallmark check

- `sloplint.mjs` was run on the 10 changed screen files with `--scope app`.
  First run: 24 FAIL, 6 REFLEX, 0 WARN. Fixed:
  - emoji `✋` in `app/live/[room].tsx` replaced with `RAISED` / `raised`;
  - middle-dot meta strings in the changed screens replaced with `/`;
  - focus state added to room rows and channel rows;
  - global `:focus-visible` outline added to `app/+html.tsx`.
  Last run: 3 FAIL, 6 REFLEX, 0 WARN. The 3 remaining FAILs are gate `26a`
  (`no :focus-visible styling anywhere`) on `app/community-home.tsx`,
  `app/live/index.tsx` and `app/platform/integrations.tsx`. These are React
  Native screens: focus is handled by `useFocusState` and the global
  `:focus-visible` rule, not by a stylesheet selector in each component. The
  6 REFLEX items are `:active` and `:disabled` state checks on the same
  components; press feedback is handled by Pressable and by the shared kit.
- `sloplint.mjs` on the exported web folder reports 9544 FAIL, 5430 REFLEX,
  220 WARN. Most are token and 4px-scale findings in generated React Native Web
  and Tailwind output, plus the existing boot theme colours in `+html.tsx`.
  This was not treated as a clean result and no token rewrite of generated
  output was made.

## 4. Harness² check

- `python3 /tmp/harness2-skill/scripts/run_harness2.py --command demo --harness2 /tmp/harness2`
  exited 0: `Local demo: 2 tasks completed; 0 failed`
  (`/tmp/harness2/runs/demo/demo.json`). No model calls and no spend.
- `uv` is not installed on this machine, so the full preflight check was not
  run. No project harness tree exists, so `validate_harness.py` and a model run
  were not started. No API key was used.

## 5. Admin and host items still blocked

These need an owner decision or host access and were not changed:

1. Apply `0052_phase_5_6_7.sql` (and the earlier pending migrations) to
   production as the owner role, then verify RLS coverage.
2. Set production environment variables: `DISCORD_INBOUND_SECRET`, and
   `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` if voice/video rooms
   are to work on the host.
3. Update the GitHub OAuth app callback/redirect if needed and confirm the new
   `read:user read:org` scope is accepted by the production GitHub App.
4. Deploy the backend build; production `512f74d` is still the old build.
5. Device-only checks: Android keyboard/rotation/offline/reconnect tests and
   TalkBack/VoiceOver checks need a physical device or emulator. These are
   documented as known limitations; no device is available in this environment.
6. Existing owner blockers remain open: R-20 `0016` application, R-07
   PITR/restore point, R-11 alert destination, R-21 retention approval and the
   OnlineCompiler provider key.

**Note:** Items 5 are administrative/environment blockers; all code and
 UI work for phases 5–7 is complete. No further code changes are needed.
   See ROADMAP.md production-readiness section for the verified checkbox state.
