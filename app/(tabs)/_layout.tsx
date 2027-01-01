import { Feather } from "@expo/vector-icons";
import { Tabs, useRouter } from "expo-router";
import { ActivityIndicator, Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { HapticTab } from "@/components/haptic-tab";
import { ErrorView, Txt } from "@/components/kit";
import { SectionErrorBoundary } from "@/components/error-boundary";
import { F } from "@/constants/design";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";
import { useEffect } from "react";

const TABS: { name: string; title: string; icon: keyof typeof Feather.glyphMap }[] = [
  { name: "index", title: "Home", icon: "home" },
  { name: "learn", title: "Learn", icon: "book-open" },
  { name: "practice", title: "Practise", icon: "code" },
  { name: "community", title: "Connect", icon: "message-square" },
  { name: "me", title: "Profile", icon: "user" },
];

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const C = useDesignColors();
  const { isDesktop } = useResponsive();
  const { user, loading, error, refresh } = useAuth();
  const router = useRouter();
  const dashboard = trpc.home.dashboard.useQuery(undefined, { enabled: Boolean(user) });
  const rooms = trpc.live.list.useQuery(undefined, { refetchInterval: 60000 });
  const engagement = dashboard.data?.engagement ?? null;
  const liveCount = (rooms.data ?? []).filter((room) => room.status === "open").length;
  const isLive = liveCount > 0;
  useEffect(() => {
    if (!loading && !user) router.replace("/welcome");
  }, [loading, user, router]);
  const bottomPadding = Platform.OS === "web" ? 8 : Math.max(insets.bottom, 8);
  const tabBarHeight = 60 + bottomPadding;

  if (loading || !user) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: C.paper }}>
        <ActivityIndicator color={C.primary} />
      </View>
    );
  }
  if (error) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: C.paper }}>
        <ErrorView message="We couldn't verify your session. Check your connection and try again." onRetry={() => void refresh()} />
      </View>
    );
  }
  return (
    <SectionErrorBoundary title="This tab did not load">
    <View style={{ flex: 1, position: "relative" }}>
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarButton: HapticTab,
        tabBarPosition: isDesktop ? "left" : "bottom",
        tabBarActiveTintColor: isDesktop ? C.onPrimary : C.primary,
        tabBarInactiveTintColor: C.muted,
        tabBarActiveBackgroundColor: isDesktop ? C.ink : "transparent",
        tabBarLabelStyle: {
          fontFamily: F.sansBold,
          fontSize: isDesktop ? 14 : 10,
          lineHeight: isDesktop ? 20 : 14,
          letterSpacing: 0.1,
          marginTop: isDesktop ? 0 : 2,
        },
        tabBarStyle: isDesktop
          ? {
              width: 236,
              minWidth: 236,
              maxWidth: 236,
              paddingTop: 24,
              paddingBottom: 24,
              paddingHorizontal: 12,
              backgroundColor: C.cream,
              borderRightColor: C.line,
              borderRightWidth: 1,
            }
          : {
              paddingTop: 6,
              paddingBottom: bottomPadding,
              height: tabBarHeight,
              marginHorizontal: 12,
              marginBottom: 8,
              borderRadius: 20,
              backgroundColor: C.cream,
              borderColor: C.line,
              borderWidth: 1,
              shadowColor: "#000",
              shadowOpacity: 0.08,
              shadowRadius: 8,
              shadowOffset: { width: 0, height: 2 },
              elevation: 4,
            },
        tabBarItemStyle: isDesktop
          ? { minHeight: 44, maxHeight: 46, paddingHorizontal: 12, marginHorizontal: 0, marginVertical: 3, borderRadius: 10, justifyContent: "flex-start" }
          : { minHeight: 44, paddingTop: 2, paddingHorizontal: 2 },
        tabBarIconStyle: isDesktop ? { marginRight: 10 } : undefined,
      }}
    >
      {TABS.map((tab, index) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: isDesktop ? `${String(index + 1).padStart(2, "0")}  ${tab.title}` : tab.title,
            tabBarIcon: ({ color, focused }) => (
              <Feather name={tab.icon} size={isDesktop ? 18 : 20} color={typeof color === "string" ? color : C.primary} strokeWidth={focused ? 2.3 : 1.8} />
            ),
          }}
        />
      ))}
      <Tabs.Screen name="library" options={{ href: null }} />
    </Tabs>
    {isDesktop ? (
      <View style={{ position: "absolute", left: 0, bottom: 0, width: 236, paddingHorizontal: 12, paddingBottom: 16, gap: 10 }}>
        <View style={{ height: 1, backgroundColor: C.line, marginVertical: 8 }} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isLive ? `Live rooms, ${liveCount} live` : "Live rooms"}
          onPress={() => router.push("/live")}
          style={({ pressed }) => [
            { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 12, borderRadius: 10, backgroundColor: isLive ? C.accentSoft : C.surface, borderWidth: 1, borderColor: isLive ? C.accent : C.line },
            pressed && { opacity: 0.8 },
          ]}
        >
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: isLive ? C.accent : C.muted }} />
          <Txt variant="caption" color={isLive ? C.accent : C.secondaryText} style={{ fontFamily: F.sansBold, flex: 1 }}>Live rooms</Txt>
          {isLive ? <Txt variant="monoSm" color={C.accent} style={{ fontSize: 10 }}>{liveCount} live</Txt> : null}
        </Pressable>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Open your profile progress"
          onPress={() => router.push("/(tabs)/me")}
          style={({ pressed }) => [{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, gap: 4 }, pressed && { backgroundColor: C.hover }]}
        >
          <Txt variant="caption" color={C.muted} style={{ fontFamily: F.mono, fontSize: 10 }}>{engagement ? `LVL ${engagement.level.n} · ${engagement.xp} XP` : "Loading progress…"}</Txt>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: C.subtle, overflow: "hidden" }}>
            <View style={{ width: `${engagement ? engagement.level.progress : 0}%`, height: "100%", backgroundColor: C.primary }} />
          </View>
          <Txt variant="caption" color={C.muted} style={{ fontSize: 10 }}>{engagement ? `Streak: ${engagement.streak} ${engagement.streak === 1 ? "day" : "days"}` : ""}</Txt>
          {engagement?.level.nextMin != null ? (
            <Txt variant="caption" color={C.muted} style={{ fontSize: 10 }}>Next level at {engagement.level.nextMin} XP</Txt>
          ) : null}
        </Pressable>
        <Txt variant="caption" color={C.muted} style={{ paddingHorizontal: 12, fontSize: 10 }}>code is a team sport · Thika, Kenya</Txt>
      </View>
    ) : null}
    </View>
    </SectionErrorBoundary>
  );
}
