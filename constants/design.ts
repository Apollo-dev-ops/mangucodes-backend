/**
 * ManguCodes 2.0 design tokens.
 * Semantic colours live in theme.config.js and expose light/dark values.
 * This file holds fonts, spacing, radius, typography and motion scales used by
 * every screen. Colour comes only from useColors() or useDesignColors().
 */
export const F = {
  display: "Newsreader_700Bold",
  displayMedium: "Newsreader_500Medium",
  displayLight: "Newsreader_400Regular",
  serif: "Newsreader_600SemiBold",
  italic: "Newsreader_500Medium_Italic",
  sans: "InstrumentSans_600SemiBold",
  sansRegular: "InstrumentSans_400Regular",
  sansMedium: "InstrumentSans_500Medium",
  sansBold: "InstrumentSans_600SemiBold",
  sansHeavy: "InstrumentSans_700Bold",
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
