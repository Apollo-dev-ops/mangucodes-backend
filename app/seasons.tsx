import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import React from "react";
import { RefreshControl, ScrollView, View } from "react-native";

import { BackBar, Card, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function SeasonsScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const gutter = responsive.isMobile ? 16 : 24;

  const seasons = trpc.seasons.list.useQuery();
  const progress = trpc.seasons.progress.useQuery(undefined, { enabled: Boolean(user) });

  if (seasons.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView />
      </Screen>
    );
  }

  if (seasons.isError) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(seasons.error)} onRetry={() => seasons.refetch()} />
      </Screen>
    );
  }

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={seasons.isRefetching} onRefresh={() => { void seasons.refetch(); }} tintColor={C.primary} />}
      >
        <Txt variant="label" color={C.primary}>SEASONS</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Seasonal history.</Txt>

        {user && progress.data ? (
          <Card style={{ marginTop: 18 }}>
            <Txt variant="bodyBold">Current season: {progress.data.season?.name ?? "None"}</Txt>
            <Txt variant="caption" color={C.muted}>Your season XP: {progress.data.xp ?? 0}</Txt>
          </Card>
        ) : null}

        <Card style={{ marginTop: 18, padding: 0 }}>
          {(seasons.data ?? []).map((s: any, index: number) => (
            <View key={s.id} style={{ paddingHorizontal: 13, paddingVertical: 11, borderTopWidth: index > 0 ? 1 : 0, borderTopColor: C.line }}>
              <Txt variant="bodyBold">{s.name}</Txt>
              <Txt variant="caption" color={C.muted}>
                {new Date(s.startsAt).toLocaleDateString()} – {new Date(s.endsAt).toLocaleDateString()}
              </Txt>
            </View>
          ))}
          {!(seasons.data ?? []).length ? (
            <View style={{ padding: 18, alignItems: "center" }}>
              <Txt variant="caption" color={C.muted}>No seasons yet.</Txt>
            </View>
          ) : null}
        </Card>
      </ScrollView>
    </Screen>
  );
}