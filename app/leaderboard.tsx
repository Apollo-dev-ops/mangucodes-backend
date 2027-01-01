import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { Avatar, BackBar, Card, ErrorView, LoadingView, Screen, Segmented, Txt } from "@/components/kit";
import { RADIUS } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";

export default function LeaderboardScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const [period, setPeriod] = useState<"week" | "all">("week");
  const query = trpc.community.leaderboard.useQuery({ period });

  const rows = query.data ?? [];
  const top = rows.slice(0, 3);
  const rest = rows.slice(3);

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }} showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.primary}>THE STANDINGS</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Leaderboard.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6, maxWidth: 340 }}>
          XP comes from lessons, reviewed solutions, projects and helping people in The Lab. Consistency wins.
        </Txt>

        <View style={{ marginTop: 16 }}>
          <Segmented
            options={[
              { value: "week", label: "This week" },
              { value: "all", label: "All time" },
            ]}
            value={period}
            onChange={(value) => setPeriod(value as "week" | "all")}
          />
        </View>

        {query.isLoading ? (
          <LoadingView />
        ) : query.isError ? (
          <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} />
        ) : (
          <>
            <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, marginTop: 24 }}>
              {[1, 0, 2].map((position) => {
                const member = top[position];
                if (!member) return <View key={position} style={{ flex: 1 }} />;
                const height = position === 0 ? 132 : position === 1 ? 110 : 96;
                return (
                  <Pressable key={member.userId} onPress={() => router.push(`/member/${member.username}`)} style={{ flex: 1 }}>
                    <View style={{ alignItems: "center" }}>
                      {position === 0 ? <Feather name="award" size={18} color={C.primary} style={{ marginBottom: 4 }} /> : null}
                      <Avatar avatar={member.avatar} size={position === 0 ? 54 : 42} />
                      <Txt variant="bodyBold" numberOfLines={1} style={{ marginTop: 6, fontSize: 13 }}>{member.displayName}</Txt>
                      <Txt variant="monoSm" color={C.muted}>{member.xp} XP</Txt>
                      <View style={[styles.podium, { height, backgroundColor: position === 0 ? C.primary : C.cream, borderColor: position === 0 ? C.ink : C.line }]}>
                        <Txt variant="title" style={{ fontSize: 28 }}>{position + 1}</Txt>
                      </View>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <Card style={{ padding: 0, marginTop: 18 }}>
              {rest.map((member, index) => {
                const me = member.userId === user?.id;
                return (
                  <Pressable
                    key={member.userId}
                    onPress={() => router.push(`/member/${member.username}`)}
                    style={({ pressed }) => [
                      styles.row,
                      index > 0 && { borderTopWidth: 1, borderTopColor: C.line },
                      me && { backgroundColor: C.accentSurface },
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <Txt variant="monoSm" color={C.faint} style={{ width: 26 }}>{String(member.rank).padStart(2, "0")}</Txt>
                    <Avatar avatar={member.avatar} size={34} />
                    <View style={{ flex: 1 }}>
                      <Txt variant="bodyBold" numberOfLines={1}>{member.displayName}{me ? " (you)" : ""}</Txt>
                      <Txt variant="monoSm" color={C.muted}>
                        {member.solved > 0 ? `${member.solved} solved` : "Warming up"}
                        {member.staffRole !== "none" ? ` · ${member.staffRole}` : ""}
                      </Txt>
                    </View>
                    <Txt variant="monoSm" color={C.ink}>{member.xp} XP</Txt>
                    <Feather name="chevron-right" size={14} color={C.faint} />
                  </Pressable>
                );
              })}
              {!rest.length ? (
                <View style={{ padding: 18, alignItems: "center" }}>
                  <Txt variant="caption" color={C.muted}>Not enough activity yet. Be the first name here.</Txt>
                </View>
              ) : null}
            </Card>

            <Card style={{ marginTop: 20 }}>
              <Txt variant="label" color={C.primary}>HOW XP WORKS</Txt>
              <View style={{ gap: 7, marginTop: 10 }}>
                {[
                  ["Complete a lesson", "+25 XP"],
                  ["Get a solution reviewed", "+60 XP"],
                  ["Publish a project", "+100 XP"],
                  ["Start a discussion", "+10 XP"],
                  ["Help someone with a reply", "+8 XP"],
                  ["Have your answer accepted", "+40 XP"],
                ].map(([label, xp]) => (
                  <View key={label} style={{ flexDirection: "row", justifyContent: "space-between" }}>
                    <Txt variant="caption" color={C.inkSoft}>{label}</Txt>
                    <Txt variant="monoSm" color={C.primary}>{xp}</Txt>
                  </View>
                ))}
              </View>
            </Card>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = {
  podium: { width: "100%", borderTopLeftRadius: RADIUS.md, borderTopRightRadius: RADIUS.md, borderWidth: 1, borderBottomWidth: 0, marginTop: 12, alignItems: "center" as const, justifyContent: "center" as const },
  row: { flexDirection: "row" as const, alignItems: "center" as const, gap: 10, paddingHorizontal: 13, paddingVertical: 11 },
};
