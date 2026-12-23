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
| P5-01 | High (screen-reader navigation) | `/welcome`, `/forgot-password`, `/courses`, `/support` | Zero heading elements. A screen reader has no heading list and no level to jump between. The visual headline "Learn code. Build things. Together." is styled text only. | Fix the shared `Screen` container and the welcome headline. Done in source: `components/kit.tsx` gives the screen shell `role="main"`, `app/welcome.tsx` gives the headline `role="heading"` with `aria-level={1}` and a label. | Source + typecheck only. Production renders the old build, so the fix is not rendered yet |
| P5-02 | Medium | All screens | Zero `main` / `nav` landmarks in the rendered output. | `role="main"` on the shared `Screen` covers every screen that uses it. Navigation landmarks are not added; the header is a plain view. | Not rendered |
| P5-03 | Medium | `/forgot-password`, `/courses`, `/support` | Their screen titles are also plain text, so P5-01's fix covers the welcome screen only. | Add `role="heading"` with `aria-level={1}` to the title of each remaining screen. Owner action, not done in this pass to keep the change reviewable. | Not retested |
| P5-04 | Low | `/welcome` | Keyboard focus is visible but thin: browser default `1px auto`, no custom ring. | Add a shared focus ring to the pressable primitives. | Not retested |
| P5-05 | Low | Web build | `document.title` is empty on `/welcome`. | Set a per-screen title through Expo Router's `Head`. | Not retested |
| P5-06 | Medium | `/welcome`, 390 px | The three benefit bullets render an empty box instead of the Feather icon in the rendered production build (see `shots/phase5-welcome-390.png`). The icon font does not load in that build. | Confirm the icon font is bundled in the web export; fall back to a text marker when the glyph is missing. | Not fixed — no rendered build to verify against |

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
| Accessibility issues resolved or dispositioned | Partial — P5-01 fixed in source, P5-02…P5-05 recorded with owners |
| Performance baselines exist | Partial — web landing only |
| Material performance defects fixed and retested | Not applicable — none found |
| Network interruption and recovery tested | **Fail** — not tested |
| Dependency findings triaged | Partial — CI evidence only |
| No unresolved Critical or High platform blocker | **Fail** — P5-01 is High for screen-reader users and is fixed only in source |

Phase 5 is **not complete**. The blockers are external: no Android/iOS device
or build environment, and no rendered retest of the accessibility fix.
