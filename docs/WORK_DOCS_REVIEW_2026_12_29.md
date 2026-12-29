# Work docs review: what is still unfinished

Date: 2026-12-29
Scope: `TODO.md`, `plan.md`, `ROADMAP.md`, `docs/GAP_SWEEP_2026_12_24.md`, `docs/PRODUCTION_READINESS_REPORT.md`.
Method: read each claim, then check the code and the running app.

## 1. Closed by this pass

| Item | Doc claim | State now |
| --- | --- | --- |
| Lint errors | `pnpm lint` had 3 errors in `app/editor/[id].tsx` and `components/code-editor-base.tsx` | 0 errors. Renders no longer write refs; the editor effect no longer calls `setState` synchronously. |
| Keyboard and focus pass | "Keyboard/focus still to test" (TODO, AETHER) | Checked on the five tabs in a signed-in browser: skip link, then the five header actions, then page content, then the tab bar. Every stop showed a focus outline. The shared message box was checked on a post: Tab moves input to Send, Shift+Enter adds a line, Enter sends. |
| Header on every route | GAP_SWEEP: "screen-reader and keyboard pass on every route: MISSING" | Search results, search entry and the snippet editor now render the same `BackBar` as other screens. They had no header or had a one-off back button. |

## 2. Still missing (code does not exist)

Grouped from GAP_SWEEP section 2; all rows were re-checked today.

- Accounts: account export, account deletion, admin MFA, step-up auth, session rotation, compromised-account handling.
- Operations: error tracking, security alerts, audit-log retention job, nightly backup workflow, production `0016` grant removal.
- Community: moderation appeals, community moderation centre, community home (guidelines, announcements, events, resources), three-panel tablet and desktop workspace.
- Integrations: Discord inbound, GitHub commit and branch views, GitHub teams and membership requests, stickers and GIFs, Google sign-in button in the app.
- Learning: instructor dashboard, course analytics, achievement events in the feed.
- Readers: encrypted offline transfer, resumable downloads, native book reader.
- Verification: end-to-end browser tests, Android and iOS device run, Figma prototype (blocked, no write access).

## 3. Unfinished AETHER work

- The route-by-route visual migration is not finished. The five tabs, the search screens and the snippet editor are done. The remaining screens still use their own layouts and raw style objects.
- Performance is unchanged. Home loads in about 5 s, Practice in about 3.5 s and Learn in about 2.7 s. The database work (indexes, pool warm-up, query count) is not started.
- Dark theme and the 768, 1024 and 1440 px widths were checked earlier. Keyboard order was checked at 390 px only.

## 4. Next order

1. Database performance work, then measure again.
2. Finish the route-by-route AETHER migration, starting with `platform/*` and the chat and live screens.
3. Account export and deletion, which legal work must clear first.
