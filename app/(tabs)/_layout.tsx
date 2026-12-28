import { Feather } from "@expo/vector-icons";
import { Tabs, useRouter } from "expo-router";
import { ActivityIndicator, Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { HapticTab } from "@/components/haptic-tab";
import { ErrorView } from "@/components/kit";
import { SectionErrorBoundary } from "@/components/error-boundary";
import { F } from "@/constants/design";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { useAuth } from "@/hooks/use-auth";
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
  useEffect(() => {
    if (!loading && !user) router.replace("/welcome");
  }, [loading, user, router]);
  const bottomPadding = Platform.OS === "web" ? 8 : Math.max(insets.bottom, 8);
  const tabBarHeight = 60 + bottomPadding;

  if (loading || !user) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: C.paper }}>
        <ActivityIndicator color={C.cobalt} />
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
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarButton: HapticTab,
        tabBarPosition: isDesktop ? "left" : "bottom",
        tabBarActiveTintColor: C.cobalt,
        tabBarInactiveTintColor: C.muted,
        tabBarActiveBackgroundColor: isDesktop ? C.cobaltSoft : "transparent",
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
              backgroundColor: C.cream,
              borderTopColor: C.line,
              borderTopWidth: 1,
            },
        tabBarItemStyle: isDesktop
          ? { minHeight: 44, maxHeight: 46, paddingHorizontal: 12, marginHorizontal: 0, marginVertical: 3, borderRadius: 10, justifyContent: "flex-start" }
          : { minHeight: 44, paddingTop: 2, paddingHorizontal: 2 },
        tabBarIconStyle: isDesktop ? { marginRight: 10 } : undefined,
      }}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarIcon: ({ color, focused }) => (
              <Feather name={tab.icon} size={isDesktop ? 18 : 20} color={typeof color === "string" ? color : C.cobalt} strokeWidth={focused ? 2.3 : 1.8} />
            ),
          }}
        />
      ))}
      <Tabs.Screen name="library" options={{ href: null }} />
    </Tabs>
    </SectionErrorBoundary>
  );
}
