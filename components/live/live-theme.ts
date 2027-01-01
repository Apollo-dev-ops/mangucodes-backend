import { useColors } from "@/hooks/use-colors";

/**
 * Live room palette. The room surface stays dark in light and dark themes.
 * Surfaces and text come from the primary scale; coral marks the live signal.
 */
export function useLivePalette() {
  const D = useColors("dark");
  return {
    bg: D["primary-950"],
    panel: D["primary-900"],
    raised: D["primary-800"],
    line: D["primary-700"],
    lineSoft: D["primary-800"],
    text: D["primary-50"],
    textSoft: D["primary-200"],
    muted: D["primary-300"],
    accent: D["primary-400"],
    accentFill: D["primary-600"],
    onAccentFill: D["primary-50"],
    live: D.accent,
    danger: D.error,
    warning: D.warning,
    success: D.success,
    scrim: D.scrim,
    scrimSoft: D.scrimSoft,
    onScrim: D.onScrim,
  } as const;
}

export type LivePalette = ReturnType<typeof useLivePalette>;
