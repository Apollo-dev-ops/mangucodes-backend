import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useRouter } from "expo-router";
import React from "react";
import { RefreshControl, ScrollView, View } from "react-native";

import { BackBar, Button, Card, ErrorView, LoadingView, ProgressBar, Screen, SectionHeader, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";
import { levelFor } from "@/shared/levels";

export default function ProgressScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const gutter = responsive.isMobile ? 16 : 24;

  const profile = trpc.profile.me.useQuery(undefined, { enabled: Boolean(user) });
  const streak = trpc.progression.streak.useQuery(undefined, { enabled: Boolean(user) });
  const quests = trpc.quests.list.useQuery(undefined, { enabled: Boolean(user) });
  const season = trpc.seasons.progress.useQuery(undefined, { enabled: Boolean(user) });
  const achievements = trpc.progression.achievements.useQuery(undefined, { enabled: Boolean(user) });
  const claimQuest = trpc.quests.claim.useMutation();

  const refetchAll = () => {
    profile.refetch();
    streak.refetch();
    quests.refetch();
    season.refetch();
    achievements.refetch();
  };

  if (!user && typeof window === "undefined") { 
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}>
          <Txt variant="display" style={{ marginTop: 4 }}>Progress.</Txt>
          <Card style={{ marginTop: 20 }}>
            <Txt variant="body">Sign in to track your progress.</Txt>
            <Button title="Sign in" onPress={() => router.push("/welcome")} style={{ marginTop: 12 }} />
          </Card>
        </ScrollView>
      </Screen>
    );
  }

  if (profile.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView />
      </Screen>
    );
  }

  if (profile.isError) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(profile.error)} onRetry={() => profile.refetch()} />
      </Screen>
    );
  }

  const data = profile.data;
  const engagement = data?.engagement;
  const xp = engagement?.xp ?? 0;
  const level = levelFor(xp);

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={profile.isRefetching} onRefresh={refetchAll} tintColor={C.cobalt} />}
      >
        <Txt variant="label" color={C.cobalt}>YOUR PROGRESS</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Progress.</Txt>

        <Card style={{ marginTop: 18 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <View>
              <Txt variant="label" color={C.cobalt}>Level {level.n}</Txt>
              <Txt variant="h2" style={{ marginTop: 2 }}>{level.name}</Txt>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Txt variant="h2">{xp}</Txt>
              <Txt variant="label" color={C.muted}>Total XP</Txt>
            </View>
          </View>
          <View style={{ marginTop: 14 }}>
            <ProgressBar value={level.progress} color={C.cobalt} height={6} />
          </View>
          <Txt variant="caption" color={C.muted} style={{ marginTop: 7 }}>
            {level.nextMin ? `${level.nextMin - xp} XP to next level` : "Top level."}
          </Txt>
          <View style={{ flexDirection: "row", marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line }}>
            <View style={{ flex: 1 }}>
              <Txt variant="h4">{streak.data?.currentStreak ?? 0} days</Txt>
              <Txt variant="label" color={C.muted}>Streak</Txt>
            </View>
            <View style={{ flex: 1, borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 12 }}>
              <Txt variant="h4">{season.data?.xp ?? 0}</Txt>
              <Txt variant="label" color={C.muted}>Season XP</Txt>
            </View>
            <View style={{ flex: 1, borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 12 }}>
              <Txt variant="h4">{achievements.data?.length ?? 0}</Txt>
              <Txt variant="label" color={C.muted}>Achievements</Txt>
            </View>
          </View>
        </Card>

        <SectionHeader label="Quests" title="Daily and weekly" style={{ marginTop: 24 }} />
        <Card style={{ padding: 0 }}>
          {(quests.data ?? []).map((q: any, index: number) => (
            <View key={q.quest.id} style={{ paddingHorizontal: 13, paddingVertical: 11, borderTopWidth: index > 0 ? 1 : 0, borderTopColor: C.line }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyBold">{q.quest.title}</Txt>
                  <Txt variant="caption" color={C.muted}>{q.quest.description}</Txt>
                </View>
                <Txt variant="monoSm" color={C.cobalt}>{q.progress}/{q.quest.targetCount}</Txt>
              </View>
              <View style={{ marginTop: 8 }}>
                <ProgressBar value={Math.min(100, Math.round((q.progress / q.quest.targetCount) * 100))} color={C.cobalt} height={4} />
              </View>
              {q.completed && !q.claimed ? (
                <Button
                  title={`Claim ${q.quest.rewardXp} XP`}
                  small
                  style={{ marginTop: 8, alignSelf: "flex-start" }}
                  onPress={async () => {
                    try {
                      await claimQuest.mutateAsync({ questId: q.quest.id, periodKey: q.periodKey });
                      quests.refetch();
                    } catch {}
                  }}
                />
              ) : null}
              {q.claimed ? <Txt variant="caption" color={C.green} style={{ marginTop: 6 }}>Claimed</Txt> : null}
            </View>
          ))}
          {!(quests.data ?? []).length ? (
            <View style={{ padding: 18, alignItems: "center" }}>
              <Txt variant="caption" color={C.muted}>No quests available.</Txt>
            </View>
          ) : null}
        </Card>

        <SectionHeader label="Season" title={season.data?.season?.name ?? "No active season"} style={{ marginTop: 24 }} />
        <Card>
          <Txt variant="body">Season XP: {season.data?.xp ?? 0}</Txt>
          <Button title="View leaderboards" variant="outline" onPress={() => router.push("/leaderboard")} style={{ marginTop: 12 }} />
        </Card>

        <SectionHeader label="Achievements" title={`${achievements.data?.length ?? 0} unlocked`} style={{ marginTop: 24 }} />
        <Card>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {(achievements.data ?? []).slice(0, 12).map((a: any) => (
              <View key={a.id} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: C.cobaltSoft }}>
                <Txt variant="caption" color={C.cobalt}>{a.achievementKey}</Txt>
              </View>
            ))}
          </View>
          {!(achievements.data ?? []).length ? <Txt variant="caption" color={C.muted}>No achievements yet.</Txt> : null}
          <Button title="View all achievements" variant="outline" small style={{ marginTop: 12, alignSelf: "flex-start" }} onPress={() => router.push("/achievements" as any)} />
        </Card>

        <SectionHeader label="More" title="Progression screens" style={{ marginTop: 24 }} />
        <Card style={{ padding: 0 }}>
          {[
            { title: "XP history", route: "/xp-history" },
            { title: "Level directory", route: "/levels" },
            { title: "Streak calendar", route: "/streak-calendar" },
            { title: "Quests", route: "/quests" },
            { title: "Seasonal history", route: "/seasons" },
            { title: "Rewards", route: "/rewards" },
            { title: "Leaderboards", route: "/leaderboards" },
          ].map((item, index) => (
            <View key={item.title} style={{ borderTopWidth: index > 0 ? 1 : 0, borderTopColor: C.line }}>
              <Button title={item.title} variant="ghost" onPress={() => router.push(item.route as any)} style={{ justifyContent: "flex-start", paddingHorizontal: 13 }} />
            </View>
          ))}
        </Card>
      </ScrollView>
    </Screen>
  );
}
