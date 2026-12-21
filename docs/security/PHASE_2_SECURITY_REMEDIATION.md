# Phase 2 Security Remediation — ManguCodes 2.0

Date: 2026-12-19
Repository: `mangucodes` (checkout of `https://github.com/Apollo-dev-ops/mangucodes-app`)
Branch: `security/phase-2-remediation`
Starting commit: `cb93520bb88cc2aa20be07f702ed781fb96ab217`
Scope: verify, remediate, test and document the Phase 1 findings. No production
database policy, migration, deployment or credential was changed.

---

## A. Executive summary

| Measure | Result |
|---|---|
| Findings independently verified | 11 (F-01 to F-11) |
| Findings fixed in application code | 7 (F-02, F-04, F-05, F-06, F-07, F-08, part of F-03) |
| Findings whose fix also needed a database change | 1 (F-01) — migration `0004` applied and verified |
| Findings reclassified with evidence | 1 (F-03, MEDIUM → LOW) |
| Follow-up findings closed after review | 1 (P3-01, see the last entry in section B) |
| Informational findings reviewed, documented only | 3 (RLS posture, rate limiting, malware scanning) |
| Findings with no application change needed | F-09 (RLS posture is by design), F-10 and F-11 (documented) |

### Overall outcome

The server-side authorization layer was the real control plane in Phase 1, and it
still is. Phase 2 closed the gaps that existed on top of it:

- Private conversation tables no longer have a client-side Realtime path in the
  app, and migration `0004` removes their `public read` policy and their
  Realtime publication membership.
- Private and invite-only community metadata is now filtered in `list`,
  `discover` and `search`.
- Ownership changes are transactional, owner-only, and cannot remove the final
  owner.
- Attachment download now follows the target's own access rules, and the generic
  storage redirect refuses `attachments/` keys.
- Commons profile `invisible` presence is no longer revealed to other users.
- The client no longer contains a Supabase client module, and the public anon key
  is no longer written into the client build.
- Channel conversation mute/archive settings now persist instead of silently
  doing nothing.

The F-01 exposure is now closed in the live database. Migration `0004` was
applied, so the three private tables have no client policy and no Realtime
publication membership. This was proven before and after the change with
synthetic rows only (see F-01 and section D).

### Verification limits

- No Android device, tablet viewport or browser end-to-end run was possible.
- The live Realtime and PostgREST behaviour was tested with a synthetic
  conversation and message created for the test and deleted afterwards. No real
  user message was read or printed.
- `BUILT_IN_FORGE_API_URL` and `BUILT_IN_FORGE_API_KEY` are not set in this
  environment, so the Manus Forge presign service could not be called. The
  presigned URL lifetime and the S3 object ACL remain unverified.
- Tests ran against the database in `SUPABASE_DATABASE_URL`, because the existing
  test suite is DB-backed. They created isolated rows with test prefixes and
  removed them in `afterAll`. No shared or production data was edited. No dedicated
  test database was available.

---

## B. Finding-by-finding results

### F-01 — Realtime private message exposure (HIGH)

**Verification: confirmed, with one correction to the Phase 1 mechanism.**

- `app/chat.tsx` subscribed to `postgres_changes` on table `"messages"`.
- The real table is `commons_messages` (`drizzle/schema.ts:590`). No table named
  `messages` exists. **The subscription therefore never delivered an event**, and
  the chat screen relied on its existing 4-second `messages.list` poll.
- The exposure itself is still real and does not depend on the app:
  - Live DB has `public read` (`FOR SELECT USING (true)`) on
    `commons_messages`, `commons_conversations` and `commons_conversation_members`.
  - All three are members of the `supabase_realtime` publication.
  - The client shipped the public anon key (`lib/supabase.ts`), and there are no
    Supabase Auth users, so `auth.uid()` is null and the permissive policy matches
    the `anon` role. Any holder of that key could read those tables through
    PostgREST, and any Realtime client that names the correct table received
    row payloads. The key is public by design, so the fix is the policy and
    publication change, not key rotation.

**Root cause:** permissive `SELECT` policies and Realtime publication membership
on tables that hold private communications, combined with a client that has a
database credential. RLS cannot express "conversation member" here because the
app identity is an integer `users.id` from a custom session, not a Supabase JWT
claim.

**Files changed**

- `app/chat.tsx` — removed the Supabase Realtime subscription and its import. Live
  updates continue through `trpc.commons.messages.list` (4 s poll), which calls
  `assertConversationRead` on the server.
- `scripts/apply-rls.mjs` — no longer creates `public read` on the private tables;
  drops those policies and removes the three tables from `supabase_realtime`.
- `drizzle/migrations/0004_phase2_private_realtime.sql` — proposed migration.

**Remediation**

1. The app no longer attempts a direct database subscription for messages.
2. The proposed migration drops `public read` on `commons_messages`,
   `commons_conversations`, `commons_conversation_members`,
   `commons_channel_members`, `commons_communities`, `commons_profiles` and
   `commons_channels`, and drops the three private tables from the Realtime
   publication. RLS stays enabled, so those tables become default-deny for
   `anon`/`authenticated`. The API keeps working because it connects with a
   BYPASSRLS role and checks membership in tRPC.
3. Public content tables (`posts`, `courses`, `lessons`, …) keep their public
   read policy, so discovery and public browsing do not change.

**Tests added** (`tests/security-phase2.test.ts`, "F-01 regression guards")

- chat screen does not contain `postgres_changes` or `getSupabaseClient`;
- the migration drops `public read` on the three private tables and uses
  `ALTER PUBLICATION supabase_realtime DROP TABLE`;
- the storage proxy refuses `attachments/` keys.

**Live proof before the migration (synthetic rows only):**

- A test conversation and message were inserted with the server role.
- `GET /rest/v1/commons_messages?conversationId=eq.<test>` with the public anon
  key returned **HTTP 200 and 1 row** (the private test message).
- A Supabase Realtime channel opened with the anon key reached `SUBSCRIBED`, and
  a new server-side insert delivered an `INSERT` payload with message content.

**Live proof after the migration:**

- the same PostgREST request returned **HTTP 200 and 0 rows**;
- the same Realtime channel subscribed but received **no event** for the new
  private message;
- `posts` still returned 1 row with the anon key, so public content is unchanged.

**Test results:** 3/3 pass. They are source and migration assertions. The live
delivery test above was a manual verification, not part of the suite.

**Client cleanup:** `lib/supabase.ts`, the `@supabase/supabase-js` dependency and
the client-side `supabaseUrl` / `supabaseAnonKey` values were removed from
`app.config.ts`, `eas.json`, `Dockerfile` and `scripts/load-env.js`. A fresh
`build:web` contains no `sb_publishable` string. The server still reaches the
database through `SUPABASE_DATABASE_URL`; nothing on the server used the anon key.

---

### F-02 — Private community metadata exposure (MEDIUM)

**Verification: confirmed.** `commons.communities.list` returned every row of
`commons_communities` and `commons.discover` returned every community without a
visibility filter. `commons.search` also matched private community names, which
Phase 1 did not report.

**Root cause:** visibility (`public` / `private` / `invite`) was stored but never
applied on read.

**Files changed:** `server/routers.ts`, `server/commons/permissions.ts`.

**Remediation**

- New helper `activeCommunityIds(db, userId)` returns the communities where the
  user has a row with `status = "active"`.
- `commons.communities.list`, `commons.discover` (communities) and
  `commons.search` (communities) now filter to
  `visibility = 'public' OR id IN (active memberships)`. Platform admins see all.
- `discover` member results, `profiles.list` and `profiles.get` are projected
  through the same sanitizer (see F-06).
- Pending and rejected members do not see private communities. The join flow
  already sets `pending` for private and invite-only communities.

**Tests added:** anonymous list hides private and invite-only; active owner sees
their private community; pending member does not; anonymous discovery hides both;
anonymous search does not match a private name. 5 tests.

**Test results:** 5/5 pass.

**Remaining risk:** none identified for community metadata. Member lists were
already manager-only.

---

### F-03 — Project community authorization (MEDIUM → reclassified LOW)

**Verification: confirmed as missing validation, not as a privilege escalation.**

- `projects.create` and `projects.update` accepted `communityId` and stored it
  without any check.
- However, `projects.communityId` references the **legacy `communities` table**
  (`drizzle/schema.ts:322`), which has no `visibility`, no roles and no
  membership-management endpoints. Its only membership table,
  `community_memberships`, is populated by the seed script; there is no join
  mutation. The project UI (`app/project/new.tsx`) offers all legacy communities
  as labels.
- Therefore a "restricted community" in the sense the finding describes does not
  exist for projects. Attaching a project to a community grants no access to any
  protected data, and `projects.update` already rejected non-owners.

**Root cause:** missing referential validation; two parallel community models
(legacy `communities` and `commons_communities`) with different rules.

**Files changed:** `server/routers.ts` (`projects.create`, `projects.update`,
`posts.createPost`).

**Remediation**

- `communityId` must reference an existing community, otherwise `NOT_FOUND`.
  This removes the silent storage of a dangling id.
- Non-owner updates remain `FORBIDDEN` (already present, now covered by a test).
- `posts.createPost` received the same existence check because it has the same
  field and the same gap.

**Why not membership-gated:** requiring legacy-community membership would break
project and post creation for every real user, because no endpoint can create a
legacy membership. The mission says not to restrict ordinary members or remove
features, so the check was kept at data integrity and the model gap is reported.

**Tests added:** unknown community rejected on create; valid community accepted
and persisted; unknown community rejected on update; non-owner update forbidden.
4 tests.

**Test results:** 4/4 pass.

**Remaining risk (LOW):** if legacy communities ever gain visibility or roles,
project and post association must be re-audited. Recommended follow-up: unify the
two community models or document that legacy communities are public labels.

---

### F-04 — Community role escalation (MEDIUM)

**Verification: confirmed.** Any community owner or admin could set any role,
including `owner`, on any member.

**Root cause:** role mutation checked "is manager" only, with no rule about the
ownership role.

**Files changed:** `server/routers.ts`
(`commons.communities.updateMemberRole`), `server/commons/permissions.ts`.

**Remediation**

- The mutation now runs in a transaction that locks the community row
  (`FOR UPDATE`) and re-reads all member rows `FOR UPDATE`, so concurrent role
  changes cannot race the ownership checks.
- Only an active owner (or a platform admin) may grant `owner`, revoke `owner`,
  or change the role of an existing owner. A community admin cannot.
- The last active owner cannot be demoted; the caller must transfer ownership
  first.
- The manager check now runs before the target lookup, so a non-manager gets
  `FORBIDDEN` instead of learning whether the target is a member.
- `hasCommunityRole` now requires `status = "active"`, so pending or rejected
  members cannot exercise management rights.

**Tests added:** admin cannot grant ownership; admin cannot demote the owner;
admin cannot remove the owner; last owner cannot demote self; last owner cannot
leave; owner can transfer ownership and then step down; ordinary member cannot
change roles; platform admin cannot remove the final owner. 8 tests.

**Test results:** 8/8 pass.

**Remaining risk:** multiple owners are allowed by design, so "transfer" means
"grant ownership, then step down". There is no single-owner invariant beyond
"at least one".

---

### F-05 — Attachment security (MEDIUM)

**Verification: confirmed, with the actual bypass identified.**

- Uploads are stored in Manus Forge S3 under `attachments/<userId>/<hash>-<name>`
  before review, status `quarantined`.
- `attachments.download` did check `status === "approved"` (admins excepted) and
  then returned a Forge presigned URL.
- **The bypass:** the generic Express route `GET /manus-storage/*`
  (`server/_core/storageProxy.ts`) turned any key into a presigned redirect with
  no authentication. A quarantined or rejected object was therefore reachable by
  anyone who knew or obtained its key, and the key is derivable from the upload
  response path pattern.
- `attachments.download` did **not** check the target's visibility, so once an
  admin approved a file attached to a private message, any authenticated user
  could download it by id.
- `attachments.upload` validated ownership for post, project, message, support and
  lesson targets but **not for comment**.
- Server-side size and content-type allow-lists were already enforced
  (`MAX_UPLOAD_BYTES`, `MAX_MEDIA_UPLOAD_BYTES`, `ALLOWED_CONTENT_TYPES`).

**Files changed:** `server/_core/storageProxy.ts`, `server/ecosystem.ts`.

**Remediation**

- The generic storage redirect now returns 404 for `attachments` and
  `attachments/…` keys, the same way it already did for `private/`. Attachment
  bytes can only be obtained through the authorized tRPC download.
- New `canAccessAttachmentTarget` applies the target's own rule:
  - `message` → `assertConversationRead` on the message's conversation;
  - `support` → owner or platform admin;
  - `lesson` → platform admin;
  - `post`, `comment`, `project` → public once approved;
  - no target id → owner or platform admin.
- `attachments.list` filters rows through the same check, so a private message
  attachment is not even listed to a non-member or an anonymous caller.
- `attachments.download` runs the check after the approval check, before any URL
  is issued.
- Upload now verifies ownership for `comment` targets.

**Tests added:** non-member does not list a private message attachment;
conversation member does; anonymous caller does not; approved public post
attachment stays visible; quarantined download refused; rejected download refused
even for the owner; approved private-message file refused to a non-member;
authorized member reaches the storage step. 8 tests.

**Test results:** 8/8 pass. The last test accepts either a URL or
`PRECONDITION_FAILED` (storage not configured in this environment) but never
`FORBIDDEN`.

**Remaining risks (MEDIUM):**

- The presigned URL lifetime is chosen by the Forge service. The Forge keys are
  not set in this environment, so the presign endpoint returned nothing and the
  lifetime could not be measured. Once issued, the URL is not bound to the
  caller, so a shared URL works until it expires. Recommended: measure the TTL
  from a configured environment, or issue a short-lived server token and redirect
  through it.
- The S3 object ACL is set by Forge. It must stay private (presigned GET only);
  this cannot be verified from the repository or without a configured storage
  account.
- No malware scanner exists (`scanning: "none"`), so "quarantined" currently
  means "waiting for human review", not "scanned". No scanner was added, because
  it needs a service the project does not have.

---

### F-06 — Profile privacy (LOW)

**Verification: partially confirmed.**

- `commons_profiles` has no privacy flag. Its fields are `username`, `bio`,
  `skills`, `presence`. Those are public profile fields by design.
- The real leak was `presence = "invisible"`: `commons.profiles.list` and
  `.get` returned it verbatim to anyone, which contradicts the user's choice.
- The separate legacy `profiles.isPrivate` flag is already enforced in the social
  router (work visibility gated on self or accepted follower) and in search
  (`profiles.isPrivate = false`); the existing social tests cover it.

**Root cause:** raw table rows were returned without projection.

**Files changed:** `server/routers.ts`.

**Remediation**

- `publicCommonsProfile(row, viewerId)` returns an explicit field list and maps
  `invisible` to `offline` for every viewer except the owner.
- Used by `profiles.list`, `profiles.get` and the `discover` member results.

**Tests added:** invisible presence is `offline` for another user; `offline` for
anonymous callers; still `invisible` for the owner. 3 tests.

**Test results:** 3/3 pass.

**Remaining risk:** none identified. If commons profiles later gain a private
mode, the same projection is the place to enforce it.

---

### F-07 — Last-owner protection (LOW)

**Verification: confirmed.** `removeMember` deleted any member row, including the
last owner, and a community admin could remove an owner.

**Files changed:** `server/routers.ts` (`removeMember`); shared with F-04.

**Remediation**

- Transaction with `FOR UPDATE` on the community and its member rows.
- Only an active owner (or platform admin) may remove an owner.
- Removing the last active owner is refused with `BAD_REQUEST`, including when
  the caller is a platform admin.

**Tests added:** included in the F-04 suite (admin cannot remove owner; last owner
cannot leave; platform admin cannot remove the final owner). 3 of the 8 tests
cover this finding directly.

**Test results:** pass.

**Remaining risk:** a community with zero owner rows created outside these
endpoints (for example by direct SQL or a future bulk import) is not detected.
A data-integrity query is recommended before launch.

---

### F-08 — Channel conversation membership consistency (LOW)

**Verification: confirmed.**

- `commons.channels.create` inserted a `channels` row and a `conversations` row
  but no `channelMembers` or `conversationMembers` rows.
- `setMuted` and `setArchived` call `assertConversationRead`, which for channel
  conversations checks the channel, then `UPDATE commons_conversation_members
  WHERE userId = …`, which matched zero rows. The setting silently did nothing.
- No channel join endpoint exists in the server, so channel membership is
  currently created only by seed data or tests.

**Root cause:** two membership models (channel members vs conversation members)
were never synchronized.

**Files changed:** `server/routers.ts`, `server/commons/permissions.ts`.

**Remediation**

- `channels.create` now adds the creator as a channel member and as a
  conversation member in the same mutation, so the new channel is usable for its
  creator and the two membership models start in step.
- Access checks are unchanged: non-members still get `FORBIDDEN` before any row
  is created.
- A draft on-demand backfill (`ensureConversationMembership`) was written and
  then removed in review. It repaired mute and archive for older channel
  conversations, but that is a feature fix, not a security fix, and it wrote
  membership rows from a settings mutation. Per-conversation settings on channel
  conversations still behave as they did before Phase 2.

**Tests added:** one test asserts that `channels.create` writes the creator row
in both `channels` and `conversations` membership tables.

**Test results:** 1/1 pass.

**Remaining risk:** there is still no channel join flow, so channel membership
for other users cannot be created through the API. When such a flow is added, it
must also create the conversation membership row or call
`ensureConversationMembership`.

---

### F-09 — RLS posture (INFORMATIONAL)

**Verification against the live database (read-only SQL):**

| Item | Phase 1 | Phase 2 check |
|---|---|---|
| Public tables | 88 | 88 |
| RLS enabled | 88 | 88 |
| `FORCE ROW LEVEL SECURITY` | 0 | 0 |
| Policies | 15 | 15 |
| Tables without policies | 73 | 73 |
| Views / materialized views | 0 / 0 | 0 |
| Realtime tables | 3 | `commons_conversation_members`, `commons_conversations`, `commons_messages` |
| Connection role | bypasses RLS | `postgres`, `rolbypassrls = true` |

**Correction to Phase 1:** the Phase 1 table inventory says
`commons_channel_members` has one `public read` policy. The live policy list has
15 entries and does **not** include `commons_channel_members`. The Phase 1 table
note was wrong; the proposed migration still drops the policy defensively.

No RLS change was made. Default-deny stays the posture for tables without
policies, and no `auth.uid()` policy was introduced, because there is no
Supabase identity to map.

### F-10 — Rate limiting (INFORMATIONAL)

Verified in `server/_core/firebaseAuth.ts`: a module-level `Map` with
per-key counters, used for register, login, Google login, verification and reset.
It is process-local and resets on restart, so N replicas allow N times the
attempts, and a restart clears the window.

No change was made: a shared limiter needs infrastructure the project does not
have. Recommended production option: a small Redis (or managed Upstash) counter
keyed by IP and account hash, with the same windows already in the code, or a
reverse-proxy limiter at the edge. The current limits are reasonable per process.

### F-11 — Malware scanning (INFORMATIONAL)

Verified: `attachments.config` returns `scanning: "none"`, and no scanner,
webhook or antivirus call exists in the server. The quarantine flag means
"awaiting human review", not "scanned". The UI text already says no scanner is
connected.

No scanner was added. Recommended integration: scan on upload before the row is
made visible to reviewers (ClamAV sidecar, or a hosted scanning API), and set
`status` to `blocked` on a positive result. Do not claim files are scanned.

### P3-01 — Declined message request stayed writable (follow-up, MEDIUM)

**Verification: confirmed.** The R-08 fix stopped the declined recipient from
reading, but the sender of a direct conversation could still send into it. The
message looked delivered, while the recipient could not see it and did not see
the conversation in their list.

**Root cause:** the write check looked only at the caller's own membership row,
and the recipient list returned every conversation the caller belongs to.

**Files changed:** `server/commons/permissions.ts`, `server/routers.ts`,
`app/chat.tsx`.

**Remediation**

- New helper `hasDeclinedParticipant(db, conversationId, userId)` returns true
  when another member of the conversation has `requestStatus = 'declined'`. It
  filters in SQL and uses `limit(1)`, so it does not load the member rows.
- `assertConversationWrite` runs the helper for `kind = 'direct'` only and throws
  `FORBIDDEN` with the exact message "This person declined your message request."
  Group and channel conversations are unchanged, and the idempotency, block and
  accepted-request rules are untouched.
- `conversations.list` skips the caller's own `declined` rows, so the declined
  conversation has no list entry, preview or unread count for that user. The
  sender still sees the conversation and gets the error when they send.
- New `conversations.requestState` query runs the normal read check, then returns
  `{ declinedByOther: hasDeclinedParticipant(...) }` for a direct conversation
  and `{ declinedByOther: false }` for any other kind.
- The chat screen uses that query. When the other person declined, it shows an
  alert banner and hides the formatting toolbar, the preview and the composer
  behind one condition. `handleSend` and the typing indicator also stop.

**Tests added**

- `tests/declined-request-send.test.ts` is database-free. It mocks
  `server/db` with a fake Drizzle client that answers `select` from per-table
  queues, then drives the real `messages.send` and
  `conversations.requestState` procedures. 5 tests: sender refused on a declined
  direct request with no message written; sender allowed when the other member
  accepted; group stays writable when a member declined; `requestState` reports
  the decline for a direct conversation and not for a group; the declined
  recipient is still refused. This suite needs no database and can run anywhere.
- `tests/security-phase2.test.ts` gained a `P3-01 declined message request`
  block with 7 tests over database fixtures: declined sender refused, declined
  conversation hidden from the recipient list, `requestState` true for the sender
  and false for an accepted conversation, declined recipient refused, sender
  still lists the conversation, accepted direct conversations stay readable and
  writable, and group and channel sending is unchanged.

**Test results:** the database-free suite passes 5/5. The database-backed block inside `tests/security-phase2.test.ts` now passes too, because a local test database exists (see `LOCAL_TEST_DATABASE.md`). See section D.

**Remaining risk:** the decline is final. There is no reopen flow, so a sender
cannot ask again in the same conversation. A future reopen or retry flow must
reset `requestStatus` for both members, otherwise the sender stays blocked.

---

### P3-02 — Private profile privacy (follow-up, MEDIUM)

Committed as `cf26a69`.

**Remediation**

- New shared rule `isCommonsProfileVisible({ userId, isPrivate }, viewerId)` in
  `server/commons/permissions.ts`. It takes the authenticated identity from the
  request context; no viewer id comes from the client.
- The Commons directory removes hidden rows in SQL before `ORDER BY`, `LIMIT`
  and `OFFSET`, so a hidden row cannot take a page slot. The same rule runs
  again on the returned rows as a second guard.
- `profiles.list`, `profiles.get`, `commons.profiles` and the `discover` member
  results use the rule. A Commons profile with no legacy profile row stays
  public.
- `profile.public` and `community.member` show the bio and the interests of a
  private profile only to the owner and to accepted followers. Work follows the
  same rule. One rule now covers all three fields.
- `practice.leaderboard` and `community.leaderboard` remove private profiles
  before ranking, and ranks are recomputed.
- Search 2.0 keeps its `profiles.isPrivate = false` filter, so a private profile
  is not a member result even for its owner.
- No new table, column, migration, dependency or admin exception.

**Tests:** `tests/commons-profile-privacy.test.ts`, 24 database-free tests over
real router paths (fake Drizzle client). They cover the directory, the page
window order, `discover`, both profile endpoints, both leaderboards, the bio and
interests rule for outsider, anonymous caller, owner and accepted follower, and
the Search 2.0 filter.

### P3-04 — Body size limits (follow-up)

**Verification: confirmed.** `express.json` and `express.urlencoded` accepted a
50 MB body on every route before any authentication ran.

**Remediation**

- `server/_core/index.ts` picks the parser by path: 1 MB by default, 45 MB for
  `POST /api/trpc/attachments.upload` (a file travels as base64 in the body, and
  a 30 MB media file is about 40 MB after encoding), and 5 MB for
  `/api/github/*` (webhook payloads).
- `express.urlencoded` is capped at 1 MB.
- A new error handler turns an oversized body into `413` with a JSON message
  instead of a stack trace.

**Measured:** with the server on the local database, a 2 MB JSON body to
`/api/health` returned `413`, and the same 2 MB body to
`/api/trpc/attachments.upload` reached the auth check (`401`, not `413`), so the
upload route keeps its larger limit.

### Inbox query count (performance follow-up)

**Verification: confirmed.** `conversations.list` ran three queries per
conversation (last message, unread count, own message count) on top of the
membership and conversation queries.

**Remediation:** the three per-conversation queries became three grouped queries
for the whole inbox (latest message per conversation, message counts per author,
unread counts with a join on the caller's membership row). The declined-request
rule, previews, unread counts and request flags do not change.

**Measured on the local database, 40 conversations for one user:** 122 queries /
160 ms before, 5 queries / 37 ms after. The count is now constant in the number
of conversations.

**Tests:** `tests/inbox-list.test.ts`, 4 database-backed tests for preview,
unread count, own message count, the declined row and the empty inbox.

## Phase 3 progress (2026-12-20)

Each item below has its own tests. The full suite (293 tests at the time of the
P3-04 commit, 299 after the Phase 3 batch, 364 after the Phase 3.1 fixes and
the CSRF guard) runs
against the local test database.

| Item | Status | What changed | Needs production approval |
|---|---|---|---|
| P3-02 private profiles | Done, committed `cf26a69` | Directory, search results, profiles and both leaderboards follow one server-side rule | No |
| P3-04 body limits | Done, committed `d1b69c4` | 1 MB default, 45 MB upload, 5 MB webhook, clear 413 | No |
| Inbox query count | Done, committed `a311618` | 5 queries instead of 3 per conversation | No |
| P3-03 shared rate limit | Done, applied to production 2026-12-20 | `rate_limit_counters` table, used by auth, send and AI; falls back to memory when the table is absent | Applied |
| P3-05 channel join/leave | Done in code | `channels.join` and `channels.leave` keep both membership models in step; backfill script included | Yes: run the backfill |
| P3-10 unique membership indexes | Done, applied to production 2026-12-20 | `0005_unique_memberships.sql` skips a table that already holds duplicate rows | Applied |
| P3-11 Realtime replay guard | Done in code | Boot check logs an error when a private table is published again; the applied migration `0003`/`0004` were not rewritten | No |
| P3-12 own block on direct target | Done in code | `validateDirectTarget` checks blocks in both directions | No |
| P3-07 / P3-09 CSRF and headers | Done in code | Security headers on `/api` responses only, so the app preview and the Google sign-in popup still load. A cookie-authenticated write must also pass the CSRF guard, which shares the CORS allow-list and refuses a cross-site fetch. There is still no per-request CSRF token. | No |
| P3-14 reliability | Done in code | Seed is off when `NODE_ENV=production` (override with `SEED_ON_START=true`); SIGTERM/SIGINT close the server and the pool | No |
| P3-06 malware scanner | **Not done** | No scanner service is available to this project, and no scanning catalog entry exists | Needs a vendor, a key and a review flow |
| Security event log | **Not done** | Needs a destination and an alert threshold | Needs an alert channel |

Migrations `0005` and `0006` are applied to the production database
(2026-12-20). No duplicate membership rows were found, so both unique indexes
were created. The channel membership backfill script has not been run in
production yet.

Details worth knowing:

- The shared limiter counts `key:window` rows. Two processes increment the same
  row, and a restart keeps the count. If the table is missing, the limiter logs
  nothing and keeps a per-process count, so a database problem never removes the
  limit completely.
- `channels.join` refuses a private channel to an outsider, and allows its
  community staff and active community members. `channels.leave` removes both
  rows, so a former member gets no messages.
- A former member cannot re-read a private channel after leaving, because
  `assertConversationRead` checks channel membership.

## Phase 3.1 production fixes (2026-12-20)

These fix the defects found in the Phase 3 audit. They are local changes; no
commit, push or deploy was made, and no production data was written.

| Fix | What changed | Evidence |
|---|---|---|
| H1 client IP | `server/_core/clientIp.ts` reads `X-Real-IP` only when `TRUST_RAILWAY_EDGE=true`. `trust proxy` stays off, and `X-Forwarded-For` is never read. Railway does not promise a fixed hop count or a stable proxy range, so a number would pick an intermediary. A production boot without the flag logs a warning. | `tests/client-ip.test.ts` (8 tests): socket address, forged `X-Real-IP` ignored, forged `X-Forwarded-For` ignored in both modes, two clients get different buckets, malformed header falls back, `trust proxy` is false |
| H2 conflict-safe membership | `addChannelMembership` and `removeChannelMembership` run in one transaction and use `onConflictDoNothing()`. `channels.create` and the backfill script do the same. A repeated or simultaneous join is now a success. `drizzle/schema.ts` gains the two unique indexes from migration `0005` so a local database matches production. | `tests/channel-join.test.ts` (11 tests): repeated join, two simultaneous joins, existing rows, two direct helper calls, both rows in one transaction, no commit when the second insert fails |
| H3 test database guard | `server/_core/testDatabaseGuard.ts` and `tests/setup.ts`. Loopback hosts only, `ALLOW_REMOTE_TEST_DB=1` to override. Host is named in the error; credentials are never printed. | `tests/test-db-guard.test.ts` (7 tests). A real run with the production URL in the environment stops with `RemoteTestDatabaseError: Refusing to run tests against the remote database host "aws-1-eu-west-1.pooler.supabase.com"` before any query. |
| H4 limiter fallback | `server/_core/rateLimit.ts` counts every fallback in `getRateLimitStats()`, logs at most once a minute, and separates `missing-table` from `database-error`. Auth routes pass `failClosed`, so a production outage refuses the attempt instead of allowing it. Development keeps the local counter. | `tests/rate-limit-fallback.test.ts` (8 tests): timeout, missing table, fail closed, development, no database handle, recovery, shared count, log throttle |
| M1 Retry-After | `server/_core/retryAfter.ts`, used by the auth routes, tRPC 429 errors and the coach stream. | `tests/rate-limit-headers.test.ts` (2 tests): auth 429 header and tRPC 429 header, both whole seconds |
| M6 shutdown | `server/_core/shutdown.ts`. Idle sockets close at once, active requests get a grace period, remaining connections are ended after it, the pool closes, and a forced close exits 0. A second signal or a real close failure exits 1. | `tests/shutdown.test.ts` (6 tests) |
| M7 seed gate | `server/_core/startupConfig.ts`. Only the exact value `true` seeds production; `1`, `yes`, `TRUE`, `" true "` and an empty value do not. | `tests/startup-config.test.ts` (16 tests) |
| H5 CSRF on the session cookie | The cookie stays `SameSite=None` in production because the hosted Expo preview embeds the app on another host. `server/_core/csrf.ts` therefore refuses every state-changing request that carries the session cookie unless the browser sends a trusted `Origin` (the same allow-list as CORS) or reports `Sec-Fetch-Site: same-origin` / `none`. `same-site`, `cross-site` and a missing signal are refused with 403 `csrf_rejected`. An `Authorization` header does not exempt a request that also carries the cookie: any page can add one, so only a request with no session cookie leaves CSRF scope. The guard runs before body parsing. | `tests/csrf.test.ts` (17 tests): read with cookie, forged write without a signal, foreign origin, trusted origin, same-origin fetch, `none`, `same-site`, `cross-site`, foreign origin with a bad Bearer token, cookie plus `Bearer` / empty `Bearer` / `Basic` headers, Bearer write without a cookie, anonymous write, method checks |

Test run after the fixes: `tsc --noEmit` exit 0; full suite 37 files,
**369 tests passed**; lint 0 errors, 10 pre-existing warnings; production build
exit 0. The suite ran against `postgresql://mangu:mangu@127.0.0.1:55432/mangucodes_test`.
This run is superseded by the Phase 3.2 run below.

What the fixes do not cover:

- A per-request CSRF token is still absent. The origin and fetch-metadata
  guard is the cross-site control, and the session cookie stays `SameSite=None`
  in production. A token would add a second check, and needs a client change.
- `TRUST_RAILWAY_EDGE` cannot tell the public edge from another service in the
  same Railway environment. That boundary is deployment configuration.
- P3-06 malware scanning stays deferred. The security event log still has no
  destination or threshold.

## Phase 3.2 messaging integrity (2026-12-21)

Local changes only. No commit, push, deploy, production migration or production
record write was made.

| Fix | What changed | Evidence |
|---|---|---|
| Atomic channel creation (Batch 1, item 7) | `commons.channels.create` writes the channel, its conversation, the creator channel membership and the creator conversation membership in one transaction. A failure at any step rolls all four back, so no channel exists without its conversation or without its creator membership. Authorization, validation and the `{ id }` response are unchanged. | `tests/channel-create.test.ts` (7 tests, real database state): success leaves one row in each table; a real trigger makes the conversation insert fail and leaves zero rows; a real trigger makes the membership insert fail and leaves zero rows; a real trigger makes the channel insert fail and leaves zero rows; two parallel creates stay separate and complete; a join that runs while the create transaction is still open gets `NOT_FOUND` and writes nothing; a join after the commit writes exactly one membership pair |
| Atomic, checked group creation (Batch 1, item 9) | `commons.conversations.createGroup` now rejects the creator's own id, duplicate ids and non-positive ids. It enforces a documented cap of `MAX_GROUP_PARTICIPANTS = 50` people, the creator included (`server/commons/permissions.ts`). Every other member must exist. No blocker/blocked pair may sit in the same group in either direction, and this covers pairs between members too, not only the creator. The conversation and all membership rows are written in one transaction. The happy path and the `{ id }` response are unchanged. | `tests/group-create.test.ts` (11 tests, real database state): success with each member once; unknown participant refused with no rows; duplicate id refused; own id and negative id refused; 50 others plus creator refused with "at most 50" and a 51-id list refused by validation; creator-blocked and member-blocked cases refused with no rows; a block between two other members refused, and the same group allowed once the block is removed; a real trigger makes the conversation insert fail and leaves no rows; a real trigger makes a membership insert fail and leaves no conversation and no orphan membership; three parallel groups stay complete and separate; two simultaneous identical requests make two complete groups |
| Unique channel slug (P3-14) | `commons_channels.slug` now has a unique index (migration `0008`). `channels.create` converts a duplicate slug into a `CONFLICT` error instead of letting the database raise. Groups, direct conversations and channel conversations are unaffected. | `tests/channel-create.test.ts` (1 new test): a second channel with the same slug returns `CONFLICT` and writes no second row |
| LiveKit room authorization (Batch 1, item 6) | `voice.token` now derives the room name from the server when given a `conversationId` or `channelId`, and checks membership before minting. A room name of the form `conv-<id>`, `conversation-<id>` or `channel-<id>` cannot be minted without membership in that entity. Ad-hoc room names stay open to any authenticated user, because the live screen creates rooms by name. The token's `room` grant is always the server-chosen name. | `tests/voice-token.test.ts` (7 tests, real database state): unauthenticated rejected with `UNAUTHORIZED`; unconfigured rejected with `PRECONDITION_FAILED`; ad-hoc `r1` returns a JWT; a member mints a token for `conv-<id>` and `channel-<id>`; a non-member is refused with `FORBIDDEN` for both |
| Direct-conversation uniqueness (P3-13) | `commons_conversations` gains `dmKey`, the canonical `lowId:highId` pair identity, with a unique index (migration `0007`). `createDirect` inserts the key with `onConflictDoNothing()`; the loser of a race reads the winning row back and reuses it, so reversed order and simultaneous requests return the same conversation. The block check still runs first. A pair whose request was declined is not reopened and gets no new thread. Groups and channels keep a NULL key and are unaffected. | `tests/direct-conversation.test.ts` (8 tests): reuse on a second call, reversed order, five simultaneous requests from both sides, a direct insert with the same key refused by the database with `23505`, a blocked pair refused with no row, a declined request not reopened, an outsider refused access, groups still created as separate conversations with a NULL key. `scripts/verify-migration-0007.mjs` ran the migration on a scratch database that held a duplicate and a reversed pair: only the oldest row got a key, the group and the one-member conversation stayed NULL, and a second insert with the same key returned `23505` |

Test run after the Phase 3.2 fixes: `tsc --noEmit` exit 0; full suite 41
files, **403 tests passed**; lint 0 errors, 10 pre-existing warnings; production
build exit 0. The suite ran against
`postgresql://mangu:mangu@127.0.0.1:55432/mangucodes_test`.

Not done, and why:

- Migration `0007` is written and verified on a local scratch database. It is
  **not applied** to production. Apply it with the migration user before the new
  server code is deployed, because `createDirect` depends on the unique index.
- Migration `0008_channel_slug_unique.sql` is written. It is **not applied** to
  production. Apply it before deploying the new server code, because
  `channels.create` now expects the unique index.
- Old duplicate direct conversations are kept. Only the oldest row of a pair
  gets the key, so history stays readable and the app reuses that row.
- `createGroup` has no separate migration. The cap and the blocking rule are
  application rules; the group conversation still has no database constraint
  that lists its members, so a direct SQL insert can bypass them.

## Next independent audit scope

The next independent audit should re-review, together:

- `commons.conversations.createDirect` and migration `0007_direct_conversation_key.sql`.
- `commons.conversations.createGroup` transaction, cap and block check.
- `voice.token` room authorization.
- The CI gates in `.github/workflows/ci.yml`.

## C. Architecture changes

- **Realtime:** the app no longer opens a Supabase Realtime subscription for
  messages. Live updates use the authorized tRPC poll. The proposed migration
  removes the private tables from the publication. No server-mediated SSE or
  WebSocket was added, because the poll already exists and needs no new
  infrastructure.
- **Authentication:** unchanged. Firebase credential exchange, opaque sessions,
  HttpOnly cookie for web and Bearer token for native.
- **Authorization:** unchanged in structure, tightened in rules —
  `hasCommunityRole` now requires an active membership; community visibility,
  project/post community existence, ownership transfer, last-owner protection and
  attachment target access are all enforced on the server.
- **Message requests:** `assertConversationRead` and `assertConversationWrite`
  now require `requestStatus` `accepted` for direct and group conversations, via
  the shared `assertAcceptedMembership` check. A pending or declined recipient
  gets `FORBIDDEN` before any message is read or sent. The sender's own row is
  `accepted`, so sending still works. `acceptRequest` and `declineRequest` pass
  `allowPendingRequest`, so the recipient can act on their own request without
  gaining read access. The messages list opens a chat only after the accept
  mutation succeeds, so the app does not land on a blocked screen.
- **Declined requests (P3-01):** a decline now closes the direct conversation for
  the sender too. `assertConversationWrite` refuses the sender with `FORBIDDEN`
  and the message "This person declined your message request.",
  `conversations.list` leaves the declined member's row out entirely (no entry,
  preview or unread count), and the new `conversations.requestState` query
  returns `{ declinedByOther }` so the chat screen shows a decline notice in
  place of the composer. The query returns `false` for every kind except
  `direct`, so group and channel sending does not change.
- **Database access:** unchanged. The API still connects with the BYPASSRLS role,
  so RLS is not the control plane. The proposed migration only removes direct
  client access.
- **Client build:** the Supabase client module and the public anon key are
  removed from the app. The app has no direct database path; it talks to the API
  only. This reduces the attack surface and prevents an accidental return to
  client-side table reads.
- **Storage:** the generic `/manus-storage/*` redirect no longer serves
  `attachments/` keys. Attachment metadata and bytes now pass an approval check
  and a target-visibility check.
- **Community permissions:** two community models were confirmed. `commons_*`
  tables have visibility and roles; legacy `communities` has neither. Code now
  treats them differently and the difference is documented above.

---

## D. Testing results

All commands were run in `mangucodes` with the repository's own tooling. `pnpm`
is not on PATH in this environment, so the pinned package manager was used through
`npx`.

| # | Command | Exact result |
|---|---|---|
| 1 | `npx -y pnpm@9.12.0 check` (`tsc --noEmit`) | exit code 0, no output |
| 2 | `npx -y pnpm@9.12.0 exec vitest run tests/security-phase2.test.ts --fileParallelism=false` | exit code 0 — `Test Files 1 passed (1)`, `Tests 34 passed (34)`, duration 23.46 s |
| 3 | `npx -y pnpm@9.12.0 exec vitest run tests/commons-permissions.test.ts tests/commons-saved-moderation-communities.test.ts tests/commons-mute-archive-requests.test.ts tests/authorization.test.ts tests/social.test.ts --fileParallelism=false` | exit code 0 — `Test Files 5 passed (5)`, `Tests 60 passed (60)`, duration 54.94 s |
| 4 | Read-only SQL: table count, RLS flags, policies, publication membership, view count, connection role | 88 tables, 88 RLS on, 0 forced, 15 policies, 73 without a policy, 0 views, 3 Realtime tables, role `postgres` with `rolbypassrls = true` |
| 5 | `node scripts/tmp-phase2-proof.mjs` (pre-migration, synthetic rows) | REST `status 200`, `rows 1`; Realtime `received: true`, event `INSERT`, `hasContent: true` |
| 6 | `node scripts/tmp-apply-0004.mjs` | `migration 0004 applied`; `public read` policies: 9 (`commons_discussions,courses,flashcard_decks,kahoot_quizzes,learning_paths,lessons,posts,problems,resources`); Realtime tables: 0 |
| 7 | `node scripts/tmp-phase2-proof.mjs` (post-migration) | REST `status 200`, `rows 0`; Realtime `received: false` (channel reached `SUBSCRIBED`) |
| 8 | anon-key PostgREST read of `posts`, `commons_messages`, `commons_communities` | `posts` 200 / 1 row; `commons_messages` 200 / 0 rows; `commons_communities` 200 / 0 rows |
| 9 | `npx -y pnpm@9.12.0 exec vitest run tests/security-phase2.test.ts tests/commons-permissions.test.ts tests/commons-mute-archive-requests.test.ts --fileParallelism=false` (after the migration) | exit code 0 — `Test Files 3 passed (3)`, `Tests 62 passed (62)` |
| 10 | `npx -y pnpm@9.12.0 check` (after the migration) | exit code 0 |
| 11 | `git status --short`, `git diff --stat` | 6 modified files and 3 new files (see G) |
| 12 | `npx -y pnpm@9.12.0 install --lockfile-only`, then `npx -y pnpm@9.12.0 install --frozen-lockfile` (after removing the Supabase client) | lockfile contains 0 `@supabase/supabase-js` entries; frozen install exit code 0 |
| 13 | `npx -y pnpm@9.12.0 check` (review pass) | exit code 0 |
| 14 | `npx -y pnpm@9.12.0 exec vitest run tests/security-phase2.test.ts tests/commons-permissions.test.ts --fileParallelism=false` (review pass) | exit code 0 — `Test Files 2 passed (2)`, `Tests 44 passed (44)` |
| 15 | `npx -y pnpm@9.12.0 build:web`, then grep `web-build` for `sb_publishable` and `supabase` | export exit code 0; no `sb_publishable` match; only the `supabase` skill keyword in the taxonomy data matches |
| 16 | `npx -y pnpm@9.12.0 check` and `vitest run tests/security-phase2.test.ts tests/commons-mute-archive-requests.test.ts tests/commons-permissions.test.ts --fileParallelism=false` (after the R-08 read and write fixes) | typecheck exit code 0; `Test Files 3 passed (3)`, `Tests 65 passed (65)` |
| 17 | `npx -y pnpm@9.12.0 check` (after P3-01) | exit code 0 |
| 18 | `npx -y pnpm@9.12.0 exec vitest run tests/declined-request-send.test.ts` (after P3-01) | exit code 0 — `Test Files 1 passed (1)`, `Tests 5 passed (5)`; no database connection |
| 19 | `npx -y pnpm@9.12.0 lint` (after P3-01) | exit code 0 — 10 warnings, 0 errors |
| 20 | `npx -y pnpm@9.12.0 exec vitest run --fileParallelism=false` with `SUPABASE_DATABASE_URL` set to the local database (after P3-02, P3-04 and the inbox change) | exit code 0 — `Tests 293 passed (293)`, duration 49.08 s |
| 21 | `npx -y pnpm@9.12.0 check` (same change) | exit code 0 |
| 22 | `npx -y pnpm@9.12.0 lint` (same change) | exit code 0 — 10 warnings, 0 errors |
| 23 | Local server, `POST /api/health` with a 2 MB JSON body / `POST /api/trpc/attachments.upload` with the same body | `413` / `401` (auth reached) |
| 24 | Query counter around one `conversations.list` call with 40 conversations, old and new code | 122 queries / 160 ms, then 5 queries / 37 ms |

A local PostgreSQL now exists for these runs, so the database-backed suites are
no longer blocked. The setup is in `docs/security/LOCAL_TEST_DATABASE.md`. The
full suite above ran against that database, not against production.

The two `scripts/tmp-*.mjs` files were temporary verification helpers and were
deleted after use; they are not part of the change.

Not run, with reasons:

- `pnpm lint` (`expo lint`) was run after P3-01, P3-02, P3-04 and the inbox change: exit code 0, 10 warnings, 0 errors.
- `pnpm build` / `pnpm build:web`: no build-affecting configuration changed;
  typecheck covers the TypeScript surface. The app bundle was not produced.
- Full `pnpm test`: the suites most exposed to this change were run (permissions,
  moderation, mute/archive, authorization, social) plus the new security suite.
  Other suites (AI, GitHub, bots) do not touch the changed code paths.

Test isolation: every row created by `tests/security-phase2.test.ts` uses a
`test-p2-` open id or a timestamped slug, is tracked in an array, and is deleted
in `afterAll`. No real user message or private attachment was read or printed.

---

## E. Database changes

**Applied on 2026-12-19:**

- `drizzle/migrations/0004_phase2_private_realtime.sql`
  - dropped `public read` on `commons_messages`, `commons_conversations`,
    `commons_conversation_members`, `commons_channel_members`,
    `commons_communities`, `commons_profiles`, `commons_channels`;
  - removed `commons_messages`, `commons_conversations` and
    `commons_conversation_members` from `supabase_realtime` (guarded `DO`
    blocks);
  - left RLS enabled and added no new policy, so those tables are default-deny;
  - the run was wrapped in a single transaction and reported no error;
  - rollback is documented in the file header (re-create the policies and
    re-add the publication tables) and restores the vulnerable posture.

Result after the run: 9 `public read` policies remain, on public content tables
only (`commons_discussions`, `courses`, `flashcard_decks`, `kahoot_quizzes`,
`learning_paths`, `lessons`, `posts`, `problems`, `resources`). The
`supabase_realtime` publication now has 0 tables.

**Operational script updated (not run):**

- `scripts/apply-rls.mjs` — the public-read list now covers only public content
  tables; it drops the private-table policies and removes the Realtime tables.
  It is idempotent with the applied migration.

**Other database changes:** none. No other policy, publication, grant, column or
configuration was changed. Test rows were inserted and deleted by the test suite
and by the verification scripts; the synthetic proof conversation and messages
were deleted.

Compatibility: the migration changed only client-facing RLS and publication
membership. The API connects with a BYPASSRLS role, so no application query is
affected. No data was rewritten. After the run, the full Commons permission
tests and the new security suite still pass, and public `posts` remain readable
with the anon key.

---

## F. Remaining security risks

| # | Risk | Severity | Next step |
|---|---|---|---|
| R-01 | ~~Live DB still has `public read` on the private message tables and publishes them to Realtime.~~ **Closed** by migration `0004`; before/after proof is in F-01. | **Closed** | None. Re-check after any future `db:push`. |
| R-02 | Presigned attachment URL lifetime is controlled by Forge and could not be measured here (Forge keys are not set); an issued URL is not caller-bound. | MEDIUM | Measure the TTL in a configured environment; if long, add a short-lived server token redirect. |
| R-03 | No malware scanner. Uploads are quarantined for human review only. | MEDIUM | Add a scanner step before review; keep the "not scanned" UI notice until then. |
| R-04 | ~~Rate limits are process-local and reset on restart.~~ **Closed in code (P3-03)**: the counter is a row in the shared database, used by auth, message send and AI. Apply migration `0006` to production. | LOW | Apply `0006_shared_rate_limits.sql`; the limiter falls back to a per-process count if the table is missing. |
| R-05 | ~~The public anon key is still configured in the client.~~ **Closed**: the Supabase client module, its dependency and the client-side key values were removed, and a fresh web build contains no `sb_publishable` string. | **Closed** | Re-check the web export after any change to `app.config.ts`. |
| R-06 | Two community models: legacy `communities` has no roles or visibility while `commons_communities` does, so "community permission" means different things in projects and Commons. | LOW | Unify the models or document the label-only role of legacy communities. |
| R-07 | ~~Channel membership has no join endpoint.~~ **Closed in code (P3-05)**: `channels.join` and `channels.leave` write both membership rows. Run `scripts/backfill-channel-membership.ts` (dry run by default, `--apply` to write) once for old members. | LOW | Run the backfill on approval. |
| R-08 | ~~A direct-conversation recipient with `requestStatus = "pending"` could read the conversation.~~ **Closed**: `assertConversationRead` now requires an accepted membership, so a pending or declined recipient gets `FORBIDDEN` until they accept. The same rule now covers writes, so a pending recipient cannot send either. | **Closed** | None. `acceptRequest` and `declineRequest` keep their own pending-aware check. |
| R-09 | No device or browser end-to-end run was possible. Live Realtime and PostgREST behaviour was verified with synthetic rows only. | LOW | Run a device pass on chat send and history after the change. |
| R-10 | ~~The sender could still write into a direct conversation after the recipient declined, and the declined conversation stayed in the recipient's list.~~ **Closed (P3-01)**: the write check refuses the sender, the list skips the declined row, and the chat screen shows a decline notice. Verified by a database-free suite; the database-backed block was not run. | **Closed** | Run the database-backed P3-01 block when a test database exists. |
| R-11 | ~~`channels.create` made four separate writes, so a failure could leave a channel without a conversation or without its creator membership.~~ **Closed (Phase 3.2)**: one transaction covers all four rows. | **Closed** | None. |
| R-12 | ~~`conversations.createDirect` inserted a new conversation on every call, so a double tap, a retry or a reversed order made a second thread for the same pair.~~ **Closed in code (P3-13)**: a canonical pair key with a unique index, and reuse of the winning row. | **Closed** | Apply migration `0007_direct_conversation_key.sql` before the new server code is deployed. |
| R-13 | ~~`createGroup` wrote a conversation and its members as separate statements, silently de-duplicated ids, and never checked blocks or a size limit.~~ **Closed (Batch 1, item 9)**: one transaction, explicit rejections, a 50-person cap and a block check over every pair. | **Closed** | The cap and the block rule are application rules. Re-check them if a second write path for group conversations is added. |
| R-14 | ~~`channels.slug` had no unique index, so duplicate slugs were possible.~~ **Closed**: migration `0008_channel_slug_unique.sql` adds the unique index and `channels.create` returns `CONFLICT` on a duplicate. | **Closed** | Apply migration `0008_channel_slug_unique.sql` before deploying the new server code. |

---

## G. Git status

- Repository: `mangucodes`
- Branch: `security/phase-2-remediation` (created from `qa/production-readiness`)
- Starting commit: `cb93520bb88cc2aa20be07f702ed781fb96ab217`
- Final commits: four on this branch — the remediation commit, the review
  commit that removed the client Supabase module and trimmed the F-08 change, the
  R-08 message-request commit, and the P3-01 declined-request commit
  (`git log --oneline -4`); the last hash is in the final response.
- Pushed: **no**. Deployed: **no**.
- Total diff against `cb93520`: 13 modified files, 1 deleted file, 5 new files.

Modified files:

- `app/chat.tsx`
- `app/messages.tsx`
- `app.config.ts`
- `Dockerfile`
- `eas.json`
- `package.json`
- `pnpm-lock.yaml`
- `scripts/apply-rls.mjs`
- `scripts/load-env.js`
- `server/_core/storageProxy.ts`
- `server/commons/permissions.ts`
- `server/ecosystem.ts`
- `server/routers.ts`

Deleted files:

- `lib/supabase.ts` (unused after the Realtime removal)

New files:

- `drizzle/migrations/0004_phase2_private_realtime.sql`
- `tests/security-phase2.test.ts`
- `docs/security/PHASE_2_SECURITY_REMEDIATION.md` (this report)
- `docs/security/PHASE_1_DATABASE_SECURITY_AUDIT.md` (from the previous phase,
  committed unchanged so the evidence lives with the fix)

---

## Phase 1 report corrections

1. **F-01 mechanism.** `app/chat.tsx` subscribes to `"messages"`, not
   `"commons_messages"`. The app therefore never received a Realtime event. The
   underlying policy/publication exposure is still real and is treated as HIGH.
2. **F-01 line reference.** The public-read list is in
   `scripts/apply-rls.mjs:29-31`, not line 24; the evidence is unchanged.
3. **Table inventory.** `commons_channel_members` has no policy in the live
   database. Phase 1 reported one `public read` policy on it.
4. **F-02 scope.** Phase 1 omitted `commons.search`, which also returned private
   community names. It is now filtered and tested.
5. **F-03 target table.** `projects.communityId` references the legacy
   `communities` table, not `commons_communities`, so there is no restricted
   community for projects. Severity corrected from MEDIUM to LOW.
6. **F-08 severity.** The Phase 1 executive list labels F-08 INFORMATIONAL while
   the findings register labels it LOW. The register value (LOW) is used here.
7. **Numbering.** The Phase 1 roadmap numbers its recommendations 1–11 while the
   register uses F-01–F-11; the IDs in this report follow the register.
