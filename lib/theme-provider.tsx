import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Appearance, View, useColorScheme as useSystemColorScheme } from "react-native";
import { colorScheme as nativewindColorScheme, vars } from "nativewind";

import { SchemeColors, type ColorScheme } from "@/constants/theme";

export type ThemePreference = "system" | ColorScheme;

const THEME_PREFERENCE_KEY = "mangucodes.theme.preference.v1";

type ThemeContextValue = {
  colorScheme: ColorScheme;
  themePreference: ThemePreference;
  setColorScheme: (scheme: ColorScheme) => void;
  setThemePreference: (preference: ThemePreference) => Promise<void>;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

const subscribeNoop = () => () => {};

/** False during web static rendering and hydration, true after hydration. */
function useHydrated(): boolean {
  return useSyncExternalStore(subscribeNoop, () => true, () => false);
}

function isThemePreference(value: string | null): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark";
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useSystemColorScheme() === "dark" ? "dark" : "light";
  const hydrated = useHydrated();
  const [themePreference, setThemePreferenceState] = useState<ThemePreference>("system");
  // Static web HTML is rendered in light theme. Start hydration in light too,
  // then switch to the resolved palette after hydration so React updates styles.
  const resolvedScheme: ColorScheme = themePreference === "system" ? systemScheme : themePreference;
  const colorScheme: ColorScheme = hydrated ? resolvedScheme : "light";

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(THEME_PREFERENCE_KEY)
      .then((stored) => {
        if (active && isThemePreference(stored)) setThemePreferenceState(stored);
      })
      .catch(() => {})
      .finally(() => {
        if (active) {
          // The system preference remains the safe fallback if local storage is unavailable.
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const setThemePreference = useCallback(async (preference: ThemePreference) => {
    setThemePreferenceState(preference);
    try {
      await AsyncStorage.setItem(THEME_PREFERENCE_KEY, preference);
    } catch {
      // Theme selection still applies in-session if device storage is unavailable.
    }
  }, []);

  const setColorScheme = useCallback((scheme: ColorScheme) => {
    void setThemePreference(scheme);
  }, [setThemePreference]);

  const applyScheme = useCallback((scheme: ColorScheme, followSystem: boolean) => {
    nativewindColorScheme.set(scheme);
    Appearance.setColorScheme?.(followSystem ? "unspecified" : scheme);
    if (typeof document !== "undefined") {
      const root = document.documentElement;
      root.dataset.theme = scheme;
      root.classList.toggle("dark", scheme === "dark");
      root.style.colorScheme = scheme;
      const palette = SchemeColors[scheme];
      Object.entries(palette).forEach(([token, value]) => {
        root.style.setProperty(`--color-${token}`, value);
      });
      root.style.backgroundColor = palette.background;
    }
  }, []);

  useEffect(() => {
    applyScheme(colorScheme, themePreference === "system");
  }, [applyScheme, colorScheme, themePreference]);

  const themeVariables = useMemo(
    () =>
      vars({
        "color-primary": SchemeColors[colorScheme].primary,
        "color-primaryHover": SchemeColors[colorScheme].primaryHover,
        "color-background": SchemeColors[colorScheme].background,
        "color-surface": SchemeColors[colorScheme].surface,
        "color-surfaceSecondary": SchemeColors[colorScheme].surfaceSecondary,
        "color-elevated": SchemeColors[colorScheme].elevated,
        "color-hover": SchemeColors[colorScheme].hover,
        "color-accentSurface": SchemeColors[colorScheme].accentSurface,
        "color-foreground": SchemeColors[colorScheme].foreground,
        "color-secondaryText": SchemeColors[colorScheme].secondaryText,
        "color-muted": SchemeColors[colorScheme].muted,
        "color-border": SchemeColors[colorScheme].border,
        "color-subtleBorder": SchemeColors[colorScheme].subtleBorder,
        "color-success": SchemeColors[colorScheme].success,
        "color-successSurface": SchemeColors[colorScheme].successSurface,
        "color-warning": SchemeColors[colorScheme].warning,
        "color-warningSurface": SchemeColors[colorScheme].warningSurface,
        "color-error": SchemeColors[colorScheme].error,
        "color-errorSurface": SchemeColors[colorScheme].errorSurface,
        "color-info": SchemeColors[colorScheme].info,
        "color-infoSurface": SchemeColors[colorScheme].infoSurface,
        "color-codeBackground": SchemeColors[colorScheme].codeBackground,
        "color-codeForeground": SchemeColors[colorScheme].codeForeground,
        "color-onPrimary": SchemeColors[colorScheme].onPrimary,
        "color-deepTeal": SchemeColors[colorScheme].deepTeal,
        "color-tealSurface": SchemeColors[colorScheme].tealSurface,
      }),
    [colorScheme],
  );

  const value = useMemo(
    () => ({ colorScheme, themePreference, setColorScheme, setThemePreference }),
    // `hydrated` makes consumers re-render once after hydration so the client
    // palette replaces the light styles baked into the static HTML.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [colorScheme, themePreference, setColorScheme, setThemePreference, hydrated],
  );

  return (
    <ThemeContext.Provider value={value}>
      <View style={[{ flex: 1, backgroundColor: SchemeColors[colorScheme].background }, themeVariables]}>
        {children}
      </View>
    </ThemeContext.Provider>
  );
}

export function useThemeContext(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useThemeContext must be used within ThemeProvider");
  }
  return ctx;
}
