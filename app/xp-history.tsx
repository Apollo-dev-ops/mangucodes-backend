import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useRouter } from "expo-router";
import React from "react";
import { RefreshControl, ScrollView, View } from "react-native";

import { BackBar, Button, Card, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function XpHistoryScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const gutter = responsive.isMobile ? 16 : 24;

  const query = trpc.progression.xpHistory.useQuery(undefined, { enabled: Boolean(user) });

  if (!user && typeof window === "undefined") { 
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}>
          <Txt variant="display" style={{ marginTop: 4 }}>XP history.</Txt>
          <Card style={{ marginTop: 20 }}>
            <Txt variant="body">Sign in to see your XP history.</Txt>
            <Button title="Sign in" onPress={() => router.push("/welcome")} style={{ marginTop: 12 }} />
          </Card>
        </ScrollView>
      </Screen>
    );
  }

  if (query.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView />
      </Screen>
    );
  }

  if (query.isError) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} />
      </Screen>
    );
  }

  const rows = query.data ?? [];

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => { void query.refetch(); }} tintColor={C.cobalt} />}
      >
        <Txt variant="label" color={C.cobalt}>YOUR XP</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>XP history.</Txt>

        <Card style={{ marginTop: 18, padding: 0 }}>
          {rows.length === 0 ? (
            <View style={{ padding: 18, alignItems: "center" }}>
              <Txt variant="caption" color={C.muted}>No XP earned yet.</Txt>
            </View>
          ) : (
            rows.map((row: any, index: number) => (
              <View key={row.id} style={{ paddingHorizontal: 13, paddingVertical: 11, borderTopWidth: index > 0 ? 1 : 0, borderTopColor: C.line }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyBold">{row.activityType}</Txt>
                    <Txt variant="caption" color={C.muted}>{new Date(row.createdAt).toLocaleString()}</Txt>
                  </View>
                  <Txt variant="monoSm" color={C.cobalt}>+{row.amount} XP</Txt>
                </View>
              </View>
            ))
          )}
        </Card>
      </ScrollView>
    </Screen>
  );
}