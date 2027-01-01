# Screen and feature inventory

Observed on 2026-12-24 against the deployed app
(`https://mangucodes-backend-production.up.railway.app`), as a guest, at
1440 px unless noted. "Renders" means the route returned 200 and produced
visible text. It does not mean the feature works.

## 1. Route sweep (22 routes)

| Route | HTTP | What rendered | h1 | main | Title | Note |
| --- | --- | --- | --- | --- | --- | --- |
| `/welcome` | 200 | Landing page, sign in / create account panel, "Browse as a guest" | none | none | empty | No Google sign-in action |
| `/` | 200 | Guest home: greeting, quick tiles, Commons preview, contest, events | none | none | empty | Live data shown |
| `/courses` | 200 | Course catalogue | none | none | empty | |
| `/library` | 200 | Book shelf, sign-in prompt | none | none | empty | |
| `/problems` | 200 | **Expo "Unmatched Route"** | "Unmatched" | none | empty | No route and no internal link found |
| `/contests` | 200 | Contest list | none | none | empty | |
| `/events` | 200 | Event calendar | none | none | empty | |
| `/projects` | 200 | Project gallery | none | none | empty | |
| `/community` | 200 | Commons feed, 8 seeded posts, tab bar | none | none | empty | Guest view |
| `/discover` | 200 | Discover lists, Commons rail | none | none | empty | |
| `/members` | 200 | Member directory | none | none | empty | |
| `/search` | 200 | Search field and results area | none | none | empty | |
| `/saved` | 200 | "Sign in to view saved items" | none | none | empty | |
| `/moderation` | 200 | "Sign in required" | none | none | empty | Admin-only server side |
| `/community-admin` | 200 | "Sign in required" | none | none | empty | |
| `/settings` | 200 | "Sign in to manage your profile" | none | none | empty | |
| `/notification-settings` | 200 | "Sign in required" | none | none | empty | |
| `/connected-services` | 200 | "Sign in to see your services" | none | none | empty | |
| `/legal` | 200 | Policies index | none | none | empty | |
| `/council-review` | 200 | **Expo "Unmatched Route"** | "Unmatched" | none | empty | New screen; not deployed |
| `/messages` | 200 | "Sign in to view messages" | none | none | empty | |
| `/followers` | 200 | "Sign in to see your followers" | none | none | empty | |

Findings from the sweep:

- **0 of 22 routes have an `<h1>`, a `<main>` landmark or a document title.**
  The a11y work exists in the `mangucodes-app` repository (14 files with
  `level={1}`) but not in the deployed copy of the frontend.
- Two routes are Expo's "Unmatched Route": `/problems` (pre-existing) and
  `/council-review` (uncommitted, not deployed).
- All pages render with fallback fonts and missing icons, because font and icon
  requests get 403 from the CORS allowlist (P0-1).

## 2. Responsive checks

| Viewport | Routes | Horizontal overflow | Tap targets under 40 px | Font faces in error |
| --- | --- | --- | --- | --- |
| 390 × 844 | `/`, `/community`, `/welcome` | 0 px | 0 | 5–6 |
| 768 × 1024 | same | 0 px | 0 | 5–6 |
| 1440 × 900 | same | 0 px | 0 | 5–6 |

Screenshots: `shots/audit-welcome-1440.png`, `shots/audit-community-390.png`.

## 3. Client and server size

- Client routes: 63 in `mangucodes-app`, 66 in the backend copy.
- Client tRPC endpoints called: 136 distinct.
- Server: 171 procedures in 42 sub-routers (`server/routers.ts`), plus routers in
  `learning.ts`, `ecosystem.ts`, `bots.ts`, `_core/systemRouter.ts`.
- Database: 92 public tables, all with RLS, 93 policies.
- Tests: 52 files, 497 tests in CI.

The client uses most of the server surface. The gaps below are product gaps,
not unused endpoints.

## 4. Feature map and gaps

| Feature | Entry point | Server | Tables | Integrations | Permission | States | Tests | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Auth (email) | `/welcome` | `firebaseAuth` | `users`, `auth_sessions` | Firebase | public | yes | yes | Blocked in production web by P0-1 |
| Auth (Google) | none | helper only | — | Firebase/Google | — | — | partial | Missing UI |
| Sessions | cookies | `sessions.ts` | `auth_sessions` | — | member | yes | yes | Implemented |
| Onboarding | `/onboarding` | profile routers | `profiles` | — | member | yes | partial | Implemented, unverified |
| Learning | `/courses`, `/learn` | learning router | courses, lessons, progress | — | member for progress | yes | yes | Implemented |
| Practice/judge | `/(tabs)/practice` | practice router | problems, submissions | Judge0 | member | yes | yes | Implemented, live unverified |
| Contest | `/contests` | contests router | contests, registrations | — | member | yes | yes | Implemented |
| Events | `/events` | events router | club_events | — | member | yes | yes | Implemented |
| Projects | `/projects` | projects router | projects | GitHub link | member | yes | yes | Implemented |
| Commons post | `/community` | community router | posts, votes, comments | — | member | yes | yes | Blocked by P0-1 |
| Messaging | `/messages`, `/chat` | commons messages | conversations, messages, typing | — | member | yes | yes | Built, blocked by P0-1 |
| Upload | chat composer | attachments | attachments | R2 | member | yes | yes | Built, blocked by P0-1 |
| Follow | `/followers` | social router | social_follows | — | member | yes | yes | Built, blocked by P0-1 |
| Notifications | `/notifications` | notifications.ts | notifications | — | member | yes | yes | In-app only |
| Push | none | none | — | none | — | — | — | Not implemented |
| Search | `/search` | search engine | many | pgvector | public | yes | yes | Implemented |
| Library | `/library` | library router | resources, shelf | R2 | public/member | yes | yes | Implemented |
| Moderation | `/moderation` | commons moderation | reports, actions | — | admin | yes | yes | Implemented, admin-only |
| Community admin | `/community-admin` | commons communities | communities, members | — | owner/admin | yes | yes | Partial (no guidelines, announcements, appeals) |
| Council | `/council-review` | `council.*` | — | NVIDIA, Groq | admin | yes | yes | Built, not deployed |
| GitHub | `/developer` | `_core/github.ts` | github tables | GitHub App | member/admin | yes | yes | Partial |
| Discord | admin bridges | ecosystem discord | discord tables | Discord | admin | yes | partial | Outbound only |
| Slack | none | none | — | — | — | — | — | Not implemented |
| Live | `/live` | voice router | — | LiveKit | member | yes | yes | Implemented, unverified |
| Admin tooling | `/connected-services`, `moderation` | various | — | — | admin | partial | partial | No single admin dashboard |
| Account export/delete | none | none | — | — | — | — | — | Missing |
| Legal | `/legal` | static content | legal tables | — | public | yes | — | Present |

## 5. Missing supporting functionality

- Account management screens: export, delete, change e-mail, download data.
- Admin dashboard: no single place for users, roles, restrictions, audit and
  system status. Admin actions are spread across screens and tRPC calls.
- Moderation appeals: no table, route or screen.
- Community guidelines, announcements, resources and events inside a community.
- Instructor dashboard and course analytics.
- Achievement events in the feed.
- Push notification setup and reminder scheduling.
- Slack (declared in the brief, absent in code).
- A written rollback procedure and a written incident contact list in the repo.
