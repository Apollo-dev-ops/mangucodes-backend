import { useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Card, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function SupportManageScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const query = trpc.support.tickets.useQuery(undefined, { enabled: true });

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 30 }}>
        <Txt variant="label" color={C.primary}>ACCESS MANAGEMENT</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Support access.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6, maxWidth: 340 }}>
          Support roles are platform-scoped. Manage them on the platform scope.
        </Txt>

        <Pressable onPress={() => router.push(`/scope-access?scopeType=support`)} style={{ marginTop: 16 }}>
          <Card style={{ padding: 14 }}>
            <Txt variant="bodyBold">Manage support scope roles</Txt>
            <Txt variant="caption" color={C.muted}>Opens support scope access.</Txt>
          </Card>
        </Pressable>

        <Pressable onPress={() => router.push(`/scope-access?scopeType=platform`)} style={{ marginTop: 8 }}>
          <Card style={{ padding: 14 }}>
            <Txt variant="bodyBold">Manage platform support roles</Txt>
            <Txt variant="caption" color={C.muted}>Opens platform scope access.</Txt>
          </Card>
        </Pressable>

        {query.isLoading ? (
          <LoadingView />
        ) : query.isError ? (
          <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} />
        ) : (
          <View style={{ gap: 10, marginTop: 20 }}>
            <Txt variant="label" color={C.primary}>OPEN TICKETS</Txt>
            {(query.data ?? []).map((t: any) => (
              <Card key={t.id} style={{ padding: 14 }}>
                <Txt variant="bodyBold" numberOfLines={1}>{t.subject}</Txt>
                <Txt variant="caption" color={C.muted}>{t.category} · {t.status} · #{t.id}</Txt>
              </Card>
            ))}
            {!(query.data ?? []).length ? <Txt variant="caption" color={C.muted}>No tickets yet.</Txt> : null}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}