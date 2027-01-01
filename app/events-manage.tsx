import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Card, Chip, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function EventsManageScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const communities = trpc.community.communities.useQuery();
  const [communityId, setCommunityId] = useState<number | undefined>(undefined);
  const query = trpc.events.list.useQuery(communityId ? { communityId } : undefined);

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 30 }}>
        <Txt variant="label" color={C.primary}>ACCESS MANAGEMENT</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Event access.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6, maxWidth: 340 }}>
          Assign and revoke roles for each event. Each event is its own scope.
        </Txt>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, paddingVertical: 12 }}>
          <Chip label="All" active={communityId === undefined} onPress={() => setCommunityId(undefined)} />
          {(communities.data ?? []).map((c: any) => (
            <Chip key={c.id} label={`${c.icon ?? ""} ${c.name}`} active={communityId === c.id} onPress={() => setCommunityId(c.id)} />
          ))}
        </ScrollView>

        {query.isLoading ? (
          <LoadingView />
        ) : query.isError ? (
          <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} />
        ) : (
          <View style={{ gap: 10, marginTop: 12 }}>
            {(query.data ?? []).map((event: any) => (
              <Card key={event.id} style={{ padding: 14 }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyBold" numberOfLines={1}>{event.title}</Txt>
                    <Txt variant="caption" color={C.muted}>Event #{event.id}</Txt>
                  </View>
                  <Pressable onPress={() => router.push(`/scope-access?scopeType=event&scopeId=${event.id}`)}>
                    <Txt variant="caption" color={C.primary}>Manage access</Txt>
                  </Pressable>
                </View>
              </Card>
            ))}
            {!(query.data ?? []).length ? <Txt variant="caption" color={C.muted}>No events yet.</Txt> : null}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}