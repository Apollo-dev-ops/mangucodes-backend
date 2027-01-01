# ManguCodes 2.0 Design System

This document explains the visual system used across the ManguCodes app.
All UI colour comes from one token file: `theme.config.js`.
All spacing, radius, typography and font names come from `constants/design.ts`.

## 1. Colour tokens

Tokens are semantic. Each token has a light and a dark value.
Use tokens through `useColors()` or the legacy aliases in `useDesignColors()`.
Do not add raw hex values in screens.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `background` | `#F7F6F1` | `#0F1115` | App background (warm porcelain) |
| `surface` | `#FFFFFF` | `#16181D` | Cards, inputs, bars |
| `surfaceSecondary` | `#EFEDE6` | `#1E2026` | Subtle surface, tracks, grouped controls |
| `elevated` | `#FFFFFF` | `#1E2026` | Raised surface |
| `foreground` | `#20243B` | `#F7F6F1` | Primary text (navy ink) |
| `secondaryText` | `#5A5F73` | `#A8ABB8` | Secondary text |
| `mutedText` | `#5A5F73` | `#9A9FAE` | Muted metadata |
| `muted` | `#5F6478` | `#9A9FAE` | Quiet metadata and caption text |
| `border` | `#E5E2D9` | `#2A2E38` | Lines and borders |
| `primary` | `#174E3D` | `#174E3D` | Brand fills, actions (forest jade) |
| `primaryText` | `#174E3D` | `#6BB394` | Primary text, icons and focus borders. Lifts to primary-400 in dark. |
| `primaryHover` | `#133F31` | `#133F31` | Accent hover / pressed |
| `accentSurface` | `#E3EFE9` | `#1A2E26` | Soft accent background |
| `accent` | `#E97862` | `#E97862` | Live signal, coral moment. Text on accent uses `onAccent` `#20243B`. |
| `secondary` | `#D9D1F4` | `#D9D1F4` | Supporting surfaces (cool lilac) |
| `deepTeal` | `#135E71` | `#4C9EAA` | Editorial teal accent |
| `success` | `#19765E` | `#68C6A1` | Success |
| `warning` | `#945A0F` | `#E7B65F` | Warning |
| `error` | `#B84754` | `#E17B87` | Danger / error |
| `codeBackground` | `#15161D` | `#0E0F14` | Code blocks and editor |

Status always pairs colour with text or an icon. Colour is never the only signal.

### Contrast check

Computed with the WCAG relative-luminance formula against the tokens in `theme.config.js`.

| Pair | Ratio | Result |
| --- | --- | --- |
| Light `foreground` `#20243B` on `background` `#F7F6F1` | 14.09:1 | AAA |
| Light `secondaryText` `#5A5F73` on `background` `#F7F6F1` | 5.85:1 | AA |
| Light `muted` `#5F6478` on `surface` `#FFFFFF` | 5.86:1 | AA |
| Light `muted` `#5F6478` on `background` `#F7F6F1` | 5.42:1 | AA |
| Light `onPrimary` `#F7F6F1` on `primary` `#174E3D` | 8.85:1 | AAA |
| Light `primaryText` `#174E3D` on `background` `#F7F6F1` | 8.85:1 | AAA |
| Light `primaryText` `#174E3D` on `accentSurface` `#E3EFE9` | 8.11:1 | AAA |
| Light `onAccent` `#20243B` on `accent` `#E97862` | 5.32:1 | AA |
| Light `success` `#19765E` on `surface` `#FFFFFF` | 5.53:1 | AA |
| Light `warning` `#945A0F` on `surface` `#FFFFFF` | 5.63:1 | AA |
| Light `warning` `#945A0F` on `warningSurface` `#F8EDDD` | 4.87:1 | AA |
| Light `error` `#B84754` on `surface` `#FFFFFF` | 5.16:1 | AA |
| Dark `foreground` `#F7F6F1` on `background` `#0F1115` | 17.46:1 | AAA |
| Dark `secondaryText` `#A8ABB8` on `surface` `#16181D` | 7.77:1 | AAA |
| Dark `mutedText` `#9A9FAE` on `surface` `#16181D` | 6.72:1 | AA |
| Dark `primaryText` `#6BB394` on `background` `#0F1115` | 7.65:1 | AAA |
| Dark `primaryText` `#6BB394` on `accentSurface` `#1A2E26` | 5.81:1 | AA |
| Dark `success` `#68C6A1` on `surface` `#16181D` | 8.61:1 | AAA |
| Dark `warning` `#E7B65F` on `surface` `#16181D` | 9.52:1 | AAA |
| Dark `error` `#E17B87` on `surface` `#16181D` | 6.24:1 | AA |
| Live `primary-50` `#E8F2ED` on `primary-950` `#071A14` | 15.73:1 | AAA |
| Live `primary-200` `#B7D9CB` on `primary-900` `#0F3427` | 8.96:1 | AAA |
| Live `primary-300` `#93C7B0` on `primary-900` `#0F3427` | 7.16:1 | AAA |
| Live `primary-400` `#6BB394` on `primary-900` `#0F3427` | 5.52:1 | AA |
| Live `primary-50` `#E8F2ED` on `primary-600` `#2E7A62` | 4.50:1 | AA |
| Live `primary-950` `#071A14` on `error` `#E17B87` | 6.33:1 | AA |

Changes made after this check:

- Light `muted` changed from `#8A8F9E` (3.23:1 on white) to `#5F6478` (5.86:1)
  so quiet metadata passes WCAG AA in light theme.
- `onAccent` changed from `#FFFFFF` (2.87:1 on coral) to `#20243B` (5.32:1).
- Light `warning` changed from `#A66A19` (4.47:1 on white, 3.86:1 on its surface)
  to `#945A0F` (5.63:1 and 4.87:1).
- Added `primaryText`: `#174E3D` in light, `#6BB394` in dark. The raw `primary`
  token stays identical in both themes for fills, but text, icons and focus
  borders use `primaryText` so dark mode keeps 7.65:1 on the background.
- Live room surfaces always use the dark primary scale, so they have the same
  contrast in both themes.

## 2. Typography

Interface font: **Instrument Sans**. Display and editorial headings: **Newsreader**.
Code: **JetBrains Mono**. Fonts load in `app/_layout.tsx`.

| Style | Token | Size / line height | Font |
| --- | --- | --- | --- |
| Display | `display` | 32 / 40 | Newsreader 700 |
| H1 | `h1` | 28 / 36 | Newsreader 700 |
| H2 | `h2` | 24 / 32 | Newsreader 700 |
| H3 | `h3` | 20 / 28 | Newsreader 700 |
| H4 | `h4` | 18 / 26 | Newsreader 700 |
| Body large | `bodyLarge` | 16 / 24 | Instrument Sans 400 |
| Body | `body` | 14 / 22 | Instrument Sans 400 |
| Body small | `caption` | 12 / 18 | Instrument Sans 400 |
| Label | `label` | 10 / 14, uppercase | Instrument Sans 600 |
| Code | `code` / `mono` | 13 / 20 | JetBrains Mono 400 |

Use `<Txt variant="...">` from `components/kit.tsx`. Keep one H1/H2 per view.
Limit paragraph line length to about 560–680 px.

## 3. Spacing, radius and motion

- Spacing scale: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 px (`SPACE` / `SPACING`).
- Radius: small 6, medium 10, large 14, extra large 18, pill 999 (`RADIUS`).
- Motion: `MOTION.fast` 120 ms, `control` 160 ms, `surface` 220 ms, `page` 320 ms.
- Pressed controls use a small scale (0.985) and opacity (0.86) change only when reduced motion is off.
- `useReducedMotion()` is true when the device asks for less motion or the stored
  Settings toggle is on; the root stack and kit controls follow it.
- Page entrance: 700 ms opacity fade in `Screen`; reduced motion shows the page at once.
- `app/+html.tsx` reads the stored theme and reduce-motion values before first paint
  and disables CSS transitions and animations when reduce-motion is on.

## 4. Shared components (`components/kit.tsx`)

| Component | Notes |
| --- | --- |
| `Button` | Variants: primary, secondary, outline, ghost, destructive. States: default, focus, pressed, disabled, loading. |
| `IconButton` | 44×44 touch target. Tones: default, ghost, accent, danger. |
| `Field` | Text input with label, hint, error, password reveal, focus ring. |
| `SearchField` | Search input with icon and clear action. |
| `Select` | Trigger that opens a `BottomSheet` option list. |
| `Segmented` | Single-choice control group (tabs with a filled active state). |
| `Tabs` | Underline tabs with optional counts. |
| `Chip` | Filter chip. `active` sets `accessibilityState.selected`. |
| `Badge` | Non-interactive status label with optional dot. |
| `Card` | Surface with border, radius 14. Tones: cream, paper, subtle, ink, accent, none. |
| `ListRow` | Compact content row with icon/leading, title, subtitle, meta, trailing. |
| `ProgressBar` | Accessible progress element. |
| `Avatar` | Emoji or initial avatar. |
| `Dialog` | Centered modal with title, close button and footer actions. |
| `BottomSheet` | Slide-up modal sheet. |
| `Toast` | Inline alert message. |
| `Pagination` | Previous / Next with page counter. |
| `Skeleton` | Loading placeholder. |
| `EmptyState` / `ErrorView` / `LoadingView` | Standard screen states. |
| `Screen` | Safe area plus centered responsive content width. |
| `BackBar` / `BrandHeader` | Shared navigation bars. |

Every interactive component reports focus, pressed, disabled and selected state
to accessibility services. Touch targets are at least 44 px.

## 5. Navigation and responsive layout

- Breakpoints (`hooks/use-responsive.ts` and `.web.ts`): sm 640, md 768, lg 1024, xl 1280.
- Phone (below 640 px): bottom tab bar with Home, Learn, Practise, Commons and Profile.
  Library stays reachable from Learn and Profile.
- Tablet (640 to 1023 px): bottom tabs plus two-column content grids where space allows
  (Learn paths, Profile, Home).
- Desktop (1024 px and above): left sidebar with the same five tabs,
  236 px wide. Screen content is centered and capped.
- Single-column reading screens (Settings, Notifications, Reminders, Library, Chat,
  Search, Study, Courses) cap their content at 760 to 960 px and center it.
- Horizontal rails (chips, filenames, filmstrip) scroll sideways and their children
  do not shrink. Wrapping rows use `flexWrap: "wrap"`.
- Live rooms use a full-height dark surface in both themes, with the primary scale
  and coral only for the live signal.
  Home and Commons use a two-column layout with a contextual side column.
  Profile uses identity and menu columns.
- Content gutters: 16 px phone, 24 px tablet and desktop.

## 6. Theme behaviour

- One provider: `lib/theme-provider.tsx`. Do not add another.
- Preferences: `light`, `dark`, `system`, stored in AsyncStorage under
  `mangucodes.theme.preference.v1`.
- Web reads the stored preference before first paint (`app/+html.tsx`) to avoid a
  flash of the wrong theme.
- Both native and web `useColorScheme()` read the shared theme provider.
- Theme selection lives in Settings → Appearance.

## 7. Adding or changing a screen

1. Use `Screen`, `Txt`, `Card`, `ListRow`, `Button` and the other kit parts.
2. Read colours from `useDesignColors()` / `useColors()`. Never import the static
   `C` from `constants/design.ts` in a component.
3. Put main content in one surface and use dividers or `ListRow` instead of
   stacking cards inside cards.
4. Use `SearchField`, `Tabs`, `Badge` and `Chip` for filtering and status.
5. Check light mode, dark mode, phone width and desktop width.
6. On a `primary` / `cobalt` fill, text and icons use `onPrimary` (`onAccent`).
   Never use `ink` on an accent fill: in dark mode the accent is light.
7. Touch targets: every button, chip, segment, tab, list icon and progress
   control is at least 44 px tall. That includes `Button small` (44), chips
   (44), segments (44), tabs (44), `SectionHeader` actions (44) and the
   password reveal button (44 wide) in `components/kit.tsx`.
7. Cap single-column reading screens at 880–960 px on desktop and center them.
8. Markdown and other shared components must read colours from the theme hook,
   not from a module-level palette.
