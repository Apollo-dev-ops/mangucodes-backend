# Design Palette Implementation Roadmap

Source of truth: the design palette PDF (133 image-only pages, OCR'd to `design_ocr.txt`) plus 7 screenshot captures in `/tmp/scratchpad/shots`. This is a designing session: **no code changes** are made by this document. All screen content comes from the app's own data and services, never from placeholder copy shown in the screenshots (names, counts, quotes in the images are prototype filler).

The design source is a web stack (React, Vite, Tailwind, OKLCH). This app is Expo / React Native with NativeWind, so every colour, font and layout step below includes a React Native translation note.

## 0. Guardrails and decisions to lock before Phase 1

- [ ] 0.1 Confirm scope: visual redesign only. No new routes, no backend procedure changes, no copy taken from the images.
- [ ] 0.2 Resolve open questions from the screenshot reading:
  - [x] 0.2.1 Welcome uses warm paper (global background token is now warm porcelain `#F7F6F1`); practice keeps its own surface.
  - [x] 0.2.2 Code-mode keyword colour resolved: replaced `#f08020` with the design coral accent `#E97862` for palette consistency (code mode ships in Phase 4.6).
  - [x] 0.2.3 Practice "in view" stat binds to `problems.data.total` from the backend (no invented count).
  - [x] 0.2.4 Welcome copy additions added (manifesto sentence and login card subtitle).
- [x] 0.3 Produce the token-mapping table (five 11-step role scales in theme.config.js) (OKLCH role -> hex -> NativeWind token name) as the first deliverable of Phase 1.
- [x] 0.4 Hallmark `sloplint.mjs` and Harness2 kept enabled for every phase; sloplint run on changed screens (kit.tsx, brand-mark.tsx: 1 known React Native false positive).

## Phase 1 — Tokens (colour, type, spacing, motion)

Goal: make the five role scales and the three font families the single source of truth, in both themes, in React Native form.

- [x] 1.1 Fonts: add `@expo-google-fonts/newsreader` and `@expo-google-fonts/instrument-sans`; keep `@expo-google-fonts/jetbrains-mono`. Load all three in `app/_layout.tsx`. Map:
  - `--font-heading` -> Newsreader (page titles, card titles, numerals, quotes)
  - `--font-body` -> Instrument Sans (paragraphs, buttons, inputs, nav labels)
  - `--font-label` -> JetBrains Mono (uppercase micro-labels, metadata, code, counts)
- [x] 1.2 Colour: five 11-step role scales (background, foreground, primary, accent, secondary) in theme.config.js + tailwind.config.js nested scales with five role scales, each with 11 steps (50..950): `background` (warm porcelain), `foreground` (dark navy-ink `#20243B`), `primary` (forest jade, `#174E3D`..`#16A58B`), `accent` (coral, `#E97862` family), `secondary` (cool lilac-grey, `#D9D1F4` family). Convert OKLCH to hex (NativeWind/RN has no OKLCH runtime).
- [x] 1.3 Dark mode: scale inversion for background/foreground via theme provider CSS vars only for `background` and `foreground` (background-950 becomes near-white `0.956`, background-50 becomes deep slate). `primary`, `accent`, `secondary` stay identical in both themes.
- [x] 1.4 Update `constants/design.ts`: F/TYPE updated; C legacy aliases retained: `F` font map, `TYPE` (Newsreader display, Instrument Sans body, JetBrains Mono labels), keep `SPACE`/`SPACING`, `RADIUS`, `MOTION`. Update `C` legacy aliases to the new hex values.
- [x] 1.5 Update `tailwind.config.js`: nested 11-step scales + global.css vars via theme provider and `global.css` so NativeWind exposes the new scales and the `.dark` class flips background/foreground.
- [x] 1.6 Update `docs/DESIGN_SYSTEM.md` sections 1-3 sections 1-3 to the new palette and fonts.
- [ ] 1.7 Keep the honest preview notice on `welcome` while no backend is connected.

Exit criteria: `tsc --noEmit` clean; `npx expo export --platform web` succeeds; theme lab (`app/dev/theme-lab.tsx`) renders new tokens in light and dark.

## Phase 2 — Primitives (`components/kit.tsx`)

Goal: rebuild the shared kit to the new visual contract. One hero (`.panel-ink` = ink slab) per screen is produced by the `ink` card tone.

- [x] 2.1 `PageIntro` added to components/kit.tsx: mono eyebrow (primary-800) + fading rule + optional right meta; serif h1 with one italic emphasis word; description capped at 34rem; action buttons on the text baseline on desktop, stacked on mobile.
- [x] 2.2 `SectionHeading` added to components/kit.tsx: mono eyebrow with 4px dash, display-tight serif h2, optional mono meta, optional right action.
- [x] 2.3 `Pill` / `LevelPill` added to components/kit.tsx: mono uppercase 8.5px chip; LevelPill maps easy/beginner -> primary, medium/intermediate -> accent, hard/advanced -> ink, unrated -> neutral. Only place that decides difficulty colour.
- [x] 2.4 `ProgressBar`: 3px, rounded, accessible, 700ms width transition; tones primary-700 (default), accent-500 (identity card), background-50 (on dark).
- [x] 2.5 `FilterChip` added to components/kit.tsx: pill, `aria-pressed`; active = solid ink pill with light text; idle = paper with hairline; optional trailing count.
- [x] 2.6 `Segmented`: shared tab/segment switcher; paper and ink tones; equal padding, rounded-full shell.
- [x] 2.7 `BrandMark`: club crest with serif "M" fallback and `onError` swap; never a broken image.
- [x] 2.8 `Card` tones: cream, paper, subtle, ink, accent, none, glass (existing): cream, paper, subtle, ink, accent, none. Ink tone = the single `.panel-ink` hero.
- [x] 2.9 `ListRow`, `Avatar` (initials disc), `Dialog`, `BottomSheet`, `Toast`, `Skeleton`, `EmptyState`/`ErrorView`/`LoadingView`, `Screen`, `BackBar`/`BrandHeader`: recoloured to new tokens via `useColors()`/`useDesignColors()`; 44px touch targets retained. Screen content max width set to 1120px; BrandHeader minimum height set to 60px.
- [x] 2.10 `Avatar` initial disc uses accent-400 with dark text on the identity card (me screen).

Exit criteria: sloplint 0 FAIL on kit; all kit variants render in theme lab.

## Phase 3 — Shell

Goal: the app shell matches the design: top bar, side rail, bottom tabs, footer, content widths.

- [x] 3.1 Top bar: sticky 60px frosted BrandHeader; live rooms chip driven by real open-room count, search control, notifications dropdown (real items with kind dots) and account menu (name, handle, form, Profile, Messages, Search, Settings, Sign out).
- [x] 3.2 Side rail (lg+): 236px; numbered nav items 01-05; active item = ink slab; Live rooms shortcut with coral dot and coral-tinted background when live; level card (XP + progress + next level) + streak line linking to profile; footer rule + club line.
- [x] 3.3 Bottom tab bar: floating pill on < lg (rounded, margins, shadow).
- [x] 3.4 Footer on every route except live: "code is a team sport" + Community rules / Settings / "Est. 2024 · Thika, Kenya".
- [x] 3.5 Content max width 1120px (Screen default); desktop aside splits on Home, Community, Profile and Practice (ink "Ready to submit?" slab + weekly board).

## Phase 4 — Screens in member journey order

Content rule: bind every value to app data (tRPC hooks, stores). Never hardcode the names, counts or quotes shown in the design images.

- [x] 4.1 `/welcome` (member entry): two-column grid (1.06fr / 0.94fr); masthead, manifesto with coral marker under "things", auth card (raised, mono "Member account", status chip Open/Sending/Info/Error), pillars, stat bar bound to real counts (`learn.paths`, `practice.problems.total`, open `live.list` rooms). Backend is connected here, so real auth runs.
- [x] 4.2 `/` home: PageIntro with real date eyebrow and streak meta; ContinueCard ink slab (segmented progress, two actions); ExploreGrid 2x2; CommonsList preview; aside standing (XP, level, progress, three stats), live now (real open rooms), upcoming (contest + events). No 7-day bar chart: no per-day activity API exists, so no invented chart.
- [x] 4.3 `/learn`: "you are here" ink strip; subject FilterChip row with visible count; PathCard three states (not started / in progress / expanded outline from `learn.path`); empty state written out; LearnExtras (studio 2x2 grid + resource shelf with coral quote).
- [x] 4.4 `/practice`: stat strip (three cells, serif numerals with hints); search + Filters toggle row; platform/level chips always visible, topic behind Filters toggle in recessed panel; table with solved badge, title + topic, level pill, source, bookmark (local count in header); aside primary-tinted selected-problem card or ink "Ready to submit?" slab; weekly board with "You" row.
- [x] 4.5 `/community`: three views (Activity / Spaces / Members) via FilterChip row; inline composer (collapsed one line, expands with title, body, 600-char counter, space selector, posts through `community.createPost`); single divided feed panel; PostCard; Spaces tinted cards; Members from `commons.profiles.list` with presence dots, search and filters; aside live rooms ink card, spaces list, calendar, house rules ending in italic serif line. No mentor pill: directory data has no staff role.
- [x] 4.6 `/live`: dark in both themes (primary scale only); room bar; meeting mode gallery grid; presentation mode slide surface + filmstrip; code mode (file explorer, tabs, editor, minimap, command line, status bar, bottom panel); chat panel (Chat / People); control dock; honest scope caption. Hub and room use `components/live/live-theme.ts` (dark primary scale, coral live dot). Room shell lives in `components/live/room-shell.tsx`; code mode is the `studio` variant of `shared-workspace.tsx`. The room surface needs a LiveKit join to render; LiveKit is not configured here, so only the hub and pre-join lobby were checked in the browser.
- [x] 4.7 `/me`: identity ink slab (accent-400 disc, XP, coral progress bar, "Keep going", 5-week streak grid); paths bar list; submissions table; 7-bar week chart from `progression.streakCalendar`; badges grid earned vs unearned. Replies/reviews counts are not exposed by the API, so the band shows solved / lessons / streak.
- [x] 4.8 `/settings`: capped 760px; section headings (eyebrow + dash + serif h2) for account, appearance, privacy, connections, data, session, resources; Theme Segmented (Paper/Ink/Device); reduce motion toggle stored in AsyncStorage and applied through `html.reduce-motion`; field rows two-column from 640px.
- [x] 4.9 `not-found`: full-height centred, grid-paper texture, crest, mono "OFF THE MAP", serif "Nothing lives at this address.", attempted path, two actions; outside the shell.
- [x] 4.10 Token sweep of remaining screens (admin, platform, course builder, editor, chat, messages, etc.) so no raw hex or old cobalt remains. Every screen takes colour from `useColors()` or `useDesignColors()`; the notification channel light colour now uses the accent token. Only shadows, the Copilot SVG icon fill, and the web pre-paint CSS keep literal colours.

## Phase 5 — Dark mode

- [x] 5.1 Theme provider stays single (`lib/theme-provider.tsx`); preferences light/dark/system in AsyncStorage `mangucodes.theme.preference.v1`.
- [x] 5.2 Web pre-paint bootstrap in `app/+html.tsx` reads stored preference; no flash. Verified: dark theme applied from localStorage before load (`dataset.theme=dark`, body `rgb(15, 17, 21)`).
- [x] 5.3 Reduced motion: `useReducedMotion()` follows device or stored toggle; root stack follows it; `app/+html.tsx` reads the stored value before paint and disables transitions/animations; manual toggle stored and applied via `reduce-motion` class on `<html>`. Verified: `html.reduce-motion` true after reload with the stored value.
- [x] 5.4 Dark mode contrast: added `primaryText` (`#174E3D` light, `#6BB394` dark), `onAccent` `#20243B`, light `muted` `#5F6478`, light `warning` `#945A0F`; active FilterChip and Segmented text use `colors.background` so it inverts with the theme.

## Phase 6 — Motion, accessibility, responsive

- [x] 6.1 Motion tokens: fast 120ms, control 160ms, surface 220ms, page 320ms; pressed scale + opacity only when reduced motion is off (`styles.pressed`, gated by `useReducedMotion()`); 700ms page entrance fade in `Screen` (instant when reduced motion is on).
- [x] 6.2 Focus rings, keyboard equivalents for hover-only controls, 44px minimum touch targets (Button small 44, chips 44 with `flexShrink: 0`, segments 44, tabs 44, SectionHeader actions 44, password reveal 44).
- [x] 6.3 Breakpoints sm 640, md 768, lg 1024, xl 1280 in `hooks/use-responsive.ts` and `.web.ts`; left rail at lg; mobile tab bar hidden at lg; single-column reading screens capped 760-960px and centred.
- [x] 6.4 Horizontal rails hide the indicator, scroll sideways and use non-shrinking children (chips, stage tiles, filmstrip, live filename strip); wrapping rows use `flexWrap: "wrap"`.
- [x] 6.5 Contrast check: WCAG ratios recomputed for the new token pairs and recorded in `docs/DESIGN_SYSTEM.md`. Fixes: light `muted` `#5F6478`, `onAccent` `#20243B`, light `warning` `#945A0F`, new `primaryText` dark `#6BB394`.

## Phase 7 — Content binding and cleanup

- [x] 7.1 Audit every screen for hardcoded demo names/counts/quotes from the design images; replace with real data or remove. No demo names, counts or quotes remain. Welcome copy no longer states a fixed path length. Input placeholder examples (`e.g. Herman_M`) stay as format hints.
- [x] 7.2 Keep demo data only where backend is not connected, behind the honest preview notice (welcome). Welcome reads real counts from `learn.paths`, `practice.problems` and `live.list`; no demo values remain.
- [x] 7.3 Remove legacy aliases (`cobalt`, `lime`, `C.*` raw hex) from components once migrated; keep `useColors()`/`useDesignColors()` as the only colour access. Removed the `C` colour table and unused `DIFFICULTY_TONE` from `constants/design.ts`; the web code editor uses the theme hook only.

## Phase 8 — Verification

- [x] 8.1 `tsc --noEmit` clean.
- [x] 8.2 `npx expo export --platform web` succeeds.
- [x] 8.3 Hallmark sloplint on all changed screens: 0 FAIL except the known React Native `:focus-visible` false positive (Home, Settings, Live hub, RoomShell, kit). Fixed the real findings: overflow-x clip, em dashes, middle dots.
- [x] 8.4 Visual check in light and dark, at phone (390), tablet (768) and desktop (1440) widths, using real app data. Screens: Welcome, Home, Learn, Community, Settings, Live hub and pre-join lobby. The in-room surface (meeting, presentation, code mode, Chat / People panel) could not be opened because LiveKit is not configured, so it is not visually verified.
- [x] 8.5 Contrast and reduced-motion checks: ratios recorded in `docs/DESIGN_SYSTEM.md`; dark theme and `reduce-motion` class verified in the browser.
- [x] 8.6 Results recorded in `docs/DESIGN_VERIFICATION.md`.

## Out of scope

- Backend or database changes, new routes, new procedures.
- Copying placeholder content from the design images.
- Video or animation assets beyond the existing motion tokens.
- Deploying (only when explicitly requested).
