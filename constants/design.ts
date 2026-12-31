/**
 * ManguCodes 2.0 design tokens.
 * Semantic colours live in theme.config.js and expose light/dark values.
 * This file holds static light aliases (kept for legacy consumers), fonts,
 * spacing, radius, typography and motion scales used by every screen.
 */
export const C = {
  ink: "#08080B",
  inkSoft: "#616164",
  paper: "#F1F4F7",
  cream: "#FFFFFF",
  white: "#FFFFFF",
  lime: "#1525C5",
  limeSoft: "#E9ECFF",
  cobalt: "#1525C5",
  cobaltSoft: "#E9ECFF",
  muted: "#5B6775",
  faint: "#5B6775",
  line: "#D9DEE7",
  lineDark: "#D9DEE7",
  code: "#15161D",
  codeText: "#F1F4FA",
  red: "#B84754",
  redSoft: "#F9E6E9",
  amber: "#A66A19",
  amberSoft: "#F8EDDD",
  green: "#19765E",
  greenSoft: "#E2F2EC",
  terracotta: "#135E71",
  ochre: "#A66A19",
} as const;

export const F = {
  display: "SpaceGrotesk_700Bold",
  displayMedium: "SpaceGrotesk_500Medium",
  displayLight: "SpaceGrotesk_400Regular",
  serif: "SpaceGrotesk_600SemiBold",
  italic: "SpaceGrotesk_500Medium",
  sans: "DMSans_600SemiBold",
  sansRegular: "DMSans_400Regular",
  sansMedium: "DMSans_500Medium",
  sansBold: "DMSans_600SemiBold",
  sansHeavy: "DMSans_700Bold",
  mono: "JetBrainsMono_400Regular",
  monoMedium: "JetBrainsMono_500Medium",
  monoBold: "JetBrainsMono_700Bold",
} as const;

/** Spacing scale: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64. */
export const SPACE = { xxs: 4, xs: 8, sm: 12, md: 16, lg: 24, xl: 32, xxl: 48, xxxl: 64 } as const;
export const SPACING = [0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64] as const;

/** Corner radii: small 6, medium 10, large 14, extra large 18, pill 999. */
export const RADIUS = { sm: 6, md: 10, lg: 14, xl: 18, pill: 999 } as const;

/** Typography scale. Each entry is size / line height in px. */
export const TYPE = {
  display: { fontSize: 32, lineHeight: 40 },
  h1: { fontSize: 28, lineHeight: 36 },
  h2: { fontSize: 24, lineHeight: 32 },
  h3: { fontSize: 20, lineHeight: 28 },
  h4: { fontSize: 18, lineHeight: 26 },
  bodyLarge: { fontSize: 16, lineHeight: 24 },
  body: { fontSize: 14, lineHeight: 22 },
  bodySmall: { fontSize: 12, lineHeight: 18 },
  label: { fontSize: 10, lineHeight: 14 },
  code: { fontSize: 13, lineHeight: 20 },
} as const;

export const MOTION = { fast: 120, control: 160, surface: 220, page: 320 } as const;

export type AvatarSpec = { emoji: string; bg: string };

const AVATARS: Record<string, AvatarSpec> = {
  bot: { emoji: "🤖", bg: "#E8E7F5" },
  brain: { emoji: "🧠", bg: "#E7DDF5" },
  zap: { emoji: "⚡", bg: "#FBF0D6" },
  bug: { emoji: "🐛", bg: "#E5F0EA" },
  code: { emoji: "💻", bg: "#E8E7F5" },
  rocket: { emoji: "🚀", bg: "#F9E7E0" },
  moon: { emoji: "🌙", bg: "#E7DDF5" },
  star: { emoji: "✶", bg: "#FBF0D6" },
  fox: { emoji: "🦊", bg: "#F9E7E0" },
  owl: { emoji: "🦉", bg: "#F4E9D3" },
  wave: { emoji: "👋", bg: "#FBF0D6" },
  leaf: { emoji: "🌿", bg: "#E5F0EA" },
};

export const AVATAR_KEYS = Object.keys(AVATARS);

export function avatarFor(key?: string | null): AvatarSpec {
  return AVATARS[key ?? "bot"] ?? AVATARS.bot;
}

export const STAFF_LABEL: Record<string, string | null> = {
  mentor: "Mentor",
  moderator: "Moderator",
  none: null,
};

export const DIFFICULTY_TONE: Record<string, { bg: string; fg: string }> = {
  easy: { bg: C.greenSoft, fg: C.green },
  medium: { bg: C.amberSoft, fg: C.amber },
  hard: { bg: C.redSoft, fg: C.red },
  beginner: { bg: C.greenSoft, fg: C.green },
  intermediate: { bg: C.amberSoft, fg: C.amber },
  advanced: { bg: C.redSoft, fg: C.red },
};

export const PROJECT_STATUS: Record<string, string> = {
  idea: "Idea",
  recruiting: "Recruiting",
  in_progress: "In progress",
  paused: "Paused",
  completed: "Shipped",
};

export const EVENT_KIND: Record<string, string> = {
  workshop: "Workshop",
  meeting: "Meeting",
  hackathon: "Hackathon",
  competition: "Competition",
  showcase: "Showcase",
};
