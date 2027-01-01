import React, { useState } from "react";
import { getUserMessage } from "@/lib/userError";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { BackBar, Badge, Card, EmptyState, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { useToast } from "@/components/toast-provider";
import { trpc } from "@/lib/trpc";

export default function GroupAdminScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const gutter = responsive.horizontalGutter;
  const [conversationId, setConversationId] = useState("");

  const cid = parseInt(conversationId, 10);
  const valid = Number.isFinite(cid);
  const members = trpc.rbac.group.members.useQuery({ conversationId: cid }, { enabled: valid, retry: false });
  const toast = useToast();
  const assign = trpc.rbac.group.assignRole.useMutation({ onSuccess: () => { members.refetch(); toast.show("Role assigned", "success"); } });

  if (!user) return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24 }}><Txt variant="heading">Sign in required</Txt></View></Screen>;

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 36 }}>
        <Txt variant="label" color={C.primary}>GROUP ADMIN</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Group conversation roles.</Txt>
        <TextInput value={conversationId} onChangeText={setConversationId} placeholder="Conversation id" keyboardType="numeric" accessibilityLabel="Conversation id" style={{ borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 8, marginTop: 12, color: C.foreground }} />
        {valid && (members.isLoading ? <LoadingView label="Loading members" /> : members.isError ? <ErrorView message={getUserMessage(members.error)} onRetry={() => members.refetch()} /> : (
          <View style={{ gap: 8, marginTop: 12 }}>
            {(members.data ?? []).map((m: any) => (
              <Card key={m.id} style={{ padding: 12, gap: 6 }}>
                <Txt variant="bodyBold">User #{m.userId}</Txt>
                <Badge label={m.role} tone="default" />
                <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                  {(["owner", "admin", "member"] as const).map((r) => (
                    <Pressable key={r} onPress={() => assign.mutate({ conversationId: cid, userId: m.userId, role: r })} accessibilityRole="button" accessibilityLabel={`Set ${r}`}>
                      <Badge label={r} tone={m.role === r ? "accent" : "default"} />
                    </Pressable>
                  ))}
                </View>
              </Card>
            ))}
            {(members.data ?? []).length === 0 ? <EmptyState icon="users" title="No members." /> : null}
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}