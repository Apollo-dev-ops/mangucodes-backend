import { useColors } from "@/hooks/use-colors";

/**
 * Legacy design-token names mapped to semantic theme tokens.
 * Route compositions keep their existing names while every value follows
 * the active light or dark palette from theme.config.js.
 */
export function useDesignColors() {
  const colors = useColors();
  return {
    ink: colors.foreground,
    inkSoft: colors.secondaryText,
    paper: colors.background,
    cream: colors.surface,
    white: colors.surface,
    lime: colors.primary,
    limeSoft: colors.accentSurface,
    cobalt: colors.primary,
    cobaltSoft: colors.accentSurface,
    muted: colors.mutedText,
    faint: colors.mutedText,
    line: colors.border,
    lineDark: colors.subtleBorder,
    code: colors.codeBackground,
    codeText: colors.codeForeground,
    red: colors.error,
    redSoft: colors.errorSurface,
    amber: colors.warning,
    amberSoft: colors.warningSurface,
    green: colors.success,
    greenSoft: colors.successSurface,
    terracotta: colors.warmAccent,
    ochre: colors.ochre,
    teal: colors.deepTeal,
    tealSoft: colors.tealSurface,
    accent: colors.primary,
    accentHover: colors.primaryHover,
    accentSoft: colors.accentSurface,
    onAccent: colors.onPrimary,
    surface: colors.surface,
    elevated: colors.elevated,
    subtle: colors.surfaceSecondary,
    hover: colors.hover,
    border: colors.border,
    foreground: colors.foreground,
    secondaryText: colors.secondaryText,
    accentSurface: colors.accentSurface,
    onPrimary: colors.onPrimary,
    success: colors.success,
    successSurface: colors.successSurface,
    warning: colors.warning,
    warningSurface: colors.warningSurface,
    error: colors.error,
    errorSurface: colors.errorSurface,
    info: colors.info,
    infoSurface: colors.infoSurface,
    scrim: colors.scrim,
    scrimSoft: colors.scrimSoft,
    onScrim: colors.onScrim,
  } as const;
}
