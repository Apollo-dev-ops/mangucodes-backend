import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import React from "react";
import { RefreshControl, ScrollView, View } from "react-native";

import { BackBar, Card, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function AchievementsScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const gutter = responsive.isMobile ? 16 : 24;

  const defs = trpc.progression.achievementDefinitions.useQuery();
  const unlocked = trpc.progression.achievements.useQuery(undefined, { enabled: Boolean(user) });

  if (!user && typeof window === "undefined") { 
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}>
          <Txt variant="display" style={{ marginTop: 4 }}>Achievements.</Txt>
          <Card style={{ marginTop: 20 }}>
            <Txt variant="body">Sign in to track achievements.</Txt>
          </Card>
        </ScrollView>
      </Screen>
    );
  }

  if (defs.isLoading || unlocked.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView />
      </Screen>
    );
  }

  if (defs.isError || unlocked.isError) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(defs.error ?? unlocked.error)} onRetry={() => { defs.refetch(); unlocked.refetch(); }} />
      </Screen>
    );
  }

  const unlockedKeys = new Set((unlocked.data ?? []).map((a: any) => `${a.achievementKey}:${a.tier}`));

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={unlocked.isRefetching} onRefresh={() => { void unlocked.refetch(); }} tintColor={C.cobalt} />}
      >
        <Txt variant="label" color={C.cobalt}>ACHIEVEMENTS</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Achievement collection.</Txt>

        <Card style={{ marginTop: 18, padding: 0 }}>
          {(defs.data ?? []).map((ach: any, ai: number) => (
            <View key={ach.key} style={{ paddingHorizontal: 13, paddingVertical: 12, borderTopWidth: ai > 0 ? 1 : 0, borderTopColor: C.line }}>
              <Txt variant="bodyBold">{ach.name}</Txt>
              <Txt variant="caption" color={C.muted}>{ach.description}</Txt>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                {ach.tiers.map((t: any) => {
                  const done = unlockedKeys.has(`${ach.key}:${t.tier}`);
                  return (
                    <View key={t.tier} style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: done ? C.cobaltSoft : C.subtle }}>
                      <Txt variant="caption" color={done ? C.cobalt : C.muted}>{t.tier} ({t.threshold})</Txt>
                    </View>
                  );
                })}
              </View>
            </View>
          ))}
        </Card>
      </ScrollView>
    </Screen>
  );
}