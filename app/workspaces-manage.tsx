import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { BackBar, Button, Card, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { getUserMessage } from "@/lib/userError";
import { useToast } from "@/components/toast-provider";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function WorkspacesManageScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const toast = useToast();
  const query = trpc.workspaces.list.useQuery();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const create = trpc.workspaces.create.useMutation({
    onSuccess: () => { setName(""); setSlug(""); query.refetch(); toast.show("Workspace created", "success"); },
    onError: (e) => toast.show(getUserMessage(e), "danger"),
  });

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 30 }}>
        <Txt variant="label" color={C.cobalt}>ACCESS MANAGEMENT</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Workspaces.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6, maxWidth: 340 }}>
          Workspaces group users and resources. Each workspace is its own RBAC scope.
        </Txt>

        <Card style={{ padding: 14, marginTop: 16, gap: 8 }}>
          <Txt variant="bodyBold">Create workspace</Txt>
          <TextInput value={name} onChangeText={setName} placeholder="Name" accessibilityLabel="Workspace name" style={{ borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 8, color: C.foreground }} />
          <TextInput value={slug} onChangeText={setSlug} placeholder="slug" accessibilityLabel="Workspace slug" style={{ borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 8, color: C.foreground }} />
          <Button title="Create" onPress={() => { if (name.trim() && slug.trim()) create.mutate({ name: name.trim(), slug: slug.trim() }); }} loading={create.isPending} />
          {create.isError ? <Txt variant="caption" color={C.error}>{getUserMessage(create.error)}</Txt> : null}
        </Card>

        {query.isLoading ? (
          <LoadingView />
        ) : query.isError ? (
          <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} />
        ) : (
          <View style={{ gap: 10, marginTop: 20 }}>
            {(query.data ?? []).map((w: any) => (
              <Card key={w.id} style={{ padding: 14 }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyBold" numberOfLines={1}>{w.name}</Txt>
                    <Txt variant="caption" color={C.muted}>{w.slug} · #{w.id}</Txt>
                  </View>
                  <Pressable onPress={() => router.push(`/scope-access?scopeType=workspace&scopeId=${w.id}`)}>
                    <Txt variant="caption" color={C.cobalt}>Manage access</Txt>
                  </Pressable>
                </View>
              </Card>
            ))}
            {!(query.data ?? []).length ? <Txt variant="caption" color={C.muted}>No workspaces yet.</Txt> : null}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}