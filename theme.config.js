/**
 * ManguCodes 2.0 semantic colour tokens.
 * Approved palette: light editorial paper + cobalt accent; dark ink + soft periwinkle accent.
 * Every UI colour comes from these tokens. Run docs/DESIGN_SYSTEM.md for contrast notes.
 */
/** @type {const} */
const themeColors = {
  // Accent
  primary: { light: "#1525C5", dark: "#A9B4FF" },
  primaryHover: { light: "#101DA5", dark: "#E9ECFF" },
  accentSurface: { light: "#E9ECFF", dark: "#202A60" },
  onPrimary: { light: "#FFFFFF", dark: "#08080B" },

  // Surfaces
  background: { light: "#F1F4F7", dark: "#08080B" },
  surface: { light: "#FFFFFF", dark: "#15161D" },
  surfaceSecondary: { light: "#E9EDF3", dark: "#20212A" },
  elevated: { light: "#FFFFFF", dark: "#20212A" },
  hover: { light: "#E4E9F0", dark: "#2A2C38" },

  // Text
  foreground: { light: "#08080B", dark: "#FFFFFF" },
  secondaryText: { light: "#616164", dark: "#BFC3DC" },
  muted: { light: "#7C8E9C", dark: "#9298AB" },
  mutedText: { light: "#616164", dark: "#9298AB" },

  // Lines
  border: { light: "#D9DEE7", dark: "#343746" },
  subtleBorder: { light: "#E4E8EE", dark: "#242632" },

  // Status
  success: { light: "#19765E", dark: "#68C6A1" },
  successSurface: { light: "#E2F2EC", dark: "#153A30" },
  warning: { light: "#A66A19", dark: "#E7B65F" },
  warningSurface: { light: "#F8EDDD", dark: "#3A2D19" },
  error: { light: "#B84754", dark: "#E17B87" },
  errorSurface: { light: "#F9E6E9", dark: "#3B2127" },
  info: { light: "#135E71", dark: "#4C9EAA" },
  infoSurface: { light: "#E0EDF0", dark: "#16343C" },
  deepTeal: { light: "#135E71", dark: "#4C9EAA" },
  tealSurface: { light: "#E0EDF0", dark: "#16343C" },

  // Code
  codeBackground: { light: "#15161D", dark: "#0E0F14" },
  codeForeground: { light: "#F1F4FA", dark: "#E6E8F2" },

  // Media overlays stay dark in both themes so labels stay readable on video
  scrim: { light: "rgba(8,8,11,0.69)", dark: "rgba(8,8,11,0.69)" },
  scrimSoft: { light: "rgba(8,8,11,0.40)", dark: "rgba(8,8,11,0.40)" },
  onScrim: { light: "#FFFFFF", dark: "#FFFFFF" },

  // Aliases kept for existing consumers
  warmAccent: { light: "#135E71", dark: "#4C9EAA" },
  ochre: { light: "#A66A19", dark: "#E7B65F" },
};

module.exports = { themeColors };
