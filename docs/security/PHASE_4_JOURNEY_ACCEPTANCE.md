# Phase 4 Execution Report — Product Journeys and Feature Integrity

Date: 2026-12-23
Repository inspected: `Apollo-dev-ops/mangucodes-backend` at `ffa556c` plus the
working branch `phase-3/reliability-and-operations`; app routes from
`Apollo-dev-ops/mangucodes-app` at `0d21969`.

Method: source inspection of the 63 app routes and 19 tRPC routers, the
backend schema and RLS policies, the existing 49 test files, and one full test
run on the isolated local database (441 backend tests pass, 8 skipped). No
production user account was used. No live external service was called except
where the test suite already does so locally.

Important limit: this phase did not run manual, hand-driven journeys in a built
app on a device or in a browser. Statuses below say what is verified and how.

## 1. Feature inventory

Status values: IMPLEMENTED AND VERIFIED, IMPLEMENTED VERIFICATION PENDING,
PARTIALLY IMPLEMENTED, PLANNED, NOT IMPLEMENTED, DEFERRED.

| Feature | Role | App route | Backend contract | Data model | External dependency | Status | Evidence |
|---|---|---|---|---|---|---|---|
| Registration and sign-in | guest | `/welcome`, `/forgot-password` | `/api/auth/*` (`firebaseAuth.ts`) | `users`, `auth_sessions` | Firebase Auth | IMPLEMENTED VERIFICATION PENDING | `firebase-auth-config.test.ts`, `password-policy.test.ts`, `api.session.test.ts`; no live Firebase account test |
| Session persistence and renewal | member | all tabs | session cookie + CSRF hash | `auth_sessions` | — | IMPLEMENTED AND VERIFIED (local) | `session-lifecycle.test.ts`, `csrf.test.ts` |
| Logout and revocation | member | profile menu | `auth.logout` | `auth_sessions` | — | IMPLEMENTED AND VERIFIED (local) | `auth.logout.test.ts` |
| Onboarding | new member | `/onboarding` | `profile.*` | `profiles` | — | IMPLEMENTED VERIFICATION PENDING | Route and router exist; no journey test |
| Member profile | member | `/member/[handle]`, `/commons-profile` | `profile.*`, `social.*` | `profiles`, `commons_profiles` | — | IMPLEMENTED AND VERIFIED (local, privacy rules) | `commons-profile-privacy.test.ts`, `social.test.ts` |
| Settings | member | `/settings`, `/notification-settings` | `notifications.*`, `profile.update` | `commons_notification_prefs` | — | IMPLEMENTED VERIFICATION PENDING | Source only |
| Learning catalogue and paths | member | `/(tabs)/learn`, `/courses`, `/course/[slug]` | `learn.*` | `courses`, `learning_paths` | — | IMPLEMENTED AND VERIFIED (local) | `learning-studio.test.ts` |
| Lessons and progress | member | `/course/[slug]` | `learn.*` | `lessons`, `lesson_progress` | — | IMPLEMENTED AND VERIFIED (local, per-user RLS) | `rls-per-user-check.mjs` covers `lesson_progress` |
| Practice catalogue | member | `/(tabs)/practice`, `/problem/[slug]` | `practice.*` | `problems` | Judge0 | IMPLEMENTED VERIFICATION PENDING | Router and screen exist |
| Code submission and verdict | member | `/problem/[slug]` | `practice.*` → `server/judge.ts` | `practice_submissions` | Judge0 CE (`JUDGE0_URL`) | PARTIALLY IMPLEMENTED | Code path and timeout exist; no controlled live Judge0 run in this phase |
| Submission history | member | `/submissions` | `practice.*` | `practice_submissions` | — | IMPLEMENTED VERIFICATION PENDING | Owner-only RLS policy exists |
| Projects | member | `/projects`, `/project/[slug]`, `/project/new`, kanban | `projects.*` | `projects`, `kanban_cards`, `github_*` | GitHub | IMPLEMENTED VERIFICATION PENDING | Source and routes |
| GitHub connection | member | `/connected-services` | `github.*` | `github_connections`, `github_oauth_states` | GitHub OAuth / App | PARTIALLY IMPLEMENTED | `github.test.ts` (local); OAuth callback and installation are not proven live |
| The Lab / community | member | `/(tabs)/community`, `/community-home`, `/discussions` | `community.*` | `posts`, `comments`, `commons_*` | — | IMPLEMENTED VERIFICATION PENDING | Source only |
| Commons messaging | member | `/chat`, `/channel`, `/channels`, `/messages` | `commons.*` | `commons_messages`, `commons_conversations`, channels | Supabase Realtime | IMPLEMENTED AND VERIFIED (local, access rules) | `commons-permissions.test.ts`, `direct-conversation.test.ts`, `group-create.test.ts`, `channel-create.test.ts`, `channel-join.test.ts`, `inbox-list.test.ts`, `declined-request-send.test.ts` |
| Attachments | member | in chat and posts | `attachments.*`, `/manus-storage/*` | `attachments` | Manus Forge S3 | IMPLEMENTED VERIFICATION PENDING | Owner-scoped RLS; `authorization.test.ts`; no live upload run |
| Presence | member | chat | `commons` presence | `commons_typing_indicators` | Realtime | PARTIALLY IMPLEMENTED | Privacy controls in policies; no live reconnect test |
| Notifications | member | `/notifications` | `notifications.*` | `notifications` | push token, email | IMPLEMENTED VERIFICATION PENDING | Per-user RLS; no delivery test |
| Search | member | `/search/*` | `search.*` | search indexes | — | IMPLEMENTED AND VERIFIED (local) | `search.test.ts` |
| Moderation and reports | moderator | `/moderation`, `/community-admin` | `community.*` moderation, bots | `commons_moderation_reports`, `commons_moderation_actions` | — | PARTIALLY IMPLEMENTED | Report, action and bot paths tested (`bots.test.ts`, `commons-saved-moderation-communities.test.ts`); no full assignment or appeals workflow found in source |
| Roles and permissions | all | — | community roles, `staffRole` | `commons_community_members`, `profiles` | — | IMPLEMENTED AND VERIFIED (local) | `authorization.test.ts`, `commons-permissions.test.ts` |
| Events | member | `/events`, `/event/[slug]` | `events.*` | `events`, `event_registrations` | — | IMPLEMENTED VERIFICATION PENDING | Source and per-user RLS |
| Contests | member | `/contests`, `/contest/[slug]` | `contests.*` | `contests`, `contest_registrations`, `contest_standings` | — | IMPLEMENTED VERIFICATION PENDING | Source only |
| Support tickets | member | `/support` | `support.*` | `support_tickets` | — | PARTIALLY IMPLEMENTED | Create/list path in router; no staff assignment workflow found |
| Learning resources / library | member | `/library`, `/book`, `/study` | `library.*` | `resources`, `library_shelf`, `flashcards` | — | IMPLEMENTED AND VERIFIED (local) | `learning-studio.test.ts` |
| AI coach and tools | member | `/ai-assistant` | `ai.*`, `/api/coach/assist` | `ai_feedback`, `ai_security_incidents` | NVIDIA / Freebuff | IMPLEMENTED VERIFICATION PENDING | `ai-*.test.ts` with mocked provider; live provider excluded from backend CI |
| Voice and live rooms | member | `/live` | `voice.*` | — | LiveKit | PARTIALLY IMPLEMENTED | `voice-token.test.ts`; R-04 accepted risk |
| Kahoot-style quizzes | member | `/kahoot` | `community.*` | `kahoot_*` | — | IMPLEMENTED VERIFICATION PENDING | Source only |
| Account export and deletion | member | none | none | — | — | NOT IMPLEMENTED | R-15 |

## 2. Journey acceptance matrix

Each journey lists the outcome, the automated coverage that exists, and the
state. "Verified" means covered by an automated test on the local database, or
by source review where stated. None of these journeys was hand-driven on a
device in this phase.

### Journey A — New member

| Step | Outcome | Coverage | State |
|---|---|---|---|
| Register | Firebase account created, server session issued | `firebase-auth-config.test.ts` (config only) | NOT VERIFIED live |
| Validation and duplicate account | Firebase error normalised, generic public message | `password-policy.test.ts` | VERIFIED (local) |
| Verification workflow | Not implemented in source | — | NOT APPLICABLE |
| Sign-in and session persistence | Cookie + CSRF hash bound | `session-lifecycle.test.ts`, `api.session.test.ts` | VERIFIED (local) |
| Onboarding and profile | Route exists, `profile.*` writes | source | NOT VERIFIED |
| Logout | Session revoked | `auth.logout.test.ts` | VERIFIED (local) |

### Journey B — Returning member

| Step | Outcome | Coverage | State |
|---|---|---|---|
| App launch and session restore | Session lookup before caller known uses service context | `rls-per-user-check.mjs` | VERIFIED (local) |
| Expired session | 401 and cookie cleared | `session-lifecycle.test.ts` | VERIFIED (local) |
| Profile retrieval and settings | Per-user RLS on `profiles`/prefs | per-user check | VERIFIED (local) |
| Logout and revocation | As above | `auth.logout.test.ts` | VERIFIED (local) |

### Journey C — Learning

| Step | Outcome | Coverage | State |
|---|---|---|---|
| Catalogue, path, lesson load | `learn.*` returns seeded content | `learning-studio.test.ts` | VERIFIED (local) |
| Progress record and resume | `lesson_progress` owner policy only | per-user check | VERIFIED (local) |
| Missing content | Empty result, not an error | source | VERIFIED (source) |

### Journey D — Coding practice

| Step | Outcome | Coverage | State |
|---|---|---|---|
| Browse and open problem | `practice.*` | source | NOT VERIFIED |
| Submit code | Submission row written before judging | source | NOT VERIFIED |
| Ownership check | `practice_submissions` owner-only policy | per-user check | VERIFIED (local) |
| Judge execution and verdict | HTTP call to `JUDGE0_URL` with timeout and one retry | none | NOT VERIFIED — no live Judge0 run |
| Judge unavailable | Verdict `unavailable`, submission kept | source | VERIFIED (source) |
| Timeout | Bounded by timeout in `judge.ts` | none | NOT VERIFIED |

Judge0 is **not** claimed production-ready.

### Journey E — Projects and GitHub

| Step | Outcome | Coverage | State |
|---|---|---|---|
| Create and edit project | `projects.*` | source | NOT VERIFIED |
| Collaborators | Invite/assign path exists in router | source | NOT VERIFIED |
| Connect GitHub, OAuth state | State row bound to user; `github_oauth_states` owner-only | `github.test.ts`, per-user check | PARTIAL |
| OAuth callback, permissions, repo select | Route exists | `github.test.ts` (mocked) | NOT VERIFIED live |
| Revoked access and disconnect | Webhook and disconnect paths exist | `github.test.ts` | PARTIAL |
| Project integrity after expiry | Project row independent of connection | source | VERIFIED (source) |

GitHub App installation is **not** claimed operational.

### Journey F — Commons communication

| Step | Outcome | Coverage | State |
|---|---|---|---|
| Open Commons, list communities | `commons.*` with app_access on public tables | source | NOT VERIFIED |
| Join, channel access | Membership checks server-side | `channel-join.test.ts`, `commons-permissions.test.ts` | VERIFIED (local) |
| Send message | Insert guarded by membership and block | `commons-permissions.test.ts`, `direct-conversation.test.ts` | VERIFIED (local) |
| Unauthorized direct API call | Outer join and non-member read denied | `commons-permissions.test.ts`, `authorization.test.ts` | VERIFIED (local) |
| Realtime receive and reconnect | Supabase publication restricted (`0004`); no reconnect test | — | NOT VERIFIED |
| Extended client reconnect | Event queue exists (`bot_event_queue`) | `bots.test.ts` | NOT VERIFIED |
| Edit, delete, thread, react | Routers exist; per-user/role rules | partial | PARTIAL |
| Attachments upload and download | Presigned Forge URLs; owner policy | `authorization.test.ts` | NOT VERIFIED live |
| Unread state | `inbox-list.test.ts` | | VERIFIED (local) |
| Presence privacy | Typing indicator owner policy | per-user check | VERIFIED (local) |
| Block and membership change | Block visible to both sides, hidden from third member | per-user check | VERIFIED (local) |
| Message delivery under retry | No duplicate-key guard tested under concurrent send | — | NOT VERIFIED |

### Journey G — Moderation and governance

| Step | Outcome | Coverage | State |
|---|---|---|---|
| Submit report | `community.*` report mutation | source | NOT VERIFIED |
| Store and route to reviewer | Report row, admin queue uses service context | per-user check (`withServiceAccess`) | VERIFIED (source) |
| Review and record action | `commons_moderation_actions` | source | PARTIAL |
| Notify affected user | Notification helper exists | source | NOT VERIFIED |
| Appeals | No appeal workflow found in source | — | NOT IMPLEMENTED |
| Audit trail | Bot and moderation audit rows | `bots.test.ts` | PARTIAL |
| Role boundaries | Admin-only scopes rejected for bots; role checks | `bots.test.ts`, `commons-permissions.test.ts` | VERIFIED (local) |

No full moderation centre, assignment workflow or appeals process is claimed.

### Journey H — Events and contests

| Step | Outcome | Coverage | State |
|---|---|---|---|
| Browse and view details | `events.*`, `contests.*` | source | NOT VERIFIED |
| Register, duplicate prevention | Registration rows owner-scoped; no duplicate-key test found | source | PARTIAL |
| Registration state, capacity, deadline | Fields exist in schema | source | PARTIAL |
| Standings | `contest_standings` table and router | source | NOT VERIFIED |
| Management permissions | Role checks in router | source | PARTIAL |

No contest operations console is claimed.

### Journey I — Support and resources

| Step | Outcome | Coverage | State |
|---|---|---|---|
| Create support request | `support.*`, owner-only policy | source | NOT VERIFIED |
| View state and close | Router path | source | PARTIAL |
| Public help resources | `/library`, `/legal`, `/about` | `learning-studio.test.ts` | VERIFIED (local) |
| Private ticket protection | `support_tickets` owner_only policy | per-user check | VERIFIED (local) |
| Staff assignment | Not found in source | — | NOT IMPLEMENTED |

## 3. Cross-cutting checks

Found and fixed in Phase 3: the worker failure path (silent catch) and the
missing readiness signal. Found in Phase 3 and open: R-20.

Not found in this pass, checked by the existing suite: server-side
authorisation on protected procedures (`authorization.test.ts`,
`security-phase2.test.ts`), input validation through zod schemas on every
router input, ownership checks through RLS plus explicit `userId` filters,
pagination on list procedures, error contract shape, CSRF on writes.

Gaps recorded for Phase 6 follow-up, not silently passed:

1. No journey test drives a full tRPC call chain against the local database for
   practice submit, project create, event register or support create.
2. No concurrency test for duplicate message send or duplicate registration.
3. No idempotency key on any mutation; a double tap can create two rows where
   the schema has no unique constraint.
4. Realtime reconnect is not tested at all.

## 4. External integration inventory

| Integration | Owner | Env names (no values) | Configured | Failure behaviour | Evidence |
|---|---|---|---|---|---|
| Firebase Auth | backend + app | `FIREBASE_*`, `GOOGLE_*` | Production present (deploy evidence) | Generic auth error | config test only |
| Google sign-in | app | `GOOGLE_*` | Partial | — | deferred in earlier AETHER pass |
| GitHub OAuth / App | backend | `GITHUB_*` | Present | State + error page | mocked test |
| Judge0 | backend | `JUDGE0_URL` (optional, default public CE) | Default public endpoint | Verdict `unavailable`, submission kept | source only; not live-verified |
| Manus Forge S3 | backend | `FORGE_*` | Present | 502 from proxy | source only |
| Transactional email | backend | `RESEND_*` | Documented | Logged | source only |
| Supabase Realtime | backend + app | `SUPABASE_*` | Present | Client shows disconnected state | source only |
| NVIDIA Nemotron | backend | `NVIDIA_API_KEY` | Present in app CI secret | Safe error | jest tests with mock |
| LiveKit | backend | `LIVEKIT_*` | Present | Token error | token test |

No secret value was read or printed in this phase except through the running
application configuration. No real email or push was sent.

## 5. Phase 4 exit gate

| Gate | Result |
|---|---|
| Every critical journey has a documented outcome | Pass (this document) |
| Critical journeys have automated regression coverage | **Partial** — auth, session, Commons permissions, learning covered; practice submit, projects, events, support not covered end to end |
| Backend authorization verified independently of UI | Pass (local, `authorization.test.ts`, `commons-permissions.test.ts`, per-user RLS) |
| Cross-repository contracts consistent | **Partial** — R-17 open, app has migrations 0001–0012 only |
| Integrations have truthful operational status | Pass (table above) |
| Failure and recovery states handled | Partial — worker and judge failure paths reviewed; reconnect not tested |
| No Critical or High functional defect | Pass — none confirmed in this pass |
| Planned features separated from implemented | Pass (appeals, account deletion, staff assignment marked NOT IMPLEMENTED) |

Phase 4 is **not complete**. The blocking gap is automated end-to-end journey
coverage for practice, projects, events and support, and the R-17 divergence.
No Critical functional defect was found.

## 6. Closure update — 2026-12-23: the four critical journeys

The four journeys named as lacking end-to-end coverage — practice submit,
project create, event register, support create — now have integration tests in
`tests/phase4-journeys.test.ts` (9 tests, all pass, LOCAL INTEGRATION). Each
test calls the real tRPC procedure through `appRouter`, then reads the row back
from the local database.

| Journey | What the test proves |
|---|---|
| Practice submit | Submission stored and judged (`status: reviewed`, score, feedback, judge evidence); only its owner sees it; guest, unsupported language and external problem rejected; judge `unavailable` keeps the row with `needs_revision`; a second submit within cooldown returns `TOO_MANY_REQUESTS` |
| Project create/edit | Row created with a slug and the caller's id; owner can view and edit; another member gets `FORBIDDEN` on update; guest `UNAUTHORIZED`; short title rejected by zod; a manual GitHub repository URL is rejected without the picker |
| Event register | One registration row after a repeated register; count and state visible to another member; cancel removes only the caller's row; cancelled and full events rejected; guest `UNAUTHORIZED`; unknown id `NOT_FOUND` |
| Support create | Ticket row with the caller's id, priority and `open` state; a `Support ticket received` notification row is written; the list is per-user; guest and short description rejected |

Limits, stated so they are not read as more than they are:

- The tests run as the database owner, like the rest of the suite. They prove
  the server checks and the stored rows, not RLS. RLS stays covered by
  `scripts/rls-per-user-check.mjs`.
- `judgeCode` is mocked; the HTTP call to Judge0, its retry and its timeout are
  still not exercised. Judge0 is still **not** claimed production-ready.
- Realtime, attachments, GitHub OAuth and profile settings remain uncovered.

Updated exit gate:

| Gate | Result |
|---|---|
| Every critical journey has a documented outcome | Pass |
| Critical journeys have automated regression coverage | **Pass for the four named journeys**; Judge0, realtime and GitHub OAuth remain uncovered |
| Backend authorization verified independently of UI | Pass (local) |
| Cross-repository contracts consistent | **Partial** — R-17 open |
| Integrations have truthful operational status | Pass |
| Failure and recovery states handled | Partial — judge failure tested; reconnect not tested |
| No Critical or High functional defect | Pass |
| Planned features separated from implemented | Pass |

Phase 4 remains **not complete**, now because of R-17 and the uncovered live
integrations, not because of the four journeys.
