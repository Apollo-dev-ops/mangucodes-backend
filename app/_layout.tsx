import "@/global.css";
import { InstrumentSans_400Regular, InstrumentSans_500Medium, InstrumentSans_600SemiBold, InstrumentSans_700Bold } from "@expo-google-fonts/instrument-sans";
import { Newsreader_400Regular, Newsreader_500Medium, Newsreader_500Medium_Italic, Newsreader_600SemiBold, Newsreader_700Bold } from "@expo-google-fonts/newsreader";
import { JetBrainsMono_400Regular, JetBrainsMono_500Medium, JetBrainsMono_700Bold } from "@expo-google-fonts/jetbrains-mono";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import { Stack, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import "react-native-reanimated";
import { Platform, Pressable, Text, View } from "react-native";
import "@/lib/_core/nativewind-pressable";
import { ThemeProvider, useThemeContext } from "@/lib/theme-provider";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { ErrorBoundary } from "@/components/error-boundary";
import { OfflineBanner } from "@/components/offline-banner";
import { CookieConsent } from "@/components/cookie-consent";
import { ToastProvider, showGlobalToast } from "@/components/toast-provider";
import { describeUserError, isRetryableError } from "@/lib/userError";
import { useColors } from "@/hooks/use-colors";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { SafeAreaFrameContext, SafeAreaInsetsContext, SafeAreaProvider, initialWindowMetrics } from "react-native-safe-area-context";
import type { EdgeInsets, Metrics, Rect } from "react-native-safe-area-context";
import { trpc, createTRPCClient } from "@/lib/trpc";
import { initManusRuntime, subscribeSafeAreaInsets } from "@/lib/_core/manus-runtime";

SplashScreen.preventAutoHideAsync().catch(() => {});

const DEFAULT_WEB_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
const DEFAULT_WEB_FRAME: Rect = { x: 0, y: 0, width: 0, height: 0 };

export const unstable_settings = { anchor: "(tabs)" };

function AuthRouteGuard() {
  const { user, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const acceptance = trpc.support.acceptanceStatus.useQuery(undefined, { enabled: Boolean(user) });
  useEffect(() => {
    if (loading) return;
    if (typeof window === "undefined") return;
    const root = segments[0] ?? "";
    const publicRoutes = new Set(["welcome", "verify-email", "forgot-password", "legal"]);
    if (!user) {
      if (!publicRoutes.has(root)) router.replace("/welcome");
      return;
    }
    if (acceptance.isLoading || !acceptance.data) return;
    const allAccepted = acceptance.data.every((item) => item.accepted);
    if (!allAccepted && !publicRoutes.has(root)) router.replace("/legal");
  }, [loading, user, segments, acceptance.data, acceptance.isLoading, router]);
  return null;
}

function AppShell() {
  const colors = useColors();
  const { colorScheme } = useThemeContext();
  const reduceMotion = useReducedMotion();
  const [skipFocused, setSkipFocused] = useState(false);
  const [queryClient] = useState(() => new QueryClient({
    mutationCache: new MutationCache({
      onError: (error) => {
        // Surface a user-safe toast for every mutation failure so screens that do
        // not handle errors inline still inform the user. Screens with inline
        // error text keep showing it as well. The correlation ID lets support
        // find the server log for this exact failure.
        const { message, requestId } = describeUserError(error);
        showGlobalToast(requestId ? `${message} Reference: ${requestId}` : message, "danger");
      },
    }),
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        // Retry only failures that can succeed later: no answer, 408, 425,
        // 429 and 5xx. A 4xx answer is not retried.
        retry: (failureCount, error) => failureCount < 1 && isRetryableError(error),
        staleTime: 60_000,
        gcTime: 300_000,
      },
    },
  }));
  const [trpcClient] = useState(() => createTRPCClient());
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.background }}>
      <trpc.Provider client={trpcClient} queryClient={queryClient}>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <AuthRouteGuard />
            <ErrorBoundary>
            <ToastProvider>
            <OfflineBanner />
            <CookieConsent />
            {Platform.OS === "web" ? (
              <Pressable
                onFocus={() => setSkipFocused(true)}
                onBlur={() => setSkipFocused(false)}
                onPress={() => {
                  const el = (globalThis as any).document?.getElementById?.("main-content");
                  el?.focus?.();
                  el?.scrollIntoView?.();
                  setSkipFocused(false);
                }}
                accessibilityRole="link"
                style={
                  skipFocused
                    ? { position: "absolute", left: 8, top: 8, zIndex: 1000, padding: 8, backgroundColor: colors.background, borderRadius: 6, borderWidth: 1, borderColor: colors.border }
                    : { position: "absolute", left: -9999, top: 0, width: 1, height: 1, overflow: "hidden" }
                }
              >
                <Text style={{ color: colors.foreground }}>Skip to content</Text>
              </Pressable>
            ) : null}
            <View nativeID="main-content" tabIndex={-1 as any} style={{ flex: 1 }}>
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background }, animation: reduceMotion ? "none" : "slide_from_right" }}>
              <Stack.Screen name="(tabs)" />
            </Stack>
            </View>
            <StatusBar style={colorScheme === "dark" ? "light" : "dark"} />
            </ToastProvider>
            </ErrorBoundary>
          </AuthProvider>
        </QueryClientProvider>
      </trpc.Provider>
    </GestureHandlerRootView>
  );
}

export default function RootLayout() {
  const initialInsets = initialWindowMetrics?.insets ?? DEFAULT_WEB_INSETS;
  const initialFrame = initialWindowMetrics?.frame ?? DEFAULT_WEB_FRAME;
  const [insets, setInsets] = useState<EdgeInsets>(initialInsets);
  const [frame, setFrame] = useState<Rect>(initialFrame);
  const [fontsLoaded, fontError] = useFonts({
    InstrumentSans_400Regular,
    InstrumentSans_500Medium,
    InstrumentSans_600SemiBold,
    InstrumentSans_700Bold,
    Newsreader_400Regular,
    Newsreader_500Medium,
    Newsreader_500Medium_Italic,
    Newsreader_600SemiBold,
    Newsreader_700Bold,
    JetBrainsMono_400Regular,
    JetBrainsMono_500Medium,
    JetBrainsMono_700Bold,
  });

  useEffect(() => { initManusRuntime(); }, []);
  useEffect(() => { if (fontsLoaded || fontError) SplashScreen.hideAsync().catch(() => {}); }, [fontsLoaded, fontError]);
  const handleSafeAreaUpdate = useCallback((metrics: Metrics) => { setInsets(metrics.insets); setFrame(metrics.frame); }, []);
  useEffect(() => {
    if (Platform.OS !== "web") return;
    return subscribeSafeAreaInsets(handleSafeAreaUpdate);
  }, [handleSafeAreaUpdate]);
  const providerInitialMetrics = useMemo(() => {
    const metrics = initialWindowMetrics ?? { insets: initialInsets, frame: initialFrame };
    return { ...metrics, insets: { ...metrics.insets, top: Math.max(metrics.insets.top, 16), bottom: Math.max(metrics.insets.bottom, 12) } };
  }, [initialInsets, initialFrame]);
  if (!fontsLoaded && !fontError) return null;

  const shouldOverrideSafeArea = Platform.OS === "web";
  return (
    <ThemeProvider>
      <SafeAreaProvider initialMetrics={providerInitialMetrics}>
        {shouldOverrideSafeArea ? (
          <SafeAreaFrameContext.Provider value={frame}>
            <SafeAreaInsetsContext.Provider value={insets}><AppShell /></SafeAreaInsetsContext.Provider>
          </SafeAreaFrameContext.Provider>
        ) : <AppShell />}
      </SafeAreaProvider>
    </ThemeProvider>
  );
}
