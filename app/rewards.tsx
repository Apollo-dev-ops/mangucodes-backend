import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import React from "react";
import { RefreshControl, ScrollView, View } from "react-native";

import { BackBar, Button, Card, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function RewardsScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const gutter = responsive.isMobile ? 16 : 24;

  const defs = trpc.rewards.definitions.useQuery();
  const unlocks = trpc.rewards.list.useQuery(undefined, { enabled: Boolean(user) });
  const equip = trpc.rewards.equip.useMutation();
  const unequip = trpc.rewards.unequip.useMutation();

  if (!user && typeof window === "undefined") { 
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}>
          <Txt variant="display" style={{ marginTop: 4 }}>Rewards.</Txt>
          <Card style={{ marginTop: 20 }}>
            <Txt variant="body">Sign in to view rewards.</Txt>
          </Card>
        </ScrollView>
      </Screen>
    );
  }

  if (defs.isLoading || unlocks.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView />
      </Screen>
    );
  }

  if (defs.isError || unlocks.isError) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(defs.error ?? unlocks.error)} onRetry={() => { defs.refetch(); unlocks.refetch(); }} />
      </Screen>
    );
  }

  const unlockMap = new Map((unlocks.data ?? []).map((u: any) => [u.rewardKey, u]));

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={unlocks.isRefetching} onRefresh={() => { void unlocks.refetch(); }} tintColor={C.cobalt} />}
      >
        <Txt variant="label" color={C.cobalt}>REWARDS</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Cosmetic collection.</Txt>

        <Card style={{ marginTop: 18, padding: 0 }}>
          {(defs.data?.defs ?? []).map((d: any, index: number) => {
            const u = unlockMap.get(d.key);
            const owned = Boolean(u);
            return (
              <View key={d.key} style={{ paddingHorizontal: 13, paddingVertical: 11, borderTopWidth: index > 0 ? 1 : 0, borderTopColor: C.line }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyBold">{d.name}</Txt>
                    <Txt variant="caption" color={C.muted}>{d.description}</Txt>
                    <Txt variant="caption" color={C.muted}>{d.type}</Txt>
                  </View>
                  {owned ? (
                    <Button
                      title={u.equipped ? "Unequip" : "Equip"}
                      small
                      variant={u.equipped ? "outline" : "primary"}
                      onPress={async () => {
                        try {
                          if (u.equipped) await unequip.mutateAsync({ rewardKey: d.key });
                          else await equip.mutateAsync({ rewardKey: d.key });
                          unlocks.refetch();
                        } catch {}
                      }}
                    />
                  ) : (
                    <Txt variant="caption" color={C.muted}>Locked</Txt>
                  )}
                </View>
              </View>
            );
          })}
        </Card>
      </ScrollView>
    </Screen>
  );
}