import { useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Card, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function LearningManageScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const query = trpc.learn.paths.useQuery();

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 30 }}>
        <Txt variant="label" color={C.primary}>ACCESS MANAGEMENT</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Learning access.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6, maxWidth: 340 }}>
          Learning roles are platform-scoped. Manage them on the platform scope.
        </Txt>

        <Pressable onPress={() => router.push(`/scope-access?scopeType=platform`)} style={{ marginTop: 16 }}>
          <Card style={{ padding: 14 }}>
            <Txt variant="bodyBold">Manage platform learning roles</Txt>
            <Txt variant="caption" color={C.muted}>Opens platform scope access.</Txt>
          </Card>
        </Pressable>

        {query.isLoading ? (
          <LoadingView />
        ) : query.isError ? (
          <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} />
        ) : (
          <View style={{ gap: 10, marginTop: 20 }}>
            <Txt variant="label" color={C.primary}>LEARNING PATHS</Txt>
            {(query.data ?? []).map((path: any) => (
              <Card key={path.id} style={{ padding: 14 }}>
                <Txt variant="bodyBold" numberOfLines={1}>{path.title}</Txt>
                <Txt variant="caption" color={C.muted}>{path.slug} · {path.subject}</Txt>
              </Card>
            ))}
            {!(query.data ?? []).length ? <Txt variant="caption" color={C.muted}>No learning paths yet.</Txt> : null}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}