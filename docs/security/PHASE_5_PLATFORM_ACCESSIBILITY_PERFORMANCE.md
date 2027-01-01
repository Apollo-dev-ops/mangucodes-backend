# Phase 5 Execution Report — Platform, Accessibility and Performance

Date: 2026-12-23
Repositories: `Apollo-dev-ops/mangucodes-app` (`0d21969` plus the working
changes in `phase-3/reliability-and-operations`), checked against the
production web build at `mangucodes-backend-production.up.railway.app`.

## 1. What was actually run

| Check | Method | Result |
|---|---|---|
| Web rendering, 390 / 768 / 1440 px | Chromium via Playwright against the production web build | No horizontal overflow at any of the three widths |
| Accessible names | Rendered DOM, 17–25 controls per screen | 0 controls without a name on `/welcome`, `/forgot-password`, `/courses`, `/support` |
| Touch targets | Rendered bounding boxes | 0 controls under 44×44 px on `/welcome` |
| Document language | `<html lang>` | `en` |
| Images | `img:not([alt])` | 0 |
| Keyboard focus | One `Tab` on `/welcome` | Focus moved to "Sign in"; computed outline `1px auto` |
| Headings and landmarks | `h1…h3`, `main`, `nav` counts | **0 headings and 0 landmarks on every public screen tested** |
| Form labels | `input.labels` / `aria-label` | The one input on `/forgot-password` is labelled |
| Performance, `/welcome` | 3 cold navigations, mobile viewport | TTFB 89–128 ms, DOMContentLoaded 247–302 ms, load 248–303 ms, 23 requests |
| `/api/health` | `fetch` from the page | 200 in 93 ms, `X-Request-Id` present |
| `/api/ready` | `fetch` from the page | 404 — the endpoint is on this branch and not deployed |
| Typecheck | `tsc --noEmit` in the app repo | exit 0 |
| Lint | `expo lint` | exit 0 |
| Tests | `vitest run --fileParallelism=false` | 44 files, 428 tests pass, exit 0 |
| Dependency audit | `npm audit --omit=dev` locally | **Not verified** — the command produced no usable report in this environment; the last CI security job (run `51189564146`) is green |

## 2. Findings

| ID | Severity | Screen | Observed | Correction | Retest |
|---|---|---|---|---|---|
| P5-00 | Medium | Web export | `expo export` stops at `_ws(...).WebSocketServer is not a constructor`. The lockfile pins `ws@7.5.14`, and `@expo/cli` calls the `ws` 8 export name. | **Not fixed in the repo.** The export ran only with a session-only in-memory alias (`ws.WebSocketServer = ws.Server`). A lasting fix needs an owner decision on the `ws` pin. | Reproduced twice |
| P5-01 | High (screen-reader navigation) | `/welcome`, `/forgot-password`, `/courses`, `/support` | Zero heading elements. A screen reader has no heading list and no level to jump between. The visual headline "Learn code. Build things. Together." is styled text only. | Fix the shared `Screen` container and the welcome headline. Done in source: `components/kit.tsx` gives the screen shell `role="main"`, `app/welcome.tsx` gives the headline `role="heading"` with `aria-level={1}` and a label. | **Rendered on the local export**: 1 level-1 heading on `/welcome`, `/forgot-password` ("Reset password."), `/about` ("ManguCodes"), `/legal`, `/support`, `/discover`, `/library`, `/courses`, `/events`, `/contests`, and on the tab screens `/learn`, `/practice`, `/community` |
| P5-02 | Medium | All screens | Zero `main` / `nav` landmarks in the rendered output. | `role="main"` on the shared `Screen` covers every screen that uses it. Navigation landmarks are not added; the header is a plain view. | **Rendered**: 1 `main` landmark on each public screen tested (2 when a screen in the stack stays mounted under the new one) |
| P5-03 | Medium | `/forgot-password`, `/courses`, `/support` | Their screen titles are also plain text, so P5-01's fix covers the welcome screen only. | Done in source: `Txt` now takes `level={1}`, which sets `role="heading"` and `aria-level={1}`. Applied to the title of every public screen and of the four tab screens. | **Rendered**: every screen in the list for P5-01 shows its own level-1 heading |
| P5-04 | Low | `/welcome` | Keyboard focus is visible but thin: browser default `1px auto`, no custom ring. | Add a shared focus ring to the pressable primitives. | Not retested |
| P5-05 | Low | Web build | `document.title` is empty on `/welcome`. | Set a per-screen title through Expo Router's `Head`. | Not retested |
| P5-06 | Medium | `/welcome`, 390 px | The three benefit bullets render an empty box instead of the Feather icon in the rendered production build (see `shots/phase5-welcome-390.png`). The icon font does not load in that build. | Cause found: the build that was served had no font files at all, so the Feather font was never fetched. A fresh `expo export` writes `assets/node_modules/@expo/vector-icons/.../Feather.ttf`. The icons are `book-open`, `code` and `users`. | **Rendered**: `document.fonts` reports `feather:loaded`, 22 icon nodes use the font, and `shots/phase5-welcome-390-fixed.png` shows all three glyphs |

No contrast measurement was made. Contrast needs a pixel or computed-colour
check on the real theme; it is not claimed. No screen-reader output was tested
with VoiceOver or TalkBack. No native build was run.

## 3. Platform matrix

| Environment | Installation | Auth | Session restore | Deep links | Keyboard | Background/foreground | Result |
|---|---|---|---|---|---|---|---|
| Web (Chromium, 390/768/1440) | n/a | sign-in form renders | not exercised | direct URL load works (`/forgot-password`, `/courses`, `/support` return the screen) | one Tab step tested | n/a | PARTIAL — rendering and route access verified, sign-in not completed |
| Android | Not available in this environment | — | — | — | — | — | **BLOCKED** — no device or emulator; no APK build attempted |
| iOS | Not available (no macOS/Xcode) | — | — | — | — | — | **BLOCKED** |

No Android or iOS readiness is claimed. The mandate's native checks need a
physical device, and this environment has none.

## 4. Performance baseline

Measured once, on the production web build, mobile viewport, from the cloud
browser (so the network path includes that browser's location):

| Metric | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| TTFB | 128 ms | 89 ms | 92 ms |
| DOMContentLoaded | 291 ms | 302 ms | 247 ms |
| Load | 294 ms | 303 ms | 248 ms |
| Requests | 23 | 23 | 23 |
| Transferred | ~7 KB | ~7 KB | ~7 KB |

The transfer figure is small because the assets were cached across runs. This
is a landing-screen baseline only. No baseline exists for cold app start on a
device, large message history, search, lesson load, upload or download. Do not
read this table as application performance.

## 5. Network resilience

Not tested in this phase. No offline, throttled or reconnect run was made, and
no claim is made that messages survive a disconnect. The client's sign-in gate
did render a clear "Sign-in required" state when the static server had no API,
which shows the shell fails closed rather than pretending success; that is one
observation, not a resilience test.

## 6. Dependency findings

- App CI run `51189564146` is green, including the security job.
- The earlier AETHER remediation removed the high and critical advisories in
  production dependencies (documented in `docs/AETHER_PHASE_5_AUDIT.md`).
- This pass could not produce a fresh local audit report. No number from an
  earlier run is repeated here as current.
- No dependency was upgraded in this phase.

## 7. Phase 5 exit gate

| Gate | Result |
|---|---|
| Critical supported-platform journeys tested | **Fail** — web only, and sign-in was not completed; no device |
| Native verification has device evidence | **Fail** — no device available |
| Accessibility issues resolved or dispositioned | Partial — P5-01, P5-02 (main landmark), P5-03 and P5-06 fixed and rendered; navigation landmarks (P5-02), focus ring (P5-04) and page titles (P5-05) still open |
| Performance baselines exist | Partial — web landing only |
| Material performance defects fixed and retested | Not applicable — none found |
| Network interruption and recovery tested | **Fail** — not tested |
| Dependency findings triaged | Partial — CI evidence only |
| No unresolved Critical or High platform blocker | Partial — P5-01 is fixed and rendered on the local export; it is not yet in a deployed build |

Phase 5 is **not complete**. The blockers are external: no Android/iOS device
or build environment, and no rendered retest of the accessibility fix.

## 8. Closure update — 2026-12-23: rendered retest

A fresh web export was built from the current app source and served from the
local build. Chromium loaded 14 public routes. This section supersedes the
P5-04 and P5-05 rows in §2 and the accessibility rows in §7.

| Route | `document.title` | `main` | own level-1 heading | nav / tablist | overflow |
|---|---|---|---|---|---|
| `/welcome` | Welcome · ManguCodes | 2 | “Learn code. Build things. Together.” | 1 / 1 | none |
| `/forgot-password` | Reset password · ManguCodes | 2 | “Reset password.” | 2 / 1 | none |
| `/about` | About · ManguCodes | 2 | “ManguCodes” | 2 / 1 | none |
| `/legal` | Legal · ManguCodes | 2 | “The fine print.” | 2 / 1 | none |
| `/support` | Support · ManguCodes | 2 | “Support.” | 2 / 1 | none |
| `/discover` | Discover · ManguCodes | 2 | “Discover.” | 2 / 1 | none |
| `/library` | Library · ManguCodes | 2 | “Your books” | 2 / 1 | none |
| `/courses` | Courses · ManguCodes | 2 | “A full programme.” | 2 / 1 | none |
| `/events` | Events · ManguCodes | 2 | “Events.” | 2 / 1 | none |
| `/contests` | Contests · ManguCodes | 1 | “Contests.” | 1 / 1 | none |
| `/learn` | Learn · ManguCodes | 1 | “Learn by doing.” | 1 / 1 | none |
| `/practice` | Practise · ManguCodes | 1 | “Practise.” | 1 / 1 | none |
| `/community` | Connect · ManguCodes | 1 | “The Commons.” | 1 / 1 | none |

`/` redirected a guest to `/welcome`. Two `main` elements appear when the tab
screen stays mounted under an opened screen; each route still has exactly one
`main` for its own content (the last one), and the totals are recorded as they
were measured.

What changed in source:

| Finding | Change | Rendered result |
|---|---|---|
| P5-02 | `role="navigation"` and `aria-label="Main navigation"` on `BrandHeader`; `role="navigation"` on `BackBar` | `nav` on every route; the tab bar adds a `tablist` |
| P5-04 | `focusRing()` in `Button`, `IconButton`, `Chip`, `ListRow` (box shadow, because React Native Web 0.21 drops `outlineStyle`) | focused “Sign in” and “Browse as a guest” show `box-shadow: 0 0 0 2px` in the primary colour |
| P5-05 | `Head` from `expo-router/head` inside the shared `Screen`, with a route→title map | a title on every route tested |
| P5-06 | fresh export with the font assets | `feather:loaded` true, 22 icon nodes on the font, screenshot at `shots/phase5-welcome-390-final.png`; no overflow at 390, 768 or 1440 px |

Updated exit gate:

| Gate | Result |
|---|---|
| Critical supported-platform journeys tested | **Fail** — web only; sign-in not completed; no device |
| Native verification has device evidence | **Fail** — no device available |
| Accessibility issues resolved or dispositioned | **Pass for P5-01…P5-06**, with rendered evidence; contrast and screen-reader output still not measured |
| Performance baselines exist | Partial — web landing only |
| Material performance defects fixed and retested | Not applicable |
| Network interruption and recovery tested | **Fail** — not tested |
| Dependency findings triaged | Partial — CI evidence only |
| No unresolved Critical or High platform blocker | Partial — P5-00 (export `ws`) is still blocked on a lockfile decision |

Not measured, therefore not claimed: colour contrast, VoiceOver/TalkBack
output, keyboard traversal of a full screen, reduced motion, and native
rendering.

## 9. Closure update — 2026-12-30: P5-00 export and recovery check

| Gate item | Result | Evidence |
|---|---|---|
| P5-00 `expo export` failure | **CLOSED on the current install.** Plain `npx expo export --platform web --output-dir /tmp/web-export-ws-test` exits 0 and writes the route set. `@expo/cli` resolves its own nested `ws@8.18.3`; the root has `ws@7.5.10`. No lockfile change was needed. | Command run in this workspace. A clean install from the lockfile was not rerun. |
| Network interruption and recovery | **Server-side recovery verified.** The transport is the authorised tRPC poll (no Supabase Realtime subscription for private chat). A new integration test sends messages while the reader is offline and proves the next poll returns them in order with no duplicates, and an idempotent resend does not add a copy. | `tests/phase4-concurrency-settings.test.ts` — "polling recovery after a disconnect" passes. A device-level network drop is still not tested. |
| Accessibility | P5-01…P5-06 stay closed from §8. Colour contrast is now computed from the tokens. One failure was found and fixed: light `muted` was `#7C8E9C` (3.07:1 on `#F1F4F7`); it is now `#5B6775` (5.22:1 on `#F1F4F7`, 4.91:1 on `#E9EDF3`, 4.73:1 on the hover surface). Dark muted `#9298AB` is 6.27:1 on the dark surface. Screen-reader output is still not tested with VoiceOver/TalkBack. | WCAG relative-luminance calculation; token change in `theme.config.js` and `constants/design.ts`; documented in `docs/DESIGN_SYSTEM.md`. A fresh web export exits 0. No new Chromium screenshot was taken. |
| Native platforms | Still **BLOCKED**: no Android or iOS device or build environment. | Unchanged. |
| Performance baselines | Web landing baseline from §4. No new baseline was measured in this round. | Unchanged. |
| Dependency audit | Ran `npm audit --omit=dev`. Fixed high advisories: `node-forge` 1.4.4 → 1.7.0 (via `pnpm.overrides`), tRPC 11.7.2 → 11.37.2, `drizzle-orm` 0.44.7 → 0.45.4. Before: 13 advisories (7 high). After: 8 advisories, 2 high. The 2 high are `css-select` and `domutils` under `react-native-svg@15.16.0`; the fixed versions need a major `css-select` change that `react-native-svg` does not declare. `npm audit` also reports 6 moderate advisories in Expo tooling packages. | `npm audit --omit=dev`; `pnpm install --frozen-lockfile` succeeds; `tsc --noEmit` exits 0; full suite 102 files / 821 tests pass. |

Updated exit gate: the code-verifiable Phase 5 items pass (accessibility
rendered fixes, P5-00 export, server-side recovery). The native-device gate and
the unmeasured contrast/screen-reader checks still fail or remain partial, so
Phase 5 is **not complete** on device evidence.
