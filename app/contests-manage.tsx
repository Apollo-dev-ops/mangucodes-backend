import { useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Card, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function ContestsManageScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const query = trpc.contests.list.useQuery();

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 30 }}>
        <Txt variant="label" color={C.primary}>ACCESS MANAGEMENT</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Contest access.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6, maxWidth: 340 }}>
          Assign and revoke roles for each contest. Each contest is its own scope.
        </Txt>

        {query.isLoading ? (
          <LoadingView />
        ) : query.isError ? (
          <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} />
        ) : (
          <View style={{ gap: 10, marginTop: 20 }}>
            {(query.data ?? []).map((contest: any) => (
              <Card key={contest.id} style={{ padding: 14 }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyBold" numberOfLines={1}>{contest.title}</Txt>
                    <Txt variant="caption" color={C.muted}>Contest #{contest.id}</Txt>
                  </View>
                  <Pressable onPress={() => router.push(`/scope-access?scopeType=contest&scopeId=${contest.id}`)}>
                    <Txt variant="caption" color={C.primary}>Manage access</Txt>
                  </Pressable>
                </View>
              </Card>
            ))}
            {!(query.data ?? []).length ? <Txt variant="caption" color={C.muted}>No contests yet.</Txt> : null}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}