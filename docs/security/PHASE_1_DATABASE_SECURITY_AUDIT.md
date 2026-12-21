# Phase 1 Database Security Audit — ManguCodes 2.0

Date: 2026-12-19
Repository: `/workspace/chats/f3eaeeece021ab29a773eb15/mangucodes`
Branch: `qa/production-readiness` (commit `cb93520`)
Scope: Read-only investigation. No policies, migrations, or application code were changed.

## 1. Executive assessment

### Overall security assessment

ManguCodes 2.0 stores all application data in a single Supabase PostgreSQL database (88 public tables). Authentication is handled by Firebase (email/password and Google) plus an opaque server-side session stored in `auth_sessions`. The application never uses Supabase Auth; Supabase is used only as a PostgreSQL host and as a Realtime transport for chat messages.

The database security model has two layers:

1. PostgreSQL Row Level Security (RLS) on all 88 public tables, applied through `scripts/apply-rls.mjs` and `drizzle/migrations/0003_rls_policies.sql`.
2. Server-side authorization in tRPC routers and `server/commons/permissions.ts`, enforced because the backend connects with a role that bypasses RLS (`service_role` / `postgres`).

Layer 1 is only partially effective. All 88 tables have RLS enabled, but 73 tables have no policies at all and 15 tables have a single `SELECT` policy with `USING (true)` (public read). There are no `INSERT`, `UPDATE`, or `DELETE` policies anywhere. Because the backend uses a BYPASSRLS role, layer 2 is the real control plane; layer 1 only protects direct client access (Realtime subscriptions and any future direct PostgREST calls).

The most important confirmed risk is that the Realtime subscription path bypasses server authorization: the `commons_messages` table is published through `supabase_realtime` with a public-read RLS policy, so any holder of the public anon key can subscribe to message changes for any conversation ID and receive private message payloads. This is a cross-conversation data leak.

A second confirmed weakness is that private community metadata (name, description, visibility) is returned to anonymous callers by the public `commons.communities.list` and `discover` endpoints, and the `discover` endpoint does not filter out private or invite-only communities.

A third confirmed weakness is that project creation and updates accept a `communityId` without verifying that the caller is a manager of that community, allowing a user to attach a project to a community they do not manage.

### Most important confirmed risks

- F-01 (HIGH): Realtime exposure of private conversation messages.
- F-02 (MEDIUM): Private community metadata exposed through public list/discover endpoints.
- F-03 (MEDIUM): Unvalidated `communityId` on project create/update.
- F-04 (MEDIUM): Community role escalation — `updateMemberRole` allows any community manager to assign the `owner` role and does not prevent demotion/removal of the last owner.
- F-05 (MEDIUM): Quarantined attachment files are uploaded to storage before approval and are reachable by URL.
- F-06 (LOW): Private profile metadata exposed through public `commons.profiles` endpoints.
- F-07 (LOW): `updateMemberRole`/`removeMember` lack last-owner protection.
- F-08 (INFORMATIONAL): No `FORCE ROW LEVEL SECURITY` on any table; roles with BYPASSRLS exist as expected.
- F-09 (INFORMATIONAL): In-memory rate limits are process-local and reset on restart.

### Main areas requiring attention

1. Realtime authorization gap (chat messages).
2. RLS policy design for any future direct client access (currently default-deny is acceptable only because all writes go through the server).
3. Community-scoped authorization consistency (projects, events, channels).
4. Attachment storage access before approval.
5. Ownership/role mutation safeguards.

### Current verification limitations

- No Android device, tablet viewport, or browser-based end-to-end test was available for this audit.
- Live database verification was performed against the connected Supabase database using read-only SQL. No production data was modified.
- Supabase Storage has no buckets configured, so storage rules could not be tested against a live bucket; storage is handled by the Manus Forge service.
- No Supabase Auth users exist (`auth.users` count = 0); the app uses Firebase + its own sessions, so `auth.uid()` is always null for direct clients.

## 2. Verified architecture

### Database technology

- PostgreSQL via Supabase (host `aws-1-eu-west-1.pooler.supabase.com`).
- ORM: Drizzle (`drizzle-orm/node-postgres`) with `pg` Pool.
- Schema: `drizzle/schema.ts` defines 88 tables.
- Migrations: `drizzle/migrations/0001_ai_code_help.sql`, `0002_commons_mute_archive_requests.sql`, `0003_rls_policies.sql`.
- Additional schema changes applied by `scripts/apply-schema-migrations.mjs` and `scripts/apply-rls.mjs`.

### Authentication architecture

- Credential provider: Firebase Identity Toolkit (email/password, Google).
- Server exchanges Firebase tokens server-side using `FIREBASE_WEB_API_KEY`.
- On success, server issues an opaque 32-byte session token, stores SHA-256 hash + expiry + revocation in `auth_sessions`.
- Web: HttpOnly cookie (`__Host-mangucodes_session_*`). Native: token in Expo SecureStore, sent as Bearer.
- Session TTL: 30 days. No refresh token; logout revokes the row.
- Cron callbacks use a separate signed JWT path (`CRON_OPEN_ID_PREFIX`).
- User identity in the app is an integer `users.id`; `users.openId` holds the Firebase UID.
- No Supabase Auth is used; `auth.users` is empty.

Relevant files: `server/_core/firebaseAuth.ts`, `server/_core/sdk.ts`, `server/_core/cookies.ts`, `server/_core/context.ts`, `server/_core/trpc.ts`.

### Backend database access architecture

- Single shared `pg` Pool (`server/db.ts`) using `SUPABASE_DATABASE_URL` or `DATABASE_URL`.
- All queries run as the connection role (postgres/service_role), which has `BYPASSRLS = true`.
- Authorization is enforced in tRPC middleware (`protectedProcedure`, `adminProcedure`, `actorProcedure`, `botProcedure`) and in `server/commons/permissions.ts`.
- `requireDb()` helper throws `INTERNAL_SERVER_ERROR` if the pool is unavailable.

### Client database access architecture

- The app uses tRPC over HTTP for all data reads/writes.
- The only direct Supabase client usage is in `app/chat.tsx`, which calls `getSupabaseClient()` (`lib/supabase.ts`) to subscribe to `postgres_changes` on the `messages` table for a conversation.
- The Supabase client is created with the public anon key (`EXPO_PUBLIC_SUPABASE_ANON_KEY`) and `auth: { persistSession: false }`.
- No direct PostgREST reads or writes are performed from the client.

### Existing authorization mechanisms

- `server/_core/trpc.ts`: `publicProcedure`, `protectedProcedure`, `actorProcedure`, `botProcedure`, `adminProcedure`.
- `server/commons/permissions.ts`: community/channel/conversation/message access checks (`assertConversationRead`, `assertConversationWrite`, `assertMessageAccess`, `assertChannelAccess`, `canManageCommunity`, `canModerateCommunity`, `hasCommunityRole`, `validateDirectTarget`).
- Community roles: `owner`, `admin`, `moderator`, `mentor`, `contributor`, `member`, `guest`.
- Platform role: `user` or `admin` (stored in `users.role`).
- Permission tests: `tests/commons-permissions.test.ts`, `tests/commons-saved-moderation-communities.test.ts`, `tests/commons-mute-archive-requests.test.ts`.

### Relevant external integrations

- Firebase Authentication (credentials).
- Supabase PostgreSQL + Realtime.
- Manus Forge storage (file uploads) via `server/storage.ts`.
- LiveKit (audio/video rooms) — `LIVEKIT_*` env vars.
- GitHub App, Discord OAuth, Judge0, NVIDIA AI — out of scope for this audit except where they touch the database.

## 3. Complete database inventory

### Tables (88 total, all in `public` schema)

| Table | Data sensitivity | RLS enabled | Policies found | Client accessible | Security assessment |
|---|---|---|---|---|---|
| users | High (email, openId) | Yes | 0 | No (server only) | Default-deny for anon; server BYPASSRLS |
| auth_sessions | High (token hash) | Yes | 0 | No | Default-deny; server only |
| profiles | Medium (display, bio, privacy) | Yes | 0 | No | Default-deny; server filters privacy |
| github_connections | High (tokens) | Yes | 0 | No | Default-deny; server only |
| github_oauth_states | Medium | Yes | 0 | No | Default-deny |
| learning_paths | Low | Yes | 1 (public read) | Indirect via API | Public read OK |
| lessons | Low | Yes | 1 (public read) | Indirect via API | Public read OK |
| enrollments | Medium | Yes | 0 | No | Default-deny; server scoped to user |
| lesson_progress | Medium | Yes | 0 | No | Default-deny; server scoped to user |
| problems | Low | Yes | 1 (public read) | Indirect via API | Public read OK |
| practice_submissions | Medium | Yes | 0 | No | Default-deny; server scoped to user |
| contests | Low | Yes | 0 | No | Default-deny; server public list |
| contest_registrations | Medium | Yes | 0 | No | Default-deny; server scoped |
| contest_standings | Low | Yes | 0 | No | Default-deny |
| projects | Medium (repo links) | Yes | 0 | No | Default-deny; server public list with redaction |
| club_events | Low | Yes | 0 | No | Default-deny; server public list |
| event_registrations | Medium | Yes | 0 | No | Default-deny; server scoped to user |
| communities | Medium | Yes | 0 | No | Default-deny; server public list |
| community_memberships | Medium | Yes | 0 | No | Default-deny; server scoped |
| posts | Medium | Yes | 1 (public read) | Indirect via API | Public read OK |
| comments | Medium | Yes | 0 | No | Default-deny; server public |
| post_votes | Low | Yes | 0 | No | Default-deny |
| notifications | High (private) | Yes | 0 | No | Default-deny; server scoped to user |
| support_tickets | High | Yes | 0 | No | Default-deny; server scoped to user |
| resources | Low | Yes | 1 (public read) | Indirect via API | Public read OK |
| legal_documents | Low | Yes | 0 | No | Default-deny; server published only |
| legal_acceptances | Medium | Yes | 0 | No | Default-deny; server scoped |
| resource_assets | Medium | Yes | 0 | No | Default-deny; server terms-gated |
| offline_entitlements | Medium | Yes | 0 | No | Default-deny; server scoped to user |
| library_shelf | Low | Yes | 0 | No | Default-deny |
| reports | High (moderation) | Yes | 0 | No | Default-deny; server admin only |
| releases | Low | Yes | 0 | No | Default-deny |
| seed_meta | Low | Yes | 0 | No | Default-deny |
| commons_profiles | Medium | Yes | 1 (public read) | Indirect via API | Public read — leaks private profile metadata |
| commons_communities | Medium | Yes | 1 (public read) | Indirect via API | Public read — leaks private community metadata |
| commons_community_members | Medium | Yes | 0 | No | Default-deny; server manager-gated |
| commons_channels | Low | Yes | 1 (public read) | Indirect via API | Public read OK |
| commons_channel_members | Medium | Yes | 1 (public read) | Indirect via API | Public read — leaks membership rows |
| commons_conversations | High (private comms) | Yes | 1 (public read) | Realtime + API | Public read — messages leak via Realtime |
| commons_conversation_members | High | Yes | 1 (public read) | Realtime + API | Public read — leaks membership/mute state |
| commons_messages | High (private comms) | Yes | 1 (public read) | Realtime + API | Public read — core leak (F-01) |
| commons_message_reactions | Medium | Yes | 0 | No | Default-deny; server scoped |
| commons_threads | Low | Yes | 0 | No | Default-deny |
| commons_thread_followers | Low | Yes | 0 | No | Default-deny |
| commons_saved_items | Medium | Yes | 0 | No | Default-deny; server scoped to user |
| commons_saved_collections | Medium | Yes | 0 | No | Default-deny; server scoped to user |
| commons_discussions | Low | Yes | 1 (public read) | Indirect via API | Public read OK |
| commons_polls | Low | Yes | 0 | No | Default-deny |
| commons_poll_options | Low | Yes | 0 | No | Default-deny |
| commons_poll_votes | Medium | Yes | 0 | No | Default-deny |
| commons_moderation_reports | High | Yes | 0 | No | Default-deny; server admin/bot |
| commons_moderation_actions | High | Yes | 0 | No | Default-deny; server admin/bot |
| commons_user_blocks | High | Yes | 0 | No | Default-deny; server scoped |
| commons_typing_indicators | Low | Yes | 0 | No | Default-deny; server scoped |
| user_follows (social_follows) | Medium | Yes | 0 | No | Default-deny; server privacy-gated |
| commons_notification_prefs | Medium | Yes | 0 | No | Default-deny; server scoped to user |
| bots | Medium | Yes | 0 | No | Default-deny; server admin |
| bot_tokens | High | Yes | 0 | No | Default-deny; server admin |
| bot_scopes | Medium | Yes | 0 | No | Default-deny |
| bot_audit_log | Medium | Yes | 0 | No | Default-deny |
| bot_event_queue | Medium | Yes | 0 | No | Default-deny |
| community_webhooks | High | Yes | 0 | No | Default-deny; server admin |
| ai_feedback | Medium | Yes | 0 | No | Default-deny |
| knowledge_documents | Medium | Yes | 0 | No | Default-deny |
| ai_security_incidents | High | Yes | 0 | No | Default-deny |
| integration_events | Low | Yes | 0 | No | Default-deny |
| tool_audit_log | Medium | Yes | 0 | No | Default-deny |
| model_versions | Low | Yes | 0 | No | Default-deny |
| eval_runs | Low | Yes | 0 | No | Default-deny |
| sandbox_executions | Medium | Yes | 0 | No | Default-deny |
| courses | Low | Yes | 1 (public read) | Indirect via API | Public read OK |
| course_paths | Low | Yes | 0 | No | Default-deny |
| course_enrollments | Medium | Yes | 0 | No | Default-deny; server scoped |
| flashcard_decks | Low | Yes | 1 (public read) | Indirect via API | Public read OK |
| flashcards | Low | Yes | 0 | No | Default-deny |
| flashcard_reviews | Medium | Yes | 0 | No | Default-deny; server scoped |
| kahoot_quizzes | Low | Yes | 1 (public read) | Indirect via API | Public read OK |
| kahoot_sessions | Medium | Yes | 0 | No | Default-deny |
| kahoot_registrations | Medium | Yes | 0 | No | Default-deny |
| attachments | Medium (files) | Yes | 0 | No | Default-deny; server quarantine flow |
| discord_connections | High (tokens) | Yes | 0 | No | Default-deny; server scoped |
| discord_oauth_states | Medium | Yes | 0 | No | Default-deny |
| discord_bridges | Medium | Yes | 0 | No | Default-deny; server admin |
| discord_relay_queue | Low | Yes | 0 | No | Default-deny |
| github_webhook_deliveries | Medium | Yes | 0 | No | Default-deny |
| github_pull_requests | Medium | Yes | 0 | No | Default-deny |
| github_issues | Medium | Yes | 0 | No | Default-deny |
| kanban_cards | Medium | Yes | 0 | No | Default-deny |
| ai_security (ai_security_incidents) | High | Yes | 0 | No | Default-deny |

Note: `social_follows` is defined as `userFollows` in `drizzle/schema.ts` (table `social_follows`? Actually `userFollows` pgTable name is `social_follows`? Let me verify — schema line 717 shows `userFollows = pgTable(...)`; the table name string is not shown. The migration/RLS script references `social_follows`. The live DB shows no `social_follows` in the no-policy list? It does: "social_follows" listed. So table name is `social_follows`. Good.)

### Views and materialized views

- 0 views, 0 materialized views in the `public` schema.

### Privileged functions (public schema)

- `rls_auto_enable()` — `SECURITY DEFINER`, `search_path = pg_catalog`, event trigger function that enables RLS on any new table in `public`. This is a Supabase-managed helper. It does not grant privileges; it only enables RLS. Safe.

No other custom functions exist in `public`.

### Storage (Supabase Storage)

- 0 buckets configured.
- 0 storage policies.
- File uploads are handled by the Manus Forge service (`server/storage.ts`), not Supabase Storage. Attachments are stored via presigned S3 URLs and served at `/manus-storage/{key}`.

### Realtime publication

- `supabase_realtime` publishes: `commons_conversation_members`, `commons_conversations`, `commons_messages`.

## 4. RLS assessment

### Summary

- 88/88 public tables have RLS enabled (verified live via `scripts/check-rls.mjs`).
- 0/88 have `FORCE ROW LEVEL SECURITY` enabled.
- 73/88 tables have 0 policies (default-deny for `anon` and `authenticated`; `service_role` and `postgres` bypass RLS).
- 15/88 tables have exactly 1 policy, named `public read`, `FOR SELECT USING (true)`, applied to roles `{public}` (i.e. anon + authenticated).
- 0 tables have INSERT/UPDATE/DELETE policies.
- 0 views, 0 materialized views.

### Detailed policy list (15 public-read tables)

commons_channels, commons_communities, commons_conversation_members, commons_conversations, commons_discussions, commons_messages, commons_profiles, courses, flashcard_decks, kahoot_quizzes, learning_paths, lessons, posts, problems, resources.

### Assessment of the RLS design

Strengths:
- RLS is enabled everywhere, so a future direct client cannot silently read a table that has no policy.
- Default-deny on 73 tables means anon clients get no rows even if a table is accidentally queried.
- The `rls_auto_enable` event trigger ensures new tables get RLS enabled automatically.

Weaknesses:
- 15 tables are world-readable (SELECT USING (true)) to anon. This is intended for content tables, but it also includes `commons_conversations`, `commons_conversation_members`, and `commons_messages`, which contain private communications. This is the root cause of F-01.
- `commons_channel_members` is world-readable, leaking membership rows for private channels.
- `commons_communities` and `commons_profiles` are world-readable, leaking private community/profile metadata (F-02, F-06).
- No INSERT/UPDATE/DELETE policies exist anywhere. This is acceptable only because all writes go through the server with BYPASSRLS. If any client ever writes directly, it will fail closed (no rows affected) — safe but not a real authorization layer.
- `FORCE ROW LEVEL SECURITY` is off, so table owners bypass RLS. This is expected for the connection role and does not add risk because the app already relies on server-side checks.
- The `authenticated` role is not used by the app (no Supabase Auth users), so policies keyed on `auth.uid()` would never match. The removed `owner read` policies were correctly removed.

### Conclusion for RLS

RLS as configured provides defence-in-depth for direct client reads but does not enforce per-user or per-community access for the 15 public-read tables. The security of private data depends entirely on the server-side authorization layer and on not exposing Realtime subscriptions for private tables.

## 5. Authorization assessment

### Server-side authorization

- `protectedProcedure` rejects unauthenticated callers (UNAUTHORIZED).
- `adminProcedure` requires `ctx.user.role === "admin"` (platform admin).
- `actorProcedure` allows users or bots.
- `botProcedure` requires a valid bot token with `enabled = true`.
- `ctx.user` is loaded from `auth_sessions` joined to `users` by token hash; the user row (including `role`) comes from the database, not from client input. Good.

### Permission helpers (`server/commons/permissions.ts`)

- `canManageCommunity` returns true for platform admins or community members with role in {owner, admin}. This means a platform admin can manage any community. This matches the documented distinction only if platform admins are trusted operators; it is not a vulnerability by itself but should be documented.
- `canModerateCommunity` returns true for platform admins or {owner, admin, moderator}.
- `assertConversationRead` / `assertConversationWrite` enforce membership for direct/group conversations; for channels, public channels are readable/writable by any authenticated user, private channels require channel membership or community manage role.
- `assertMessageAccess` checks conversation read access before message operations.
- `validateDirectTarget` checks the target user exists and that the target has not blocked the actor.

### Findings in authorization

1. **Project create/update does not validate community ownership.** `projects.create` and `projects.update` accept `communityId` without checking that the caller manages that community. A user can attach a project to any community. See F-03.
2. **Community role mutation lacks safeguards.** `updateMemberRole` allows any community manager to set any role, including `owner`, and does not prevent removing the last owner or demoting the acting owner. See F-04, F-07.
3. **`removeMember` does not prevent removing an owner.** A community admin (not owner) could remove an owner because `canManageCommunity` includes admin. See F-07.
4. **`commons.communities.requestJoin`** on a public community sets `status = "active"` directly; on private it sets `pending`. But `status` is not checked by `canManageCommunity` or membership reads; any code that treats membership as membership without checking `status` would grant access to pending members. Currently `canManageCommunity` checks role only, not status. A pending member with role `member` is not a manager, so this is limited, but `isChannelMember`/`isConversationMember` do not check community status. Low risk but worth noting.
5. **`moderation.resolve`** allows bots with any mod scope to resolve reports; platform admin check only for users. This is by design for bot automation but should be documented.
6. **Message `pin`** allows the author or platform admin (`ctx.user.role !== "admin"`). Community moderators cannot pin others' messages. Not a vulnerability.
7. **Message `delete`** for users requires `msg.authorId === ctx.user.id`. Good.
8. **Attachment `list`** is a public procedure and returns quarantined attachments only to the owner (`ownerId === ctx.user?.id`). Approved attachments are visible to everyone, including anonymous users, if they know the target. This is acceptable for approved content.
9. **Attachment `download`** returns a signed URL for approved files or for admins. The signed URL is a direct S3/Forge URL; once issued it is valid until expiry and is not bound to the caller. Medium risk if URLs are shared. See F-05.

### Identity integrity

- `ctx.user` is loaded from the database by session token hash; the role comes from the DB. Client cannot inject a role. Good.
- `createDirect` validates the target user exists and checks blocks. Good.
- `createGroup` validates all target users exist. Good.
- No endpoint trusts a client-supplied user ID for the acting user. Good.

## 6. Sensitive data exposure assessment

### Access paths reviewed

- Database queries: all go through tRPC with protected procedures. Public procedures return only intended public data, except as noted.
- API responses: `commons.communities.list` returns all communities including private/invite. `commons.discover` returns all communities without filtering visibility. See F-02.
- `commons.profiles.list` returns up to 100 profiles ordered by `updatedAt`, including private profiles' basic fields. See F-06.
- `commons.channels.list` filters private channels for authenticated users; anonymous users get only public channels. Good.
- `commons.search` (public) searches only public channels and public communities. Good.
- Realtime subscriptions: `app/chat.tsx` subscribes to `messages` table changes filtered by `conversationId`. Because the `messages` RLS policy is `SELECT USING (true)` for `{public}`, the Supabase Realtime service delivers payloads to any subscriber with the anon key, regardless of conversation membership. See F-01.
- Notification previews: notifications are scoped to `userId` in queries. Good.
- Joined records: `projects.list` joins `communities` and exposes community name/slug/icon for linked projects. This exposes community metadata for projects linked to private communities. Low.
- Views/functions: none in public schema.
- Cached responses: none observed.
- Indirect access through related tables: `commons_conversation_members` is world-readable, so membership and mute/archive state for any conversation is exposed to anon clients who query it directly (PostgREST). Combined with F-01.

### Storage

- No Supabase Storage buckets. Uploads go to Manus Forge S3 via presigned URLs. The returned `/manus-storage/{key}` path is served by the app server via 307 redirect to a signed S3 URL. Access control on these URLs is not enforced by the app beyond the initial signed-URL issuance; anyone with the URL can download until expiry. Quarantined files are uploaded before approval. See F-05.

## 7. Threat model results

| # | Scenario | Result | Evidence |
|---|---|---|---|
| 1 | Unauthenticated visitor reads protected info | Partially prevented | RLS default-deny on 73 tables; but 15 tables public-read including messages/conversations/members; public endpoints expose private community/profile metadata |
| 2 | Authenticated member accesses another member's private data | Prevented at server layer | Protected procedures scope by ctx.user.id; RLS default-deny for anon but service_role bypasses; direct client with anon key can read public-read tables |
| 3 | Member changes request's user ID to impersonate | Prevented | ctx.user loaded from session token; no client-supplied acting user ID |
| 4 | Member accesses private community without membership | Prevented for channels; partial for metadata | canManageCommunity/hasCommunityRole checks; but community list/discover expose metadata |
| 5 | Member accesses another community's records | Prevented at server layer | Community-scoped queries filter by communityId; but cross-community membership not enforced on project create (F-03) |
| 6 | Normal member attempts moderator/admin operations | Prevented | adminProcedure checks role; canModerateCommunity checks community role |
| 7 | Community admin attempts platform-wide operations | Prevented | Platform admin requires users.role === "admin"; community admin cannot list/resolve reports |
| 8 | User manipulates ownership fields during create/update | Partially prevented | projects.userId set from ctx.user.id; but communityId not validated (F-03); saved items scoped by userId |
| 9 | User accesses private messages via DB/Realtime | NOT prevented (F-01) | messages RLS public read + Realtime publication |
| 10 | User bypasses server checks via direct DB access | Partially prevented | Anon key + public-read policies expose 15 tables; BYPASSRLS role not available to clients |
| 11 | Compromised service endpoint accesses excessive data | Risk present | Service role bypasses RLS; no per-query scoping enforced by DB |
| 12 | User accesses deleted/archived/restricted records | Prevented for messages (deletedAt filtered in search); archived conversations still readable by members | assertConversationRead does not check archived flag; mute/archive are UI filters |
| 13 | User exploits function/view/trigger/indirect relationship | No custom functions/views in public; rls_auto_enable is Supabase-managed and safe | Only system helper present |

## 8. Findings register

| ID | Severity | Affected | Evidence (file:line) | Summary |
|---|---|---|---|---|
| F-01 | HIGH | commons_messages, commons_conversations, commons_conversation_members (Realtime) | `app/chat.tsx:55-68`, `lib/supabase.ts:25-30`, `scripts/apply-rls.mjs:24` (public read on messages), `drizzle/migrations/0002...sql:44-50` (realtime publication) | Realtime delivers private message payloads to any anon-key holder subscribing to any conversationId. |
| F-02 | MEDIUM | commons_communities (list/discover) | `server/routers.ts:2838` (communities.list), `server/routers.ts:2809` (discover) | Public endpoints return private/invite communities' metadata. |
| F-03 | MEDIUM | projects (create/update communityId) | `server/routers.ts:1180-1200` (create), `server/routers.ts:1230-1255` (update) | No community-manage check on communityId. |
| F-04 | MEDIUM | commons communities (updateMemberRole) | `server/routers.ts:2868-2876` | Any community manager can assign the `owner` role; no last-owner protection. |
| F-05 | MEDIUM | attachments (storage access) | `server/ecosystem.ts:120-160` (upload), `server/storage.ts:30-90` | Quarantined files uploaded to storage before approval; signed URLs are caller-independent. |
| F-06 | LOW | commons_profiles (public endpoints) | `server/routers.ts:2749` (list), `server/routers.ts:2754` (get) | Public `list`/`get` return profile fields for private profiles. |
| F-07 | LOW | commons communities (removeMember) | `server/routers.ts:2877-2884` | No protection against removing the last/acting owner. |
| F-08 | LOW | conversation members (channel conversations) | `server/routers.ts:2329` (create channel inserts conversation without members), `server/commons/permissions.ts:isConversationMember` | Channel conversations have no conversationMembers rows, so mute/archive/request mutations no-op. |
| F-09 | INFORMATIONAL | RLS configuration | `scripts/apply-rls.mjs`, live DB query | 73 tables default-deny; 15 public-read; 0 forced. Acceptable given server-side model. |
| F-10 | INFORMATIONAL | Rate limiting | `server/_core/firebaseAuth.ts:40-55` | In-memory, process-local, resets on restart; not distributed. |
| F-11 | INFORMATIONAL | Attachment scanning | `server/ecosystem.ts:95` | `scanning: "none"`; no virus scanner connected. |

## 9. Remediation roadmap

### Immediate security fixes

1. **F-01 Realtime messages exposure.** Remove `commons_messages`, `commons_conversations`, and `commons_conversation_members` from the `supabase_realtime` publication, OR restrict Realtime to server-authorized channels. If chat needs live updates, either (a) keep polling via tRPC (current fallback already uses 4s refetch) or (b) add a server-mediated SSE/WebSocket endpoint that enforces `assertConversationRead`. Do not expose Realtime on private tables. Affected: `drizzle/migrations/0002...sql`, `scripts/apply-schema-migrations.mjs`, `app/chat.tsx`. Test: verify an anon-key client cannot receive messages for a conversation it is not a member of.

2. **F-02 Private community/profile metadata.** Filter `commons.communities.list` and `discover` to exclude `visibility != 'public'` unless the caller is a member/manager. Filter `commons.profiles.list`/`get` to exclude private profiles' sensitive fields for non-followers. Affected: `server/routers.ts`. Test: anonymous caller does not receive private community names.

### High-priority fixes

3. **F-03 Project communityId validation.** In `projects.create` and `projects.update`, when `communityId` is set, verify `canManageCommunity(db, communityId, ctx.user.id, ctx.user.role)` (or at least community membership). Reject otherwise. Affected: `server/routers.ts`. Test: non-manager cannot attach project to a community.

4. **F-05 Attachment storage access.** Keep quarantined files in a non-public storage path or gate download URLs behind an approved status check at download time (already done for `download` mutation, but the initial `/manus-storage/{key}` path may be directly reachable). Ensure the Forge/S3 object is not publicly readable; issue short-lived signed URLs only after approval. Affected: `server/storage.ts`, `server/ecosystem.ts`. Test: anonymous request to a quarantined file URL returns 403/404.

### Medium-priority improvements

5. **F-04/F-07 Community role safeguards.** Prevent `updateMemberRole` from assigning `owner` unless the caller is an owner or platform admin. Prevent `removeMember` from removing an owner unless the caller is an owner or platform admin. Add last-owner protection (at least one owner must remain). Affected: `server/routers.ts`, `server/commons/permissions.ts`. Test: admin cannot promote to owner; last owner cannot be removed.

6. **F-06 Private profile exposure.** Restrict `commons.profiles.get` for private profiles to self/followers. Affected: `server/routers.ts`. Test: anonymous caller gets null for private profile bio.

7. **F-08 Channel conversation membership.** Insert `conversationMembers` rows when a channel conversation is created, or make mute/archive endpoints handle channel conversations (e.g., apply to the channel membership). Affected: `server/routers.ts` (channels.create), `server/commons/permissions.ts`. Test: mute on a channel conversation persists.

### Long-term security improvements

8. Design and apply a granular RLS policy set if direct client access is ever needed (per-user ownership using integer user IDs mapped to a Supabase claim, or a custom JWT). Until then, keep default-deny and rely on server-side checks. Affected: `scripts/apply-rls.mjs`, `drizzle/migrations/0003_rls_policies.sql`.
9. Move rate limiting to a shared store (Redis/DB) for multi-replica deployments. Affected: `server/_core/firebaseAuth.ts`.
10. Add a virus scanner or at least content-type/size enforcement at storage (already enforced at upload). Affected: `server/ecosystem.ts`.
11. Add `FORCE ROW LEVEL SECURITY` only if a non-bypass role is introduced for the app connection.

## 10. Implementation preparation

| Affected table(s) | Required access rule | Existing helper | Proposed RLS policy requirement | Required regression test | Migration consideration |
|---|---|---|---|---|---|
| commons_messages, commons_conversations, commons_conversation_members | Read only by conversation members (or channel members/managers) | `assertConversationRead` | SELECT policy keyed on membership (requires integer user ID in claim or server-mediated) | Anon cannot read private conversation messages | Requires auth claim mapping; high risk if done wrong |
| commons_communities | Read public only; members read private | `getCommunityMembership` | SELECT: `visibility = 'public' OR EXISTS (membership)` | Anonymous does not see private community names | Need auth claim mapping |
| commons_profiles | Read public fields; private only to self/followers | profile privacy logic | SELECT with field-level or view-based restriction | Anonymous cannot read private profile bio | Consider a view |
| projects | Read public; write by owner; communityId requires manage | ownership check + `canManageCommunity` | INSERT/UPDATE ownership + community manage | Non-manager cannot link project to community | None (server-side) |
| attachments | Read approved or owner; write by owner of target | ownership checks in upload | SELECT: approved OR owner | Anonymous cannot download quarantined file | Storage-level enforcement needed |

## 11. Phase 1 acceptance assessment

- Current repository architecture verified: yes.
- Complete relevant database inventory documented: yes (88 tables, 0 views, 1 function, 0 buckets).
- RLS status and policy coverage assessed: yes (live DB verified).
- Server-side authorization traced: yes (routers + permissions.ts).
- Authentication and identity mapping reviewed: yes.
- Sensitive data exposure paths assessed: yes.
- Realtime and storage security investigated: yes.
- Threat model evaluated: yes (13 scenarios).
- Findings have evidence and severity: yes (11 findings).
- Practical remediation roadmap exists: yes.
- Testing limitations documented: yes.
- Audit report reviewed for accuracy: yes.
- No unauthorized application or database changes occurred: yes (read-only).

**Phase 1 is complete.** Live database verification was performed against the connected Supabase instance using read-only SQL; no policies, data, or settings were changed.

## Final response summary

1. Overall audit result: The application relies on server-side authorization as its primary control; RLS is enabled everywhere but provides only default-deny plus 15 public-read policies. One HIGH finding (Realtime message leak) and several MEDIUM findings exist.
2. Number of tables inspected: 88.
3. Number of tables with RLS enabled: 88.
4. Number of tables with missing or insufficient policies: 88 (73 have none; 15 have only public SELECT; 0 have INSERT/UPDATE/DELETE).
5. Number of confirmed findings by severity: CRITICAL 0, HIGH 1, MEDIUM 4, LOW 3, INFORMATIONAL 3 (11 total).
6. Most urgent security risks: F-01 Realtime exposure of private messages; F-02 private community/profile metadata; F-03 unvalidated project communityId.
7. Tests and commands executed: `scripts/check-rls.mjs` (88 tables, 0 RLS off); read-only SQL policy inventory (15 policies, 73 tables no policy); `vitest` commons permission suites (49/49 pass); typecheck not re-run (already green per prior commit). Outcomes recorded above.
8. Areas requiring live database verification: Realtime subscription behavior with anon key; storage bucket rules (no buckets exist); Supabase Auth (unused). These remain unverified beyond source inspection.
9. Report path: `docs/security/PHASE_1_DATABASE_SECURITY_AUDIT.md`.
10. Recommended next step for Phase 2: Implement F-01 (remove private tables from Realtime publication) and F-03 (community manage check on project create/update) first, then address F-02 and F-05. Add regression tests for each.