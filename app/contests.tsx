import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Card, Chip, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";

import { countdown, formatDateTime } from "@/lib/format";
import { trpc } from "@/lib/trpc";

function phaseOf(contest: { startsAt: Date | string; endsAt: Date | string; status: string }) {
  const now = Date.now();
  if (contest.status === "cancelled") return { label: "CANCELLED", tone: "danger" as const };
  if (new Date(contest.startsAt).getTime() > now) return { label: "UPCOMING", tone: "primary" as const };
  if (new Date(contest.endsAt).getTime() > now) return { label: "LIVE", tone: "success" as const };
  return { label: "ENDED", tone: "default" as const };
}

export default function ContestsScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const styles = createStyles(C);
  const router = useRouter();
  const query = trpc.contests.list.useQuery();

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 30 }} showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.primary}>COMPETE</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Contests.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6, maxWidth: 340 }}>
          Timed problem sets, club-wide standings and bragging rights. Register early; lab machines are limited.
        </Txt>

        {query.isLoading ? (
          <LoadingView />
        ) : query.isError ? (
          <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} />
        ) : (
          <View style={{ gap: 12, marginTop: 20 }}>
            {(query.data ?? []).map((contest) => {
              const phase = phaseOf(contest);
              return (
                <Pressable key={contest.id} onPress={() => router.push(`/contest/${contest.slug}`)}>
                  <Card style={{ padding: 0, overflow: "hidden" }}>
                    <View style={{ padding: 16 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                        <Chip label={phase.label} tone={phase.tone} />
                        <Txt variant="monoSm" color={C.faint}>
                          {phase.label === "UPCOMING" ? countdown(contest.startsAt).toUpperCase() : new Date(contest.startsAt).getFullYear()}
                        </Txt>
                      </View>
                      <Txt variant="heading" style={{ marginTop: 10 }}>{contest.title}</Txt>
                      <Txt variant="caption" color={C.muted} numberOfLines={2} style={{ marginTop: 5, lineHeight: 18 }}>{contest.description}</Txt>
                      <View style={{ flexDirection: "row", gap: 14, marginTop: 12, flexWrap: "wrap" }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                          <Feather name="calendar" size={12} color={C.muted} />
                          <Txt variant="monoSm" color={C.muted}>{formatDateTime(contest.startsAt)}</Txt>
                        </View>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                          <Feather name="users" size={12} color={C.muted} />
                          <Txt variant="monoSm" color={C.muted}>{contest.registeredCount} registered</Txt>
                        </View>
                      </View>
                    </View>
                    <View style={styles.footer}>
                      <Txt variant="monoSm" color={contest.registered ? C.green : C.primary}>
                        {contest.registered ? "YOU ARE REGISTERED" : phase.label === "ENDED" ? "VIEW STANDINGS" : "REGISTRATION OPEN"}
                      </Txt>
                      <Feather name="arrow-up-right" size={15} color={C.ink} />
                    </View>
                  </Card>
                </Pressable>
              );
            })}
          </View>
        )}

        <Card style={{ marginTop: 20, backgroundColor: C.primary, borderWidth: 0 }}>
          <Txt variant="label" color={C.paper}>HOUSE RULES</Txt>
          <Txt variant="body" color={C.paper} style={{ marginTop: 8, lineHeight: 22 }}>
            Work alone unless the contest says otherwise. No AI assistants during a timed round. Ask a mentor if a statement is unclear, not for the answer.
          </Txt>
          <Txt variant="monoSm" color={C.paper} style={{ marginTop: 10, opacity: 0.85 }}>— THE MANGUCODES COMMITTEE</Txt>
        </Card>
      </ScrollView>
    </Screen>
  );
}

const createStyles = (C: ReturnType<typeof useDesignColors>) => ({
  footer: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: C.paper,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
});
