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
- [ ] Breakpoints: 320, 360, 600, 768, 1024 validated

## Phase 2 — Messaging foundation
- [x] Unified conversation abstraction (channels + DMs share one engine) via commons_conversations
- [~] Realtime messages via Supabase Realtime (publication added for messages/conversations/members; client subscription present; RLS policies still pending)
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
- [x] Moderation centre (report queue + resolve)
- [~] Platform/community/channel permission scopes (server-side helpers in place)
- [x] Custom community roles (full enum supported in updateMemberRole)
- [~] RLS policies on exposed tables (RLS re-enabled on 18 tables; policies still to be authored)

## Phase 6 — Collaboration
- [ ] Voice rooms, study rooms, pair programming (requires WebRTC media server — not available)
- [x] Events integration (communityId column added to club_events; server and UI wiring complete)
- [x] Project workspaces (communityId column added to projects; create/update and UI wiring complete)

## Phase 7 — Intelligence & ecosystem
- [ ] AI assistance (requires LLM API key — not available)
- [ ] Integrations framework
- [ ] Advanced analytics

## Production readiness
- [~] RLS + server-side permission tests (server-side permission tests 33/33 pass; RLS enabled, policies pending)
- [ ] Android keyboard/rotation/offline/reconnect tests
- [ ] Accessibility (TalkBack, scalable text, focus)
- [ ] Performance (virtualised lists, pagination)
- [ ] Reliability (reconnect, missed-event recovery)
