import React, { useState } from "react";
import { getUserMessage } from "@/lib/userError";
import { useToast } from "@/components/toast-provider";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { BackBar, Badge, Card, EmptyState, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useLocalSearchParams } from "expo-router";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

const SCOPES = ["platform", "community", "workspace", "group", "contest", "event", "support"] as const;

export default function ScopeAccessScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const gutter = responsive.horizontalGutter;
  const toast = useToast();
  const params = useLocalSearchParams<{ scopeType?: string; scopeId?: string }>();
  const [scopeType, setScopeType] = useState(params.scopeType ?? "community");
  const [scopeId, setScopeId] = useState(params.scopeId ?? "");
  const [userIdInput, setUserIdInput] = useState("");
  const [roleKey, setRoleKey] = useState("");

  const sid = parseInt(scopeId, 10);
  const uid = parseInt(userIdInput, 10);
  const valid = Number.isFinite(sid);
  const roles = trpc.rbac.roles.list.useQuery({ scopeType: scopeType as any }, { enabled: true, retry: false });
  const assignments = trpc.rbac.assignments.list.useQuery({ scopeType, scopeId: valid ? sid : undefined }, { enabled: valid, retry: false });
  const assign = trpc.rbac.assignments.assign.useMutation({
    onSuccess: () => { assignments.refetch(); toast.show("Role assigned", "success"); },
    onError: (e) => toast.show(getUserMessage(e), "danger"),
  });
  const revoke = trpc.rbac.assignments.revoke.useMutation({
    onSuccess: () => { assignments.refetch(); toast.show("Role revoked", "success"); },
    onError: (e) => toast.show(getUserMessage(e), "danger"),
  });

  if (!user) return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24 }}><Txt variant="heading">Sign in required</Txt></View></Screen>;

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 36 }}>
        <Txt variant="label" color={C.cobalt}>ACCESS MANAGEMENT</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Scope access.</Txt>
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", marginTop: 12 }}>
          {SCOPES.map((s) => (
            <Pressable key={s} onPress={() => setScopeType(s)}><Badge label={s} tone={scopeType === s ? "accent" : "default"} /></Pressable>
          ))}
        </View>
        <TextInput value={scopeId} onChangeText={setScopeId} placeholder="Scope id" keyboardType="numeric" accessibilityLabel="Scope id" style={{ borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 8, marginTop: 8, color: C.foreground }} />

        <Txt variant="label" color={C.cobalt} style={{ marginTop: 16 }}>Assign</Txt>
        <TextInput value={userIdInput} onChangeText={setUserIdInput} placeholder="User id" keyboardType="numeric" accessibilityLabel="User id" style={{ borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 8, marginTop: 8, color: C.foreground }} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
          <View style={{ flexDirection: "row", gap: 6 }}>
            {(roles.data ?? []).map((r: any) => (
              <Pressable key={r.key} onPress={() => setRoleKey(r.key)}><Badge label={r.name} tone={roleKey === r.key ? "accent" : "default"} /></Pressable>
            ))}
          </View>
        </ScrollView>
        <Pressable onPress={() => { if (Number.isFinite(uid) && roleKey && valid) assign.mutate({ principalId: uid, roleKey, scopeType: scopeType as any, scopeId: sid, reason: "Assigned via scope access" }); }} accessibilityRole="button" accessibilityLabel="Assign">
          <Card style={{ padding: 12, marginTop: 8 }}><Txt variant="bodyBold">Assign selected role</Txt></Card>
        </Pressable>
        {assign.isError ? <Txt variant="caption" color={C.error}>{getUserMessage(assign.error)}</Txt> : null}

        <Txt variant="label" color={C.cobalt} style={{ marginTop: 16 }}>Current assignments</Txt>
        {valid && (assignments.isLoading ? <LoadingView label="Loading" /> : assignments.isError ? <ErrorView message={getUserMessage(assignments.error)} onRetry={() => assignments.refetch()} /> : (
          <View style={{ gap: 6, marginTop: 8 }}>
            {(assignments.data ?? []).length === 0 ? <EmptyState icon="users" title="No assignments." /> : null}
            {(assignments.data ?? []).map((a: any) => (
              <Card key={a.id} style={{ padding: 10, gap: 4 }}>
                <Txt variant="bodyBold">Principal #{a.principalId} · role #{a.roleId}</Txt>
                <Txt variant="caption" color={C.muted}>{a.status} {a.expiresAt ? `· expires ${new Date(a.expiresAt).toLocaleDateString()}` : ""}</Txt>
                <Pressable onPress={() => revoke.mutate({ assignmentId: a.id, reason: "Revoked" })}><Txt variant="caption" color={C.red}>Revoke</Txt></Pressable>
              </Card>
            ))}
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}