import React, { useState } from "react";
import { getUserMessage } from "@/lib/userError";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { BackBar, Card, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { useToast } from "@/components/toast-provider";
import { trpc } from "@/lib/trpc";

export default function RoleBuilderScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const gutter = responsive.horizontalGutter;
  const [communityId, setCommunityId] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedPerms, setSelectedPerms] = useState<string[]>([]);

  const cid = parseInt(communityId, 10);
  const perms = trpc.rbac.permissions.list.useQuery();
  const toast = useToast();
  const create = trpc.rbac.roles.create.useMutation({ onSuccess: () => toast.show("Role created", "success") });

  const togglePerm = (key: string) => {
    setSelectedPerms((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  if (!user) return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24 }}><Txt variant="heading">Sign in required</Txt></View></Screen>;

  const body = (
    <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 36 }}>
      <Txt variant="label" color={C.cobalt}>ROLE BUILDER</Txt>
      <Txt variant="display" style={{ marginTop: 4 }}>Create a custom role.</Txt>
      <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>Community scope only.</Txt>

      <View style={{ gap: 8, marginTop: 16 }}>
        <TextInput value={communityId} onChangeText={setCommunityId} placeholder="Community id" keyboardType="numeric" accessibilityLabel="Community id" style={{ borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 8, color: C.foreground }} />
        <TextInput value={name} onChangeText={setName} placeholder="Role name" accessibilityLabel="Role name" style={{ borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 8, color: C.foreground }} />
        <TextInput value={description} onChangeText={setDescription} placeholder="Description" accessibilityLabel="Description" style={{ borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 8, color: C.foreground }} />
      </View>

      <Txt variant="label" color={C.cobalt} style={{ marginTop: 16 }}>Permissions</Txt>
      <View style={{ gap: 6, marginTop: 8 }}>
        {(perms.data ?? []).map((p: any) => (
          <Pressable key={p.key} onPress={() => togglePerm(p.key)} accessibilityRole="button" accessibilityLabel={p.key}>
            <Card style={{ padding: 8, backgroundColor: selectedPerms.includes(p.key) ? C.subtle : undefined }}>
              <Txt variant="bodyBold">{p.label}</Txt>
              <Txt variant="caption" color={C.muted}>{p.key} · {p.category}</Txt>
            </Card>
          </Pressable>
        ))}
      </View>

      <Pressable
        onPress={() => {
          if (!name.trim() || !Number.isFinite(cid)) return;
          create.mutate({ scopeType: "community", scopeId: cid, name, description, permissions: selectedPerms });
        }}
        accessibilityRole="button"
        accessibilityLabel="Create role"
      >
        <Card style={{ padding: 12, marginTop: 16 }}><Txt variant="bodyBold">Create role</Txt></Card>
      </Pressable>
      {create.isError ? <Txt variant="caption" color={C.error} style={{ marginTop: 8 }}>{getUserMessage(create.error)}</Txt> : null}
      {create.isSuccess ? <Txt variant="caption" color={C.success} style={{ marginTop: 8 }}>Role created.</Txt> : null}
    </ScrollView>
  );

  return (
    <Screen responsive={responsive}>
      <BackBar />
      {responsive.isDesktop ? <View style={{ flex: 1, minWidth: 0 }}>{body}</View> : body}
    </Screen>
  );
}