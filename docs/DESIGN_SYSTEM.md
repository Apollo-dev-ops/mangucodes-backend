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
| `background` | `#F1F4F7` | `#08080B` | App background |
| `surface` | `#FFFFFF` | `#15161D` | Cards, inputs, bars |
| `surfaceSecondary` | `#E9EDF3` | `#20212A` | Subtle surface, tracks, grouped controls |
| `elevated` | `#FFFFFF` | `#20212A` | Raised surface |
| `foreground` | `#08080B` | `#FFFFFF` | Primary text |
| `secondaryText` | `#616164` | `#BFC3DC` | Secondary text |
| `mutedText` | `#616164` | `#9298AB` | Muted metadata |
| `muted` | `#5B6775` | `#9298AB` | Quiet metadata and caption text |
| `border` | `#D9DEE7` | `#343746` | Lines and borders |
| `primary` | `#1525C5` | `#A9B4FF` | Accent, links, selected state |
| `primaryHover` | `#101DA5` | `#E9ECFF` | Accent hover / pressed |
| `accentSurface` | `#E9ECFF` | `#202A60` | Soft accent background |
| `deepTeal` | `#135E71` | `#4C9EAA` | Editorial teal accent |
| `success` | `#19765E` | `#68C6A1` | Success |
| `warning` | `#A66A19` | `#E7B65F` | Warning |
| `error` | `#B84754` | `#E17B87` | Danger / error |
| `codeBackground` | `#15161D` | `#0E0F14` | Code blocks and editor |

Status always pairs colour with text or an icon. Colour is never the only signal.

### Contrast check

Computed with the WCAG relative-luminance formula.

| Pair | Ratio | Result |
| --- | --- | --- |
| Light `foreground` `#08080B` on `background` `#F1F4F7` | 18.4:1 | AAA |
| Light `secondaryText` `#616164` on `background` `#F1F4F7` | 5.6:1 | AA |
| Light `onPrimary` `#FFFFFF` on `primary` `#1525C5` | 9.3:1 | AAA |
| Light `success` `#19765E` on `surface` `#FFFFFF` | 5.4:1 | AA |
| Light `error` `#B84754` on `surface` `#FFFFFF` | 5.0:1 | AA |
| Dark `foreground` `#FFFFFF` on `background` `#08080B` | 20.2:1 | AAA |
| Dark `secondaryText` `#BFC3DC` on `surface` `#15161D` | 9.9:1 | AAA |
| Dark `onPrimary` `#08080B` on `primary` `#A9B4FF` | 9.7:1 | AAA |
| Dark `mutedText` `#9298AB` on `surface` `#15161D` | 6.0:1 | AA |
| Dark `primary` `#A9B4FF` on `accentSurface` `#202A60` | 6.7:1 | AA |
| Light `muted` `#5B6775` on `background` `#F1F4F7` | 5.2:1 | AA |
| Light `muted` `#5B6775` on `surfaceSecondary` `#E9EDF3` | 4.9:1 | AA |

Muted text was changed from `#7C8E9C` (about 3.1:1 on light) to `#5B6775`
(5.2:1 on light background, 4.7:1 on the hover surface) so caption and
metadata text meets WCAG AA in light theme. Dark theme muted `#9298AB` is
6.3:1 on the dark surface.

## 2. Typography

Interface font: **DM Sans**. Display and editorial headings: **Space Grotesk**.
Code: **JetBrains Mono**. Fonts load in `app/_layout.tsx`.

| Style | Token | Size / line height | Font |
| --- | --- | --- | --- |
| Display | `display` | 32 / 40 | Space Grotesk 700 |
| H1 | `h1` | 28 / 36 | Space Grotesk 700 |
| H2 | `h2` | 24 / 32 | Space Grotesk 700 |
| H3 | `h3` | 20 / 28 | Space Grotesk 700 |
| H4 | `h4` | 18 / 26 | Space Grotesk 700 |
| Body large | `bodyLarge` | 16 / 24 | DM Sans 400 |
| Body | `body` | 14 / 22 | DM Sans 400 |
| Body small | `caption` | 12 / 18 | DM Sans 400 |
| Label | `label` | 10 / 14, uppercase | DM Sans 600 |
| Code | `code` / `mono` | 13 / 20 | JetBrains Mono 400 |

Use `<Txt variant="...">` from `components/kit.tsx`. Keep one H1/H2 per view.
Limit paragraph line length to about 560–680 px.

## 3. Spacing, radius and motion

- Spacing scale: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 px (`SPACE` / `SPACING`).
- Radius: small 6, medium 10, large 14, extra large 18, pill 999 (`RADIUS`).
- Motion: `MOTION.fast` 120 ms, `control` 160 ms, `surface` 220 ms, `page` 320 ms.
- Pressed controls use a small scale and opacity change only when reduced motion is off.
- `useReducedMotion()` and the root stack follow the device reduced-motion setting.
- `app/+html.tsx` disables CSS transitions and animations for reduced motion on web.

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

- Phone: bottom tab bar with Home, Learn, Practise, Commons and Profile.
  Library stays reachable from Learn and Profile.
- Tablet: bottom tabs plus two-column content grids where space allows
  (Learn paths, Profile, Home).
- Desktop (width above 1023 px): left sidebar with the same five tabs,
  236 px wide. Screen content is centered and capped.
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
