/**
 * ManguCodes 2.0 semantic colour tokens.
 * Design palette: warm paper, dark ink, forest-jade primary, coral accent, cool lilac secondary.
 * Five roles, each with light and dark values. primary, accent and secondary are identical
 * in both themes (brand colour does not change). Only background and foreground invert for dark mode.
 * Every UI colour comes from these tokens. See docs/DESIGN_SYSTEM.md for contrast notes.
 */
/** @type {const} */
const themeColors = {
  // Accent / brand
  primary: { light: "#174E3D", dark: "#174E3D" },
  /** Primary used as text, icon or border. Lifts to primary-400 in dark for contrast. */
  primaryText: { light: "#174E3D", dark: "#6BB394" },
  primaryHover: { light: "#133F31", dark: "#133F31" },
  accentSurface: { light: "#E3EFE9", dark: "#1A2E26" },
  onPrimary: { light: "#F7F6F1", dark: "#F7F6F1" },

  // Accent (coral live signal)
  accent: { light: "#E97862", dark: "#E97862" },
  accentHover: { light: "#D86550", dark: "#D86550" },
  accentSoft: { light: "#FBE9E4", dark: "#3A221C" },
  onAccent: { light: "#20243B", dark: "#20243B" },

  // Secondary (cool lilac)
  secondary: { light: "#D9D1F4", dark: "#D9D1F4" },
  secondarySurface: { light: "#EFEAF9", dark: "#2A2540" },

  // Surfaces
  background: { light: "#F7F6F1", dark: "#0F1115" },
  surface: { light: "#FFFFFF", dark: "#16181D" },
  surfaceSecondary: { light: "#EFEDE6", dark: "#1E2026" },
  elevated: { light: "#FFFFFF", dark: "#1E2026" },
  hover: { light: "#EAE7DE", dark: "#262A32" },

  // Text
  foreground: { light: "#20243B", dark: "#F7F6F1" },
  secondaryText: { light: "#5A5F73", dark: "#A8ABB8" },
  muted: { light: "#5F6478", dark: "#9A9FAE" },
  mutedText: { light: "#5A5F73", dark: "#9A9FAE" },

  // Lines
  border: { light: "#E5E2D9", dark: "#2A2E38" },
  subtleBorder: { light: "#ECEAE2", dark: "#232730" },

  // Status
  success: { light: "#19765E", dark: "#68C6A1" },
  successSurface: { light: "#E2F2EC", dark: "#153A30" },
  warning: { light: "#945A0F", dark: "#E7B65F" },
  warningSurface: { light: "#F8EDDD", dark: "#3A2D19" },
  error: { light: "#B84754", dark: "#E17B87" },
  errorSurface: { light: "#F9E6E9", dark: "#3B2127" },
  info: { light: "#135E71", dark: "#4C9EAA" },
  infoSurface: { light: "#E0EDF0", dark: "#16343C" },
  deepTeal: { light: "#135E71", dark: "#4C9EAA" },
  tealSurface: { light: "#E0EDF0", dark: "#16343C" },

  // Code
  codeBackground: { light: "#1A1D22", dark: "#0E1014" },
  codeForeground: { light: "#F7F6F1", dark: "#E6E8F2" },

  // Media overlays stay dark in both themes so labels stay readable on video
  scrim: { light: "rgba(8,8,11,0.69)", dark: "rgba(8,8,11,0.69)" },
  scrimSoft: { light: "rgba(8,8,11,0.40)", dark: "rgba(8,8,11,0.40)" },
  onScrim: { light: "#FFFFFF", dark: "#FFFFFF" },


  // 11-step role scales (background, foreground, primary, accent, secondary)
  "background-50": { light: "#F7F6F1", dark: "#0F1115" },
  "background-100": { light: "#F2F0E9", dark: "#49463F" },
  "background-200": { light: "#EAE7DE", dark: "#6C6860" },
  "background-300": { light: "#E2DFD3", dark: "#8F8B81" },
  "background-400": { light: "#D7D3C6", dark: "#B0ACA0" },
  "background-500": { light: "#C9C5B7", dark: "#C9C5B7" },
  "background-600": { light: "#B0ACA0", dark: "#D7D3C6" },
  "background-700": { light: "#8F8B81", dark: "#E2DFD3" },
  "background-800": { light: "#6C6860", dark: "#EAE7DE" },
  "background-900": { light: "#49463F", dark: "#F2F0E9" },
  "background-950": { light: "#0F1115", dark: "#F7F6F1" },
  "foreground-50": { light: "#F7F6F1", dark: "#20243B" },
  "foreground-100": { light: "#E8E7F0", dark: "#24223B" },
  "foreground-200": { light: "#D0CFDF", dark: "#2C2A45" },
  "foreground-300": { light: "#B3B1C9", dark: "#3B395C" },
  "foreground-400": { light: "#908EAE", dark: "#525078" },
  "foreground-500": { light: "#6E6C92", dark: "#6E6C92" },
  "foreground-600": { light: "#525078", dark: "#908EAE" },
  "foreground-700": { light: "#3B395C", dark: "#B3B1C9" },
  "foreground-800": { light: "#2C2A45", dark: "#D0CFDF" },
  "foreground-900": { light: "#24223B", dark: "#E8E7F0" },
  "foreground-950": { light: "#20243B", dark: "#F7F6F1" },
  "primary-50": { light: "#E8F2ED", dark: "#E8F2ED" },
  "primary-100": { light: "#D4E8DF", dark: "#D4E8DF" },
  "primary-200": { light: "#B7D9CB", dark: "#B7D9CB" },
  "primary-300": { light: "#93C7B0", dark: "#93C7B0" },
  "primary-400": { light: "#6BB394", dark: "#6BB394" },
  "primary-500": { light: "#49AC89", dark: "#49AC89" },
  "primary-600": { light: "#2E7A62", dark: "#2E7A62" },
  "primary-700": { light: "#174E3D", dark: "#174E3D" },
  "primary-800": { light: "#134132", dark: "#134132" },
  "primary-900": { light: "#0F3427", dark: "#0F3427" },
  "primary-950": { light: "#071A14", dark: "#071A14" },
  "accent-50": { light: "#FDF1EE", dark: "#FDF1EE" },
  "accent-100": { light: "#FBE3DE", dark: "#FBE3DE" },
  "accent-200": { light: "#F4B9AC", dark: "#F4B9AC" },
  "accent-300": { light: "#EDA090", dark: "#EDA090" },
  "accent-400": { light: "#E68B76", dark: "#E68B76" },
  "accent-500": { light: "#E97862", dark: "#E97862" },
  "accent-600": { light: "#D86550", dark: "#D86550" },
  "accent-700": { light: "#C95A44", dark: "#C95A44" },
  "accent-800": { light: "#B04D3A", dark: "#B04D3A" },
  "accent-900": { light: "#8F3A2C", dark: "#8F3A2C" },
  "accent-950": { light: "#5A2218", dark: "#5A2218" },
  "secondary-50": { light: "#F4F1FB", dark: "#F4F1FB" },
  "secondary-100": { light: "#EAE4F7", dark: "#EAE4F7" },
  "secondary-200": { light: "#D9D1F4", dark: "#D9D1F4" },
  "secondary-300": { light: "#C9BEEF", dark: "#C9BEEF" },
  "secondary-400": { light: "#B8A9E8", dark: "#B8A9E8" },
  "secondary-500": { light: "#A99AD9", dark: "#A99AD9" },
  "secondary-600": { light: "#9585C8", dark: "#9585C8" },
  "secondary-700": { light: "#7B6FB8", dark: "#7B6FB8" },
  "secondary-800": { light: "#6659A0", dark: "#6659A0" },
  "secondary-900": { light: "#4A4180", dark: "#4A4180" },
  "secondary-950": { light: "#2A2548", dark: "#2A2548" },
};

module.exports = { themeColors };
