import React, { useState } from "react";
import { getUserMessage } from "@/lib/userError";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { BackBar, Badge, Card, EmptyState, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { useToast } from "@/components/toast-provider";
import { trpc } from "@/lib/trpc";

export default function PlatformStaffScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const gutter = responsive.horizontalGutter;
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [userIdInput, setUserIdInput] = useState("");
  const [roleKey, setRoleKey] = useState("platform.moderator");

  const staff = trpc.rbac.platform.staff.useQuery(undefined, { retry: false });
  const roles = trpc.rbac.roles.list.useQuery({ scopeType: "platform" });
  const toast = useToast();
  const assign = trpc.rbac.assignments.assign.useMutation({ onSuccess: () => { staff.refetch(); toast.show("Assigned", "success"); } });
  const revoke = trpc.rbac.assignments.revoke.useMutation({ onSuccess: () => { staff.refetch(); toast.show("Revoked", "success"); } });

  if (!user) {
    return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24 }}><Txt variant="heading">Access denied</Txt><Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>Platform administrators only.</Txt></View></Screen>;
  }

  const body = (
    <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 36 }}>
      <Txt variant="label" color={C.cobalt}>ADMIN CENTRE</Txt>
      <Txt variant="display" style={{ marginTop: 4 }}>Staff &amp; Access.</Txt>
      <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>Platform role assignments.</Txt>

      {staff.isLoading ? <LoadingView label="Loading staff" /> : staff.isError ? <ErrorView message={getUserMessage(staff.error)} onRetry={() => staff.refetch()} /> : (
        <View style={{ gap: 8, marginTop: 16 }}>
          {(staff.data ?? []).length === 0 ? <EmptyState icon="users" title="No platform assignments yet." /> : null}
          {(staff.data ?? []).map((a: any) => (
            <Card key={a.id} style={{ padding: 12, gap: 4 }}>
              <Txt variant="bodyBold">Principal #{a.principalId}</Txt>
              <Txt variant="caption" color={C.muted}>Role #{a.roleId} · {a.status} {a.expiresAt ? `· expires ${new Date(a.expiresAt).toLocaleDateString()}` : ""}</Txt>
              <Pressable onPress={() => revoke.mutate({ assignmentId: a.id, reason: "Revoked by admin" })} accessibilityRole="button" accessibilityLabel="Revoke assignment">
                <Txt variant="caption" color={C.red}>Revoke</Txt>
              </Pressable>
            </Card>
          ))}
        </View>
      )}

      <Txt variant="label" color={C.cobalt} style={{ marginTop: 24 }}>Assign role</Txt>
      <View style={{ gap: 8, marginTop: 8 }}>
        <TextInput
          value={userIdInput}
          onChangeText={(v) => { setUserIdInput(v); const n = parseInt(v, 10); setSelectedUserId(Number.isFinite(n) ? n : null); }}
          placeholder="User id"
          keyboardType="numeric"
          accessibilityLabel="User id"
          style={{ borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 8, color: C.foreground }}
        />
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
          {(roles.data ?? []).map((r: any) => (
            <Pressable key={r.key} onPress={() => setRoleKey(r.key)}>
              <Badge label={r.name} tone={roleKey === r.key ? "accent" : "default"} />
            </Pressable>
          ))}
        </View>
        <Pressable onPress={() => { if (selectedUserId) assign.mutate({ principalId: selectedUserId, roleKey, scopeType: "platform", reason: "Assigned via Staff & Access" }); }} accessibilityRole="button" accessibilityLabel="Assign role">
          <Card style={{ padding: 12 }}><Txt variant="bodyBold">Assign selected role to user id {selectedUserId ?? "—"}</Txt></Card>
        </Pressable>
        {assign.isError ? <Txt variant="caption" color={C.error}>{getUserMessage(assign.error)}</Txt> : null}
      </View>
    </ScrollView>
  );

  return (
    <Screen responsive={responsive}>
      <BackBar />
      {responsive.isDesktop ? (
        <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start", paddingHorizontal: 20, paddingTop: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>{body}</View>
        </View>
      ) : body}
    </Screen>
  );
}