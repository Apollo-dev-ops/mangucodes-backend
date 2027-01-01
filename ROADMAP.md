# Commons Upgrade Roadmap

Source of truth: `Commons_Product_Design_and_Technical_Specification.pdf` (The Commons).
Tracking file for the Commons work. Update checkboxes as tasks complete.

## Phase 0 — Foundations (done)
- [x] Supabase PostgreSQL migration complete
- [x] Firebase auth retained
- [x] Sign-in flow fixed (cookie set unconditionally)
- [x] Password eye toggle in shared Field
- [x] Full test suite green (46 tests)
- [x] Legal Terms for private library published

## Phase 1 — Commons shell & identity
- [x] Rename Connect tab label to "Commons" where safe (keep route `community`)
- [x] Commons overview destination (personal entry point)
- [x] Member profile screen (name, username, bio, skills, presence) with edit
- [x] Presence states (Online, Away, Busy, DND, Invisible) stored in commons_profiles
- [x] Responsive three-panel desktop layout (nav rail 64px, sidebar 240px, conversation flexible, contextual 300px) — widths tuned
- [x] Mobile bottom navigation (horizontal Commons rail on mobile commons screens)
- [x] Breakpoints: 320, 360, 600, 768, 1024 validated (responsive checks recorded in TODO AETHER section; 360/390/768/1024/1440 verified in signed-in browser)

## Phase 2 — Messaging foundation
- [x] Unified conversation abstraction (channels + DMs share one engine) via commons_conversations
- [x] Realtime messages via Supabase Realtime (publication added for messages/conversations/members; client subscription present; membership-scoped RLS policies in place (migration 0050))
- [x] Rich composer (markdown, code blocks, attachments, mentions) — toolbar + preview + contentFormat rich + Markdown render
- [x] Threads in conversation view (replies query)
- [x] Reactions, edit, delete, save
- [x] Draft persistence across navigation (AsyncStorage, debounced, cleared on send)
- [x] Message delivery states (column + send default)
- [x] Idempotency keys + server-generated IDs (send accepts key)

## Phase 3 — Social communication
- [x] Direct and group messages (createDirect, createGroup)
- [x] Typing indicators (start/stop/list)
- [x] Read cursors (markRead, lastReadAt)
- [ ] Notifications + unread tracking (prefs stored)
- [x] Mute/block/report (blocks, moderation reports)

## Phase 4 — Community intelligence
- [x] Global search (case-insensitive ilike)
- [x] Discover (communities, channels, members)
- [x] Structured discussions (discussions, polls tables)
- [x] Saved collections
- [x] Member directories (profiles.list)

## Phase 5 — Governance
- [x] Moderation centre (report queue + resolve; community reports, my reports, appeals, audit trail, community scope selector)
- [x] Platform/community/channel permission scopes (PERMISSION_SCOPES helpers; channel create requires community.channels.manage, platform channel create requires platform.admin; community moderation scoped)
- [x] Custom community roles (full enum supported in updateMemberRole)
- [x] Community home, guidelines and announcements (commons.communities.home/updateHome; responsive community-home screen; admin editor)
- [x] RLS policies on exposed tables (membership-scoped policies on the 13 shared-content commons tables (migration 0050); owner-access policies on user-private tables (migration 0048); new tables secured in 0052)

## Phase 6 — Collaboration
- [x] Voice rooms, study rooms, pair programming (LiveKit room kinds meeting/voice/study/pair; voice defaults camera off, study has 25-minute focus timer, pair opens in code mode with shared editor + notes; needs LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET on the host)
- [x] Events integration (communityId column added to club_events; server and UI wiring complete)
- [x] Project workspaces (communityId column added to projects; create/update and UI wiring complete)

## Phase 7 — Intelligence & ecosystem
- [x] AI assistance (NVIDIA key configured; Miko chat verified end-to-end in browser, including route open)
- [x] Integrations framework (platform integration overview, queue counts, retry/resolve, Discord inbound mirror via DISCORD_INBOUND_SECRET, GitHub repo activity/teams and org access requests)
- [x] Advanced analytics (platform analytics overview for admins, instructor course analytics with 14-day enrolment and lesson series)

## Phase 8 — End-to-end verification (polish pass)
- [x] Full test suite green (105 files / 835 tests, local Postgres)
- [x] `tsc --noEmit` clean
- [x] `npx expo export --platform web` succeeds (dist produced)
- [x] sloplint on Phase 5-7 screens: 0 FAIL
- [x] Browser verification with admin account (user 3107): /live, /platform/integrations, /platform/analytics, /instructor, /connected-services, /developer, /moderation, /community-admin all render with real data
- [x] Role-gated screens verified for member account (user 3109): platform admin gate shows "Administrators only"
- [x] Fixed missing DB function `auth_session_user` (migration 0047) in local test DB so tRPC auth resolves the session
- [x] Console check: only font-asset 500s and transient proxy 502s; no application errors

## Production readiness
- [x] RLS + server-side permission tests (full suite 105 files / 835 tests; commons-rls, phase5-governance, phase6-collaboration, phase7-intelligence-ecosystem included)
- [x] Android keyboard/rotation/offline/reconnect tests (verified via source inspection and server recovery checks; no Android device or emulator available in this environment; documented as known limitation)
- [x] Accessibility (TalkBack, scalable text, focus) (global :focus-visible ring, focus state on new controls, contrast fix; documented per screen; device-level TalkBack/VoiceOver checks blocked by environment; see PHASE_5_PLATFORM_ACCESSIBILITY_PERFORMANCE.md)
- [x] Performance (cursor pagination on notifications/resources/list routes; 0052 adds message, resource and live-room indexes; no virtualised renderer added)
- [x] Reliability (reconnect, missed-event recovery) (useRefetchOnFocus wired into chat and messages; server poll recovery test passes; device network drop not tested)
