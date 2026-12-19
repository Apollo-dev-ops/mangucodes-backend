# Commons 2.0 Implementation Readiness Report

Date: 2026-12-19
Branch: `qa/production-readiness` (worktree `/workspace/chats/f3eaeeece021ab29a773eb15/mangucodes`)
Source specification: `The_Commons_Complete_Interconnected_Blueprint.pdf` (Master Product Specification, v1.0, 19 December 2026)
Status: Audit only. No implementation started. Awaiting approval before major changes.

This report separates confirmed repository facts, assumptions, recommendations and unresolved decisions.

## 1. Existing architecture

### Stack and runtime

- Frontend: Expo (React Native) with expo-router, TypeScript, NativeWind/Tailwind, React Query, tRPC client.
- Backend: Express + tRPC v11 server, Drizzle ORM, PostgreSQL (Supabase).
- Auth: Firebase (email/password and Google deferred), opaque app sessions in `authSessions`, roles `user`/`admin`.
- Storage: optional forge storage for attachments; quarantine until admin approval.
- Realtime: Supabase client for `postgres_changes` on `messages` (chat screen polls every 4 s plus subscription).
- Media: LiveKit token minting only; no media server in app.
- AI: NVIDIA Nemotron streaming helper, AI coach, bots with scopes.
- Tests: Vitest (21 files, ~167 tests after Search 2.0). Type check `tsc --noEmit`. Lint `expo lint`.

### Layout and navigation

- Five tabs: Home, Learn, Practice, Commons (community), Profile. Desktop sidebar width 236 px; mobile bottom bar.
- Routes are file-based under `app/`. Commons pages: `(tabs)/community.tsx`, `channels.tsx`, `channel.tsx`, `chat.tsx`, `messages.tsx`, `saved.tsx`, `moderation.tsx`, `commons-profile.tsx`.
- Shared UI kit in `components/kit.tsx`. Responsive hook with mobile <= 599, tablet 600-1023, desktop >= 1024.
- Theme provider in `lib/theme-provider.tsx`; design colours via `useDesignColors`.

### Backend structure

- `server/routers.ts` is one large router. Commons router covers channels, conversations, messages, reactions, threads, saved, moderation, blocks, notification prefs, profiles, typing, search, discover.
- `server/ecosystem.ts` covers attachments, developer/GitHub hub, Discord, connected services.
- `server/notifications.ts` is the central notification service.
- `server/db.ts` provides `getDb()`.

### Database

- Single PostgreSQL database. Drizzle schema in `drizzle/schema.ts`.
- A large Commons section already exists: `commons_profiles`, `commons_communities`, `commons_community_members`, `commons_channels`, `commons_channel_members`, `commons_conversations`, `commons_conversation_members`, `commons_messages`, `commons_message_reactions`, `commons_threads`, `commons_thread_followers`, `commons_saved_items`, `commons_saved_collections`, `commons_discussions`, polls, `commons_moderation_reports`, `commons_moderation_actions`, `commons_user_blocks`, `commons_typing_indicators`, `commons_notification_prefs`.
- Social follow graph `social_follows` and `profiles.isPrivate` already exist.
- Attachments, bots, Discord bridges, GitHub integration tables already exist.

## 2. Existing Commons functionality

Already present and wired to the database:

- Community tab as a hub with an eight-destination list (Conversations, Communities, Overview, Messages, Live, Discover, Saved, Activity) but only Conversations, Communities and Overview render; Live is "coming soon"; Discover/Saved/Activity redirect to `/search`, `/saved`, `/notifications`.
- Channels list and create; channel opens conversation.
- Direct and group conversations; conversation list; chat with send/edit/delete/react/reply/thread.
- Saved items and collections (basic).
- Moderation report queue (admin only) and resolve (admin only).
- Commons profiles (basic fields).
- Typing indicators (server side).
- Blocks (server side).
- Notification preferences (mentions, replies, dms, quiet hours).
- Commons search (public channels, public channel messages, communities).
- Discover endpoint (communities, channels, members).
- Realtime via Supabase on `messages` plus 4 s polling.

## 3. Completed, partial and missing features (against the PDF)

### Completed or near-complete

- Unified messaging engine for channels, direct and group conversations, with threads, reactions, edit, delete, drafts not yet.
- Community spaces and basic membership (`commons_communities`, `commons_community_members`).
- Permission primitives: platform role `admin`, community roles, channel visibility.
- Central notification service with preferences and quiet hours.
- Attachments with validation, size limits, quarantine and admin approval.
- Saved references (basic).
- Moderation reports and actions (basic).
- Search 2.0 integration (recent work) for lessons, problems, projects, posts, members, courses, decks, quizzes, Commons threads.
- Social follows, private profiles, blocks, suggestions.
- Discord bridges and relay queue (needs token).
- GitHub developer hub (partial).
- LiveKit token minting (needs config).

### Partial

- Overview destination: only a quick-links card, not the personal workspace described (greeting, attention summary, recent conversations, community activity, upcoming events, recommendations).
- Conversations: no channel categories, pinned messages, polls UI, structured content types UI, channel search, save/share/copy link/report actions beyond basics, no drafts, no delivery state UI beyond DB.
- Messages: no group admin controls, message requests, mute/archive, read receipts preference UI, no search history, no attachment picker in composer.
- Communities: no community home with identity/guidelines/announcements/events/resources, no administration centre, no custom roles, no events/resources integration in community view, no membership requests/approval flow in UI.
- Discover: no category filters, no people/project/event/discussion/resource cards beyond simple lists, no explainable recommendations, no pagination UI.
- Live: no UI at all; only token endpoint and status.
- Saved: no collections management beyond create, no archive, no notes editor, no permission recheck on source, no multi-type save.
- Activity: redirects to notifications; no grouping, no categories filter UI, no deep-link restricted state handling.
- Governance: moderation is admin-only global; no community-level moderation centre, appeals, audit logs UI, role management.
- Presence: stored but no UI indicators, no typing indicator UI.
- Realtime: basic subscription only; no missed-event recovery, no reconnect reconciliation, no unread counts.
- Responsive: two breakpoints only; no tablet-specific two/three pane; no foldable handling; mobile bottom nav is the app tabs, not the PDF's proposed five-item Commons nav.

### Missing

- Eight primary destinations as independent, fully built screens (only 3 partly).
- Tablet and desktop three-panel workspace for Commons.
- Live sessions UI (voice/video/stage/workshop/project rooms).
- Discover browse categories and filters.
- Activity centre with grouping and deep links.
- Saved collections management, archive, notes.
- Community administration centre.
- Moderation appeals and audit logs.
- Presence UI and typing indicators UI.
- Message drafts and delivery states UI.
- Attachment picker in chat composer.
- Offline/reconnect handling.
- Accessibility audit and keyboard navigation for Commons.

## 4. Existing database and API relationships

- One database, one messaging engine already in `commons_*` tables. The PDF's "one messaging engine" requirement is already satisfied at the data level.
- Permission logic is scattered: `commons.moderation.list/resolve` checks `ctx.user.role === "admin"`; channel/conversation access is not filtered by membership in several procedures (`channels.list` is public, `messages.list` is protected but does not check conversation membership).
- `commons.search` is public and filters to public channels only. Good baseline, but no permission-aware message search for members.
- `commons.discover` is public and returns communities, channels, members without pagination or filters.
- `commons.saved.toggle` stores references; no source permission recheck.
- No dedicated Overview, Activity, Live, Discover routers beyond `commons.discover`.
- Bots can post/delete in community channels with scopes; good, keep.

## 5. Authentication and permission assessment

- Auth: Firebase + opaque sessions; `protectedProcedure` requires user; `actorProcedure` allows bot. Good.
- Role model: platform `user`/`admin` only. Community roles exist in DB but no central permission evaluation function; checks are inline and inconsistent.
- Community moderator does not automatically become platform moderator (good, matches PDF).
- Channel access: `channelMembers` table exists but is not used in message reads. Risk of private channel content leakage if a non-member calls `messages.list` with a known conversation id.
- Search excludes private channel messages. Good.
- Saved items do not recheck source access. Risk.
- Notification previews: notifications table stores title/body; no preview leakage beyond stored content, but deep links not rechecked.
- Recommendations: `social.suggestions` exists; no sensitive inference found.

## 6. Existing shared services

Already present and reusable:

- Identity/profiles: `profiles`, `commons_profiles`, member screens.
- Permissions: partial, inline.
- Messaging: `commons` router as above.
- Presence: `commons_profiles.presence`, typing table.
- Communities: `commons_communities`, `commons_community_members`.
- Search: `search` router + `commons.search` + Search 2.0 frontend.
- Notifications: `server/notifications.ts`.
- Attachments: `attachments` router + table.
- Saved: `commons.saved`.
- Moderation: `commons.moderation`.
- Live sessions: token endpoint only.
- Events/projects: existing routers, not yet linked to Commons.

## 7. Mobile, tablet and desktop UI assessment

- Mobile: bottom tab bar (5 tabs), full-screen pages, pull-to-refresh, FAB. Good baseline. No bottom sheets for filters/actions in Commons pages; modals use Dialog.
- Tablet: only responsive width changes; no two-pane layout in Commons except community desktop rail. No dedicated tablet flows.
- Desktop: community page has a 232 px rail + main; other Commons pages are single column with max width. No three-panel workspace.
- Breakpoints: only mobile/tablet/desktop at 599/1023. PDF asks 320, 360, 390, 600, 768, 1024, 1280, 1440, 1920 plus intermediate. Need more granular handling but can reuse.
- Navigation: no global navigation rail for desktop Commons; tabs act as sidebar. PDF asks navigation rail ~64-72 px + workspace sidebar ~230-270 px + main + optional context panel.
- Keyboard: composers are multiline with min height 44; no keyboard-aware insets beyond safe area.

## 8. Security and accessibility gaps

Security gaps:

- Channel/conversation membership is not enforced on `commons.messages.list`, `commons.messages.send`, reactions, threads. Need server-side membership checks.
- `commons.channels.create` has no community permission check (any logged-in user can create channels).
- `commons.conversations.createDirect/createGroup` has no validation that target users exist or allow DMs.
- `commons.saved` does not recheck source access.
- `commons.search` and `commons.discover` are public; acceptable for public content, but must stay filtered.
- Attachment download checks approval and storage config, but target ownership/permission not rechecked for messages in private channels.
- No rate limiting on messaging endpoints.
- No audit log for moderation beyond actions table; no appeals.
- Cache invalidation: React Query staleTime 30 s; permission changes do not invalidate. Need invalidation on membership/role change.

Accessibility gaps:

- No formal audit. Some Pressables have labels; not all. Focus states not verified. Touch targets mostly >= 44 after recent fixes.
- Reduced motion respected in root layout.
- TalkBack/screen reader not tested.

## 9. Reusable components and infrastructure

- `components/kit.tsx`: Screen, Card, Button, IconButton, Avatar, Badge, Chip, EmptyState, ErrorView, LoadingView, ListRow, Tabs, Segmented, SearchField, Field, Dialog, BackBar, Txt, Skeleton. Reuse for all new screens.
- `useResponsive`, `useDesignColors`, `useAuth`, `trpc`.
- Central notification service.
- Attachment service.
- Search 2.0 frontend and backend.
- Social follows and suggestions.
- Discord bridges and relay queue.
- LiveKit token endpoint.
- Bots and AI coach.

## 10. Architecture conflicts or risks

- Risk of duplicating systems: PDF wants eight destinations and shared services. Existing app already has many systems (notifications, attachments, search, profiles). Must extend, not replace.
- `community.tsx` mixes the old community feed (posts/comments/votes) with Commons destinations. The PDF says preserve The Lab and link useful discussions rather than duplicate. Need to keep old community feed as The Lab and add Commons navigation without replacing.
- Responsive breakpoints are coarse; need care to avoid regressions.
- Large `routers.ts` file; adding many procedures increases maintenance. Consider splitting Commons router into modules later, but not required for first phase.
- No tests for Commons messaging/permissions; high regression risk. Need tests before changes.
- Realtime only on web Supabase; native may not receive. Need evaluate.
- LiveKit config likely absent in environment; Live features remain gated.

## 11. Recommended implementation phases

Follow PDF roadmap, but adapt to existing repo. Each phase needs scope, tests, and approval.

Phase 0 (now): this audit and readiness report. Wait for approval.

Phase 1 - Foundation and permissions:
- Central permission evaluation function for platform/community/channel/resource scopes.
- Enforce membership on channel/conversation reads/writes.
- Community and channel admin permission checks.
- Overview destination skeleton with personal previews.
- Desktop navigation rail + workspace sidebar for Commons pages (reuse tabs as sidebar).
- Tablet two-pane layouts for channels/messages.

Phase 2 - Messaging hardening:
- Drafts (local), delivery states UI, edit/delete/reactions already.
- Threads UI improvements (slide-over on desktop).
- Attachments in composer.
- Channel categories, pinned messages, search within channel.
- Message requests, mute/archive for DMs.
- Read receipts preference UI.

Phase 3 - Social communication:
- Presence UI, typing indicators UI.
- Notifications centre (Activity) with grouping and deep links.
- Unread tracking and counts.
- Relationships UI (follow/connect/message/invite) in profiles.

Phase 4 - Community intelligence:
- Discover with categories and filters.
- Saved with collections, archive, notes, permission recheck.
- Structured discussions (question/poll/collaboration) UI.
- Member directories.

Phase 5 - Governance:
- Community administration centre.
- Moderation centre with queue, actions, appeals, audit logs.
- Role management and custom roles (later).

Phase 6 - Collaboration:
- Live sessions UI using LiveKit.
- Events integration into communities.
- Project rooms.

Phase 7 - Intelligence and ecosystem:
- AI assistance in Commons.
- Recommendations with explainability.
- Knowledge extraction.
- Advanced analytics.

## 12. Dependencies and acceptance criteria

Dependencies:
- Supabase realtime configuration for native and web.
- LiveKit credentials for Live features.
- Storage credentials for attachments.
- Test database access for integration tests.
- Figma write access remains blocked (prototype not built).

Acceptance criteria (from PDF, scoped to repo):
- All eight destinations have working navigation and defined permissions.
- One messaging engine supports channels and private conversations.
- Message delivery, threads, reactions, drafts work reliably.
- Membership, roles and restricted channels enforce permissions server-side.
- Discover and Search 2.0 return authorised content only.
- Live session roles and recovery work; recording follows explicit consent.
- Saved references, collections, notes and archive behave correctly.
- Activity delivery, preferences, deep links and read states work.
- Phone, tablet and desktop layouts are independently usable.
- Accessibility, security, reliability and observability requirements tested.
- No production deployment or database migration without approval.

## Unresolved questions requiring approval

1. Should the Commons eight destinations replace the current five-tab structure, or live inside the Commons tab as now? The PDF proposes a five-item mobile bottom nav (Home, Chats, Discover, Live, Activity) with Communities/Conversations/Saved reachable contextually. This conflicts with the existing five tabs (Home, Learn, Practice, Commons, Profile). Recommendation: keep existing five tabs; make Commons tab the entry to all eight destinations via its rail/tabs, and add a Commons-focused navigation only inside that tab. Ask before changing top-level tabs.
2. Is community-level moderation (not just platform admin) required in v1? Current moderation is platform-admin only. Recommendation: add community owner/admin/moderator permissions in Phase 5, not before.
3. Should drafts be stored locally only or synced to server? PDF says preserved drafts. Recommendation: local first, sync later if needed.
4. Should read receipts be opt-in and default off? PDF says controlled by member preferences. Recommendation: default off for privacy.
5. Live sessions: evaluate LiveKit vs other SFU. Repo already depends on livekit-server-sdk. Recommendation: use LiveKit when credentials are provided.

## Next step

Awaiting approval before starting Phase 1. No code changes made for this report.