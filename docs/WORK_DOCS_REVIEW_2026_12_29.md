# Work docs review: what is still unfinished

Date: 2026-12-29. Updated: 2026-12-30.
Scope: `TODO.md`, `plan.md`, `ROADMAP.md`, `docs/GAP_SWEEP_2026_12_24.md`, `docs/PRODUCTION_READINESS_REPORT.md`.
Method: read each claim, then check the code and the running app.

## 1. Closed by this pass

| Item | Doc claim | State now |
| --- | --- | --- |
| Lint errors | `pnpm lint` had 3 errors in `app/editor/[id].tsx` and `components/code-editor-base.tsx` | 0 errors. Renders no longer write refs; the editor effect no longer calls `setState` synchronously. |
| Keyboard and focus pass | "Keyboard/focus still to test" (TODO, AETHER) | Checked on the five tabs in a signed-in browser: skip link, then the five header actions, then page content, then the tab bar. Every stop showed a focus outline. The shared message box was checked on a post: Tab moves input to Send, Shift+Enter adds a line, Enter sends. |
| Header on every route | GAP_SWEEP: "screen-reader and keyboard pass on every route: MISSING" | Search results, search entry and the snippet editor now render the same `BackBar` as other screens. They had no header or had a one-off back button. |
| One message box | AETHER: every message box should use the same setup | Chat, post detail, live room chat and Miko all render `components/message-composer.tsx`. Miko keeps its pasted-block chips, file chips, uploading chips, edit banner and Stop button through optional props. |
| Miko header controls | Model picker and chat list button were missing on phones | `BackBar` hid its right slot below 720 px. `BackBar` now has `rightOnNarrow`, and Miko uses it. The model pill shrinks and truncates, so it does not overlap the header actions. |
| Library and Book screens | AETHER route migration pending; raw cover hex colours used | `app/library.tsx` and `app/book/[id].tsx` use the shared kit (`Button`, `IconButton`, `Chip`, `Card`, `ProgressBar`, `Segmented`, `SearchField`) and AETHER spacing, radius and colour tokens. Cover colours come from `lib/book-cover.ts` and follow light and dark mode. |
| Live room device access | Pressing camera or microphone showed "permission was denied" | The API header sent `Permissions-Policy: camera=()`; it now sends `camera=(self), microphone=(self)`, and page routes send the same header. Media requests run one at a time so two prompts do not race. A blocked microphone now reports the real error. When the site permission is denied, the lobby shows the unblock steps and a Reload page button. |
| Last raw-colour cleanup | AETHER review listed the editor, error page, not-found page and CodeMirror fallbacks | `app/editor/[id].tsx`, `app/error.tsx` and `app/+not-found.tsx` now use the shared kit and AETHER tokens. The CodeMirror theme uses light token fallbacks and switches its dark flag with the active colour scheme. `app/+html.tsx` keeps its literal theme colours on purpose: it runs before hydration to set the first-paint background and browser theme colour. |

## 2. Still missing (code does not exist)

Grouped from GAP_SWEEP section 2; all rows were re-checked today.

- Accounts: account export, account deletion, admin MFA, step-up auth, session rotation, compromised-account handling.
- Operations: error tracking, security alerts, audit-log retention job, nightly backup workflow, production `0016` grant removal. (An in-house error event recorder exists; alerting and retention do not.)
- Community: moderation appeals, community moderation centre, community home (guidelines, announcements, events, resources), three-panel tablet and desktop workspace.
- Integrations: Discord inbound, GitHub commit and branch views, GitHub teams and membership requests, stickers and GIFs, Google sign-in button in the app.
- Learning: instructor dashboard, course analytics, achievement events in the feed.
- Readers: encrypted offline transfer, resumable downloads, native book reader.
- Verification: end-to-end browser tests, Android and iOS device run, Figma prototype (blocked, no write access).

## 3. Unfinished AETHER work

- The route-by-route visual migration is done. The five tabs, search screens, snippet editor, editor screen, error page, not-found page, chat, messages, live rooms, Miko, Library and Book are done. No raw hex colours remain in app screens except the first-paint theme values in `app/+html.tsx`, which must run before hydration.
- Performance is unchanged. Home loads in about 5 s, Practice in about 3.5 s and Learn in about 2.7 s. The database work (indexes, pool warm-up, query count) is not started.
- Dark theme and the 768, 1024 and 1440 px widths were checked earlier. Keyboard order was checked at 390 px only.

## 4. Next order

1. Database performance work, then measure again.
2. Account export and deletion, which legal work must clear first.
3. Real-device check of live room camera, microphone and speaker; and a Miko model on production so a real chat send can be tested.
