export const themeColors: {
  primary: { light: string; dark: string };
  primaryHover: { light: string; dark: string };
  accentSurface: { light: string; dark: string };
  onPrimary: { light: string; dark: string };
  background: { light: string; dark: string };
  surface: { light: string; dark: string };
  surfaceSecondary: { light: string; dark: string };
  elevated: { light: string; dark: string };
  hover: { light: string; dark: string };
  foreground: { light: string; dark: string };
  secondaryText: { light: string; dark: string };
  muted: { light: string; dark: string };
  mutedText: { light: string; dark: string };
  border: { light: string; dark: string };
  subtleBorder: { light: string; dark: string };
  success: { light: string; dark: string };
  successSurface: { light: string; dark: string };
  warning: { light: string; dark: string };
  warningSurface: { light: string; dark: string };
  error: { light: string; dark: string };
  errorSurface: { light: string; dark: string };
  info: { light: string; dark: string };
  infoSurface: { light: string; dark: string };
  deepTeal: { light: string; dark: string };
  tealSurface: { light: string; dark: string };
  codeBackground: { light: string; dark: string };
  codeForeground: { light: string; dark: string };
  scrim: { light: string; dark: string };
  scrimSoft: { light: string; dark: string };
  onScrim: { light: string; dark: string };
  warmAccent: { light: string; dark: string };
  ochre: { light: string; dark: string };
};

declare const themeConfig: {
  themeColors: typeof themeColors;
};

export default themeConfig;
