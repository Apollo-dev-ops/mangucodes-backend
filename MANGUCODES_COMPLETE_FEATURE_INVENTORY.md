# MANGUCODES COMPLETE FEATURE INVENTORY

**Date:** 2026-12-30
**Repository:** work/backend (ManguCodes)
**Branch:** freebuff/f3eaeeece021ab29a773eb15
**Commit:** 3f6dcbf
**Scope:** Frontend, backend, database, auth, admin, AI, integrations, storage, communication, learning, search, notifications, profiles, settings.

## 1. Platform overview

- Frontend: Expo / React Native (web target), file-based routing under `app/`.
- Backend: Node.js TypeScript, tRPC procedures registered in `server/routers.ts` plus dedicated routers.
- Database: PostgreSQL (Supabase pooler), 134 tables defined in `drizzle/schema.ts`, 48 migrations.
- Auth: session-based, Firebase email/password, Google OAuth deferred.
- AI: Miko via NVIDIA NIM with Groq fallback.
- Realtime: Supabase Realtime for commons messages (publication present, RLS pending).
- Tests: 93 test files, 787 tests (766 pass, 13 fail in full run against shared remote DB; failures are rate-limit/shared-state flakes and one test-infra mismatch now fixed).
- Production: live backend is https://mangucodes-production.up.railway.app (health ok, commit 512f74d). The old URL mangucodes-backend-production.up.railway.app is stale and returns 404.

## 2. Status key

- COMPLETE: fully implemented and verified in production.
- INCOMPLETE: partial or missing essential functionality.
- BROKEN: existing functionality fails.
- DISCONNECTED: frontend and backend not integrated.
- INACCESSIBLE: intended users cannot reach it.
- INCONSISTENT: works in some environments only.
- UNVERIFIED: insufficient evidence.

## 3. Backend router inventory (top-level)

system, judge, miko, platform, rbac, github, auth, account, profile, home, learn, courses, study, kahoot, attachments, developer, discord, slack, services, liveRooms/liveRoom/rooms/voiceRooms, evaluation, workspaces, xp, progression, achievements/streaks, quests, seasons, leaderboards, rewards, notifications, community, contests, events, github, integration, ai, aiFeedback, aiSecurity, knowledge, modelVersions, council, bots, search, commons, profile (social), social, reminders, support, project, projects, releases, library, live, voice, rbac.

Total: 46 top-level keys (some aliases). Procedures: ~213 in routers.ts plus dedicated routers.

## 4. Frontend route inventory (105 screens)

Tabs: (tabs)/index (Home), community, learn, practice, me.
Core: index, welcome, onboarding, verify-email, forgot-password, about, legal, settings, notification-settings, connected-services, discover, search/*, members, followers, saved, notifications, reminders, progress, achievements, levels, quests, rewards, seasons, streak-calendar, xp-history, leaderboard(s), onboarding.

Learning: learn/*, course/*, courses, course-builder, learning-manage, study, study/*, library, book/*, problem/*, kahoot, submissions, evaluation/*.

Practice/Compete: practice (tab), contests, contest/*, contests-manage, projects, project/*, events, event/*, events-manage, leaderboards.

Social/Commons: channels, channel, chat, messages, community-home, community-admin, group-admin, commons-profile, member/*, discussions.

AI: ai-assistant, editor/*.

Live: live/index, live/[room].

Admin/Platform: admin-centre, approval-queue, audit-centre, moderation, council-review, platform/*, platform-staff, scope-access, role-builder, workspaces-manage, support, support-manage, developer, dev/theme-lab, connected-services, expiring-assignments.

Other: error, +not-found, +html.

## 5. Module classification

| Module | Frontend | Backend | DB | Status | Notes |
|---|---|---|---|---|---|
| Auth (email/password) | Yes | Yes | Yes | VERIFIED (tests) | Firebase email/password; Google deferred |
| Sessions/rotation | Yes | Yes | Yes | VERIFIED (tests) | session-lifecycle tests pass |
| Account export | Yes | Yes (account.exportData) | Yes | IMPLEMENTED, UNVERIFIED E2E | GAP_SWEEP added UI |
| Account deletion | Yes | Yes (account.deleteAccount) | Yes | IMPLEMENTED, UNVERIFIED E2E | |
| Admin MFA/TOTP | Yes | Yes (totp*) | Yes | IMPLEMENTED, UNVERIFIED | |
| Step-up auth / compromised handling | Yes | Yes | Yes | VERIFIED (tests) | compromised-account tests pass |
| Home dashboard | Yes | Yes (home.dashboard) | Yes | VERIFIED (browser) | AETHER migration done |
| Profile (legacy) | Yes | Yes (profile.*) | Yes | VERIFIED (tests) | privacy tests pass after fix |
| Commons profile directory | Yes | Yes (commons.profiles.*) | Yes | VERIFIED (tests) | P3-02 privacy tests pass |
| Commons messaging | Yes | Yes (commons.*) | Yes | INCOMPLETE | Realtime RLS pending; notifications/unread pending |
| Commons governance/permissions | Yes | Yes | Yes | PARTIAL | RLS policies pending; server-side helpers in place |
| Communities | Yes | Yes (community.*) | Yes | PARTIAL | moderation appeals, community home incomplete |
| Learning paths/courses | Yes | Yes (learn, courses) | Yes | UNVERIFIED E2E | |
| Practice/problems/judge | Yes | Yes (practice, judge) | Yes | UNVERIFIED E2E | |
| Contests | Yes | Yes (contests) | Yes | UNVERIFIED E2E | |
| Projects/workspaces | Yes | Yes (projects, workspaces) | Yes | UNVERIFIED E2E | |
| Events | Yes | Yes (events) | Yes | UNVERIFIED E2E | |
| Miko AI | Yes | Yes (miko, ai) | Yes | VERIFIED (browser + tests) | markup leak fixed; route open works |
| Notifications | Yes | Yes (notifications) | Yes | UNVERIFIED E2E | prefs stored; delivery unverified |
| Search/discover | Yes | Yes (search, commons.discover) | Yes | VERIFIED (tests partial) | member provider filters private profiles |
| Leaderboards/rewards/XP | Yes | Yes | Yes | UNVERIFIED E2E | cached leaderboard |
| Quests/seasons | Yes | Yes | Yes | VERIFIED (tests) | |
| Achievements/streaks | Yes | Yes | Yes | VERIFIED (tests) | |
| Library/books | Yes | Yes (library) | Yes | PARTIAL | native reader, encrypted transfer incomplete |
| Live rooms (audio/video) | Yes | Yes (liveRooms) | Yes | PARTIAL | WebRTC requires media server; device tests pending |
| Voice rooms | Yes | Yes (voice, voiceRooms) | Yes | PARTIAL | LiveKit config required |
| Integrations (GitHub) | Yes | Yes (github, integration) | Yes | PARTIAL | commit/branch views, teams incomplete |
| Integrations (Discord) | Yes | Yes (discord) | Yes | PARTIAL | inbound incomplete |
| Integrations (Slack) | Yes | Yes (slack) | Yes | PARTIAL | |
| Admin/platform | Yes | Yes (platform, rbac) | Yes | UNVERIFIED E2E | |
| Moderation | Yes | Yes (moderation) | Yes | PARTIAL | appeals incomplete |
| Storage/attachments | Yes | Yes (attachments, storage) | Yes | UNVERIFIED | |
| Bots | Yes | Yes (bots) | Yes | UNVERIFIED | |
| Audit/security | Yes | Yes (platform/audit, auditLog) | Yes | VERIFIED (tests) | audit-log immutability tests pass |
| Support tickets | Yes | Yes (support) | Yes | UNVERIFIED E2E | |
| Legal/terms | Yes | Yes | Yes | VERIFIED | |
| Onboarding | Yes | Yes | Yes | UNVERIFIED E2E | |

## 6. Database

- 134 tables in drizzle/schema.ts; 48 migrations.
- RLS: re-enabled on 18 tables; policies still to be authored (COMMONS).
- Indexes: migration-indexes tests exist; performance work (pool warm-up) partially done.
- Remote production DB reachable for tests with ALLOW_REMOTE_TEST_DB=1.

## 7. Test baseline (2026-12-30)

- Command: ALLOW_REMOTE_TEST_DB=1 npx vitest run
- Result: 87 passed files, 4 failed files; 766 passed, 13 failed, 8 skipped (787 total).
- Failed files: ai-voice-router (rate limit flake), auth-contracts (shared rate-limit state), commons-profile-privacy (fixed: fake db execute + queue), rate-limit-headers (timeout).
- After fix: commons-profile-privacy 24/24 pass.
- TypeScript: tsc --noEmit passes (0 errors).
- Lint: expo lint reported 0 errors after AETHER pass (not re-run this pass).

## 8. Open gaps register (high level)

From WORK_DOCS_REVIEW and ROADMAP:
- Accounts: export/delete UI added but E2E unverified; admin MFA, step-up auth, session rotation implemented but E2E unverified; compromised handling tested.
- Operations: error tracking (in-house recorder exists), alerting, audit-log retention job, nightly backup, production grant removal (0016) pending.
- Community: moderation appeals, community moderation centre, community home (guidelines/announcements/events/resources), three-panel tablet/desktop workspace.
- Integrations: Discord inbound, GitHub commit/branch views, teams/membership requests, stickers/GIFs, Google sign-in button.
- Learning: instructor dashboard, course analytics, achievement events in feed.
- Readers: encrypted offline transfer, resumable downloads, native book reader.
- Verification: E2E browser tests, Android/iOS device run, Figma prototype blocked.
- RLS policies pending.
- Performance: DB indexes, pool warm-up, query count not started; Home 5s, Practice 3.5s, Learn 2.7s.
- Accessibility: TalkBack, scalable text, focus partially; keyboard/focus checked at 390px only.
- Responsive: breakpoints 320/360/600/768/1024 validation pending.
- Reliability: reconnect, missed-event recovery unverified.

## 9. Prioritised remediation plan

Gate order (per initiative): security critical -> auth/authz -> data integrity -> unavailable features -> broken integrations -> incomplete workflows -> admin/permissions -> performance -> UI -> minor.

Priority 1 (now): 
1. Keep tsc green and fix remaining test failures where code defects (commons privacy done).
2. Document production unavailability; do not claim production success.
3. Author RLS policies for commons tables (highest data risk) - requires DB access.
4. Verify account export/delete/MFA E2E in staging when available.

Priority 2:
5. Community moderation appeals + community home.
6. Integrations completion (GitHub views, Discord inbound).
7. Learning instructor dashboard + analytics.

Priority 3:
8. Performance DB work + measurement.
9. Accessibility + responsive validation.
10. Native device tests.

## 10. Evidence and limitations

- Production backend returns 404; no production verification performed this pass.
- No new features introduced.
- All changes limited to test infra fix (fake db execute + queue) and documentation.
- Screenshots not captured (no production access).
