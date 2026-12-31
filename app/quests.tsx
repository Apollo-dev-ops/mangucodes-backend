import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import React from "react";
import { RefreshControl, ScrollView, View } from "react-native";

import { BackBar, Button, Card, ErrorView, LoadingView, ProgressBar, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function QuestsScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const gutter = responsive.isMobile ? 16 : 24;

  const quests = trpc.quests.list.useQuery(undefined, { enabled: Boolean(user) });
  const claim = trpc.quests.claim.useMutation();

  if (!user && typeof window === "undefined") { 
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}>
          <Txt variant="display" style={{ marginTop: 4 }}>Quests.</Txt>
          <Card style={{ marginTop: 20 }}>
            <Txt variant="body">Sign in to track quests.</Txt>
          </Card>
        </ScrollView>
      </Screen>
    );
  }

  if (quests.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView />
      </Screen>
    );
  }

  if (quests.isError) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(quests.error)} onRetry={() => quests.refetch()} />
      </Screen>
    );
  }

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={quests.isRefetching} onRefresh={() => { void quests.refetch(); }} tintColor={C.cobalt} />}
      >
        <Txt variant="label" color={C.cobalt}>QUESTS</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Daily and weekly quests.</Txt>

        <Card style={{ marginTop: 18, padding: 0 }}>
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
                      await claim.mutateAsync({ questId: q.quest.id, periodKey: q.periodKey });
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
      </ScrollView>
    </Screen>
  );
}