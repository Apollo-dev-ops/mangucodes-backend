import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import React from "react";
import { RefreshControl, ScrollView, View } from "react-native";

import { BackBar, Card, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function StreakCalendarScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const gutter = responsive.isMobile ? 16 : 24;

  const streak = trpc.progression.streak.useQuery(undefined, { enabled: Boolean(user) });
  const cal = trpc.progression.streakCalendar.useQuery(undefined, { enabled: Boolean(user) });

  if (!user && typeof window === "undefined") { 
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}>
          <Txt variant="display" style={{ marginTop: 4 }}>Streak calendar.</Txt>
          <Card style={{ marginTop: 20 }}>
            <Txt variant="body">Sign in to see your streak calendar.</Txt>
          </Card>
        </ScrollView>
      </Screen>
    );
  }

  if (streak.isLoading || cal.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView />
      </Screen>
    );
  }

  if (streak.isError || cal.isError) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(streak.error ?? cal.error)} onRetry={() => { streak.refetch(); cal.refetch(); }} />
      </Screen>
    );
  }

  const days = cal.data ?? [];

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={cal.isRefetching} onRefresh={() => { void cal.refetch(); }} tintColor={C.cobalt} />}
      >
        <Txt variant="label" color={C.cobalt}>STREAK</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Streak calendar.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>
          Current: {streak.data?.currentStreak ?? 0} days · Longest: {streak.data?.longestStreak ?? 0} days
        </Txt>

        <Card style={{ marginTop: 18 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {days.map((d: string) => (
              <View key={d} style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: C.cobaltSoft }}>
                <Txt variant="caption" color={C.cobalt}>{d}</Txt>
              </View>
            ))}
            {days.length === 0 ? <Txt variant="caption" color={C.muted}>No qualifying days yet.</Txt> : null}
          </View>
        </Card>
      </ScrollView>
    </Screen>
  );
}