# Design Redesign Verification Note

Date: 2027-01-01
Scope: Phase 4.6 `/live`, Phase 4.10 token sweep, Phase 5 (dark mode), Phase 6 (motion,
accessibility, responsive), Phase 7 (content binding and legacy alias removal), plus the
Home and Community flexBasis fix and the Learn index cleanup.

## Commands run

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | exit 0, no errors |
| `npx expo export --platform web --output-dir web-build` | exit 0, `Exported: web-build` |
| Hallmark sloplint on changed files | 0 FAIL except the known React Native `:focus-visible` false positive (Home, Settings, Live hub, RoomShell, kit). `components/live/*`, Learn, Community: only REFLEX notes. |
| Harness² demo | not run: the harness2 virtual environment is missing after the workspace restore and no model credentials are set. No project agent harness tree exists, so it does not gate UI work. |

## What changed for this pass

- Home and Community: percentage `flexBasis` replaced with `width` plus `flexGrow`
  (Home explore grid, Community space cards, Learn studio grid) so native and web
  both lay out the grid.
- Learn: path numbering uses one `pathOrder` map instead of repeated `indexOf` calls.
- `/live`: hub and room use a dark palette from the primary scale in both themes
  (`components/live/live-theme.ts`). Room shell split into `components/live/room-shell.tsx`
  with a room bar, meeting gallery/speaker/focus views, presentation slide surface and
  filmstrip, code mode, chat panel with Chat and People tabs, a grouped control dock and
  an honest scope caption. Code mode is the `studio` variant of
  `components/live/shared-workspace.tsx`: file explorer, editor tabs, editor, minimap,
  command line, status bar and shared-files bottom panel, all bound to the existing
  room notes and files procedures.
- Phase 5: theme provider and pre-paint script unchanged in shape; the pre-paint script
  now also restores the stored reduce-motion value. `useReducedMotion()` now combines
  the device setting with the stored Settings toggle, and the root stack follows it.
- Phase 6: breakpoints sm 640 / md 768 / lg 1024 / xl 1280; 700 ms page entrance fade;
  active FilterChip and Segmented text inverts with the background; chips do not shrink
  in horizontal rails; contrast tokens fixed (`primaryText`, `onAccent`, light `muted`,
  light `warning`).
- Phase 4.10 token sweep: every screen reads colour from `useColors()` or
  `useDesignColors()` and defines `const C = useDesignColors()` locally. The web code
  editor no longer imports a static light palette. The Android notification channel
  light colour uses the accent token. Only shadows, the Copilot SVG icon fill and the
  web pre-paint CSS use literal colours.
- Phase 7: removed the legacy `C` colour table and unused `DIFFICULTY_TONE` from
  `constants/design.ts`. No screen shows demo names, counts or quotes from the design
  images; Welcome uses real query counts and no longer states a fixed path length.
  Placeholder examples stay as format hints only.

## Visual checks

Session: test account user 1, fresh session, preview URL, Playwright at 390×844,
768×1024 and 1440×900. Screenshots saved in `shots/phase4-6/` and `shots/phase4-10/`
at the chat root.

| Screen | Phone 390 | Tablet 768 | Desktop 1440 | Dark 390 |
| --- | --- | --- | --- | --- |
| Home | earlier pass | earlier pass | `d-light-home.png` | `m-dark-home.png` |
| Learn | `m-light-learn.png` | `t-light-learn.png` | `d-light-learn.png` | `m-dark-learn.png`, `m-dark-learn2.png` |
| Community | `m-light-community.png` | `t-light-community.png` | earlier pass | `m-dark-community2.png` |
| Settings | `m-light-settings.png` | `t-light-settings.png` | `d-light-settings.png` | `m-dark-settings.png` |
| Live hub | `m-light-live.png` | `t-light-live.png` | `d-light-live.png` | `m-dark-live.png` |
| Live pre-join lobby | not checked | not checked | `d-light-lobby.png` | not checked |

Checks made in the browser:
- `document.documentElement.dataset.theme` was `dark` after reload with the stored
  preference, and `body` background was `rgb(15, 17, 21)`.
- `html` had the `reduce-motion` class after reload with the stored toggle on.
- The active Community space chip text was `rgb(15, 17, 21)` on a light chip in dark
  mode (readable after the fix).
- Real data shown: 4 paths, 8 Commons posts, 6 spaces, 2 live rooms, profile `@victor`.

## Admin, platform, builder, editor, chat and messages pass (Phase 4.10 / Phase 7)

Opened at 1440×900 and 390×844 in light and dark mode with the admin test account:
`/admin-centre`, `/platform`, `/platform-staff`, `/course-builder?slug=reverse-engineering`,
`/editor/demo`, `/chat?id=17`, `/messages`. Screenshots are in `shots/phase4-10/`.

Findings fixed:
- Editor: CodeMirror used its light syntax palette in dark mode, so names were blue
  and numbers dark green on the dark surface (about 2:1 contrast). Replaced it with a
  token-based highlight style for both themes. Verified computed colours: dark
  keywords `#EDA090`, numbers `#E7B65F`, text `#F7F6F1` on `#16181D`; light keywords
  `#B04D3A`, numbers `#945A0F` on `#FFFFFF`.
- Platform staff: the user id field had no surface colour or placeholder token. It now
  uses `surface`, `foreground` and `muted`.
- Platform overview: `StatGrid` used a percentage `flexBasis`, which is invalid on
  native. Changed to percentage `width` plus `flexGrow`, like the other grids.

No other layout overflow was found: page `scrollWidth` equalled the viewport width on
all checked routes. Text contrast was readable in both themes. Platform staff shows
many role badges because the roles query returns the full role list; that is data,
not layout.

## Not verified

- The in-room dark surface (meeting gallery, presentation mode, code mode, Chat and
  People panel, control dock) needs a LiveKit token. LiveKit keys are not set on this
  server, so the join step stops at the lobby and the shell was not seen in the browser.
  It typechecks and builds. Someone with LiveKit keys should open a room and check the
  shell on phone and desktop.
- Native builds: the flexBasis fix and the room shell are typechecked only. No
  Android or iOS build was run.
- Tablet and desktop for the pre-join lobby.
- Phase 4.10 token sweep and Phase 7 are complete by code audit. The screens beyond
  the visually checked set (admin, platform, course builder, editor, chat, messages and
  the other member routes) were not opened in the browser in this pass.

## Cleanup

- Test session revoked.
- `.scratchpad/create-session.mjs` removed.
- Browser localStorage theme and reduce-motion values reset.
