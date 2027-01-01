# ManguCodes Commons — Full Audit Report (14-phase pass)

Date: 2026-12-25
Branch: `phase-3/reliability-and-operations`
Auditor: Buffy (Freebuff coding agent)

## A. Scope and method

This pass closes the items left unverified by the earlier Commons audit:
group conversations beyond creation, message search/attachments/reactions/threads,
communities and channels governance, moderation queues, live collaboration,
mobile/responsive layouts, and accessibility.

Method: static code review of `server/routers.ts`, `server/commons/permissions.ts`,
`server/ecosystem.ts`; review of the test suite (56 files, 549 tests); type
check (`tsc --noEmit`); production web export (`expo export --platform web`);
and one targeted code fix (saved-item source recheck).

No production database, deploy or commit was performed. The local test database
(`SUPABASE_DATABASE_URL=postgresql://mangu:mangu@127.0.0.1:55432/mangucodes_test`)
was used read/write for tests only.

## B. Backend permission enforcement

Status: VERIFIED (code + tests).

- `commons.messages.list/send/edit/delete/pin` all call `assertConversationRead` /
  `assertConversationWrite` from `server/commons/permissions.ts`. Non-members of a
  direct/group/channel conversation receive `FORBIDDEN`.
- `commons.reactions.toggle/list` and `commons.threads.replies/follow` call
  `assertMessageAccess`, which chains to `assertConversationRead`.
- `commons.channels.create` checks `canManageCommunity` when a `communityId` is
  given; standalone (no community) channels are open to any authenticated user.
- `commons.conversations.createDirect` validates the target user exists and blocks
  in both directions (`validateDirectTarget`); declined requests are not reopened.
- `commons.conversations.createGroup` validates every member exists, rejects
  self/duplicates, caps at `MAX_GROUP_PARTICIPANTS` (50), and refuses any pair
  with a block in either direction.
- `commons.saved.toggle` rechecks source access before saving a message reference.
- `commons.saved.list` now rechecks source access per item and drops items whose
  underlying message is no longer readable (fixed in this pass).
- `commons.moderation.list/resolve/audit` are admin-only (`ctx.user.role === "admin"`).
- Attachment access (`server/ecosystem.ts`) rechecks conversation membership for
  `targetType === "message"` via `assertConversationRead`.

## C. Group conversations beyond creation

Status: VERIFIED (code). Members can send, read, edit, delete, react and reply
in threads; non-members are rejected by the shared guards above. Group creation
is atomic (transaction) and tested (`tests/group-create.test.ts`, 13 tests).

## D. Message search, attachments, reactions, threads

Status: VERIFIED (code).

- Search within a conversation: `messages.list` accepts `q` and filters with
  `ilike(messages.content, ...)`. Permission-gated by `assertConversationRead`.
- Global Commons search (`commons.search`) searches public channels, public
  channel messages and communities; private content excluded.
- Attachments: upload validates MIME/size, quarantines until admin approval,
  enforces ownership of the target (message owner only). `canAccessAttachmentTarget`
  rechecks conversation membership for message attachments.
- Reactions: toggle + list, permission-gated.
- Threads: replies listing and follow/unfollow, permission-gated; reply count
  maintained on send with `parentMessageId`.

## E. Communities and channels governance

Status: VERIFIED (code + tests).

- Community create (any authenticated user becomes owner), members list,
  updateMemberRole (owner/admin, ownership transfer rules), removeMember,
  approveMember, rejectMember — all permission-gated and tested
  (`tests/commons-saved-moderation-communities.test.ts`, 21 tests).
- Channel create/join/leave with private-channel visibility rules
  (`tests/channel-join.test.ts`).

## F. Moderation queues

Status: VERIFIED (code + tests).

- `moderation.report` accepts reports from users and bots.
- `moderation.list` (admin only) returns the queue.
- `moderation.resolve` (admin/bot with scope) records an action and marks the
  report resolved.
- `moderation.audit` (admin only) returns action history.

## G. Live collaboration

Status: NOT CONFIGURED (environment). LiveKit token minting exists
(`server/routers.ts` live router, `app/live.tsx`), gated on
`LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET`, which are not set in
this environment. No code change made; feature remains gated and reports
`configured: false`.

## H. Mobile and responsive layouts

Status: VERIFIED (code). Breakpoints in `hooks/use-responsive.ts` and
`hooks/use-responsive.web.ts` (mobile <= 599, tablet 600-1023, desktop >= 1024).
PHASE_5 report confirms no horizontal overflow at 390/768/1440 px. Native
device runs were not performed (no emulator available).

## I. Accessibility

Status: PARTIALLY VERIFIED (code). The shared `Screen` component sets
`role="main"` (landmark) and renders a per-route `<title>` on web. Focus rings
are implemented in `Button`, `IconButton`, `Field`, `SearchField` via
`useFocusState`. PHASE_5 report: headings/landmarks/titles present on 14 routes.
Not verified with a screen reader (no VoiceOver/TalkBack available).

## J. Checks run

- `npx tsc --noEmit` — exit 0.
- `SUPABASE_DATABASE_URL=... npx vitest run` — 56 files, 549 tests passed
  (8 skipped).
- `tests/commons-saved-moderation-communities.test.ts` — 21 passed.
- `CI=1 npx expo export --platform web` — succeeded (all routes exported).
- Targeted fix: `saved.list` source-access recheck added in
  `work/backend/server/routers.ts`.

## K. Remaining / out of scope

- Live collaboration needs LiveKit credentials (environment).
- Native (Android/iOS) device runs and screen-reader output not verified
  (no device/emulator).
- Admin/moderation flows could not be browser-tested with a real admin account
  (seeded users have no Firebase login).
- No production migration, deploy or commit performed.