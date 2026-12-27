import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { BackBar, Card, EmptyState, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { CommonsRail } from "@/components/commons-rail";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function MembersScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const [q, setQ] = useState("");
  const profiles = trpc.commons.profiles.list.useQuery();
  const gutter = responsive.horizontalGutter;

  const filtered = (profiles.data ?? []).filter((p: any) => {
    if (!q.trim()) return true;
    const needle = q.trim().toLowerCase();
    return (p.username ?? "").toLowerCase().includes(needle)
      || (p.displayName ?? "").toLowerCase().includes(needle)
      || (p.bio ?? "").toLowerCase().includes(needle)
      || (p.skills ?? "").toLowerCase().includes(needle);
  });

  const body = (
    <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 36 }}>
      <Txt variant="label" color={C.cobalt}>COMMONS</Txt>
      <Txt variant="display" style={{ marginTop: 4 }}>Member directory.</Txt>
      <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>Find people by name, skill or presence.</Txt>
      <View style={{ marginTop: 12 }}>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search members"
          placeholderTextColor={C.faint}
          accessibilityLabel="Search members"
          style={{ borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: C.surface }}
        />
      </View>
      {profiles.isLoading ? (
        <LoadingView label="Loading members" />
      ) : profiles.isError ? (
        <ErrorView message={getUserMessage(profiles.error)} onRetry={() => profiles.refetch()} />
      ) : filtered.length === 0 ? (
        <View style={{ marginTop: 16 }}><EmptyState icon="users" title="No members found." body={q.trim() ? "Try a different search." : "No members have joined yet."} /></View>
      ) : (
        <View style={{ gap: 8, marginTop: 16 }}>
          {filtered.map((p: any) => (
            <Pressable key={p.userId} onPress={() => router.push(`/commons-profile?id=${p.userId}` as any)} accessibilityRole="button" accessibilityLabel={`Open ${p.displayName ?? p.username ?? "member"} profile`}>
              <Card style={{ padding: 12, flexDirection: "row", alignItems: "center", gap: 10 }}>
                <View style={{ width: 36, height: 36, borderRadius: 8, backgroundColor: C.cobaltSoft, alignItems: "center", justifyContent: "center", position: "relative" }}>
                  <Feather name="user" size={16} color={C.cobalt} />
                  <View style={{ position: "absolute", right: -2, bottom: -2, width: 10, height: 10, borderRadius: 5, backgroundColor: (p.presence === "online" ? "#22c55e" : p.presence === "away" ? "#f59e0b" : p.presence === "busy" || p.presence === "dnd" ? "#ef4444" : "#9ca3af"), borderWidth: 2, borderColor: C.surface }} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt variant="bodyBold" numberOfLines={1}>{p.displayName ?? p.username ?? `Member #${p.userId}`}</Txt>
                  <Txt variant="caption" color={C.muted} numberOfLines={1}>@{p.username} · {p.presence ?? "online"}</Txt>
                  {p.skills ? <Txt variant="caption" color={C.muted} numberOfLines={1} style={{ marginTop: 2 }}>{p.skills}</Txt> : null}
                </View>
                <Feather name="chevron-right" size={14} color={C.muted} />
              </Card>
            </Pressable>
          ))}
        </View>
      )}
    </ScrollView>
  );

  return (
    <Screen responsive={responsive}>
      <BackBar />
      {responsive.isDesktop ? (
        <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start", paddingHorizontal: 20, paddingTop: 8 }}>
          <View style={{ width: 240 }}><CommonsRail /></View>
          <View style={{ flex: 1, minWidth: 0 }}>{body}</View>
        </View>
      ) : (
        <>
          <View style={{ paddingHorizontal: gutter, paddingTop: 8 }}><CommonsRail /></View>
          {body}
        </>
      )}
    </Screen>
  );
}
