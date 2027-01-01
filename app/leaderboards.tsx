import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import React, { useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";

import { Avatar, BackBar, Card, ErrorView, LoadingView, Screen, Segmented, Txt } from "@/components/kit";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function LeaderboardsScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const gutter = responsive.isMobile ? 16 : 24;

  const [tab, setTab] = useState<"global" | "weekly" | "seasonal" | "community">("global");
  const [seasonId, setSeasonId] = useState<number | null>(null);

  const seasons = trpc.seasons.list.useQuery();
  const global = trpc.leaderboards.global.useQuery({ limit: 50, offset: 0 });
  const weekly = trpc.leaderboards.weekly.useQuery({ limit: 50, offset: 0 });
  const seasonal = trpc.seasons.leaderboard.useQuery(
    { seasonId: seasonId ?? (seasons.data?.[0]?.id ?? 0), limit: 50 },
    { enabled: Boolean(seasonId ?? seasons.data?.[0]?.id) }
  );
  const community = trpc.community.leaderboard.useQuery({ period: "week" });

  const activeQuery =
    tab === "global" ? global : tab === "weekly" ? weekly : tab === "seasonal" ? seasonal : community;

  if (seasons.data?.length && seasonId === null) {
    setSeasonId(seasons.data[0].id);
  }

  if (activeQuery.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView />
      </Screen>
    );
  }

  if (activeQuery.isError) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(activeQuery.error)} onRetry={() => activeQuery.refetch()} />
      </Screen>
    );
  }

  let rows: any[] = [];
  if (tab === "global" || tab === "weekly") rows = (activeQuery.data as any)?.rows ?? [];
  else if (tab === "seasonal") rows = (activeQuery.data as any) ?? [];
  else rows = (activeQuery.data as any) ?? [];

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={activeQuery.isRefetching} onRefresh={() => { void activeQuery.refetch(); }} tintColor={C.primary} />}
      >
        <Txt variant="label" color={C.primary}>LEADERBOARDS</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Standings.</Txt>

        <View style={{ marginTop: 16 }}>
          <Segmented
            options={[
              { value: "global", label: "Global" },
              { value: "weekly", label: "Weekly" },
              { value: "seasonal", label: "Seasonal" },
              { value: "community", label: "Community" },
            ]}
            value={tab}
            onChange={(v) => setTab(v as any)}
          />
        </View>

        {tab === "seasonal" && seasons.data && seasons.data.length > 1 ? (
          <View style={{ marginTop: 12 }}>
            <Segmented
              options={seasons.data.map((s: any) => ({ value: String(s.id), label: s.name }))}
              value={String(seasonId ?? seasons.data[0].id)}
              onChange={(v) => setSeasonId(Number(v))}
            />
          </View>
        ) : null}

        <Card style={{ marginTop: 18, padding: 0 }}>
          {rows.length === 0 ? (
            <View style={{ padding: 18, alignItems: "center" }}>
              <Txt variant="caption" color={C.muted}>No entries yet.</Txt>
            </View>
          ) : (
            rows.map((m: any, index: number) => (
              <View key={m.userId} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 13, paddingVertical: 11, borderTopWidth: index > 0 ? 1 : 0, borderTopColor: C.line }}>
                <Txt variant="monoSm" color={C.faint} style={{ width: 26 }}>{String(m.rank ?? index + 1).padStart(2, "0")}</Txt>
                <Avatar avatar={m.avatar} size={34} />
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyBold" numberOfLines={1}>{m.displayName}</Txt>
                  <Txt variant="monoSm" color={C.muted}>{m.xp} XP</Txt>
                </View>
                <Txt variant="monoSm" color={C.ink}>{m.xp} XP</Txt>
              </View>
            ))
          )}
        </Card>
      </ScrollView>
    </Screen>
  );
}