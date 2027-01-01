import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useNow } from "@/hooks/use-now";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { RADIUS } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/components/toast-provider";
import { countdown, formatDateTimeShort } from "@/lib/format";
import { trpc } from "@/lib/trpc";

export default function ContestScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const now = useNow();
  const styles = createStyles(C);
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const toast = useToast();
  const query = trpc.contests.detail.useQuery({ slug: slug ?? "" }, { enabled: Boolean(slug) });
  const register = trpc.contests.register.useMutation({
    onSuccess: () => {
      utils.contests.detail.invalidate({ slug });
      utils.contests.list.invalidate();
      toast.show("Registered for contest", "success");
    },
  });
  const unregister = trpc.contests.unregister.useMutation({
    onSuccess: () => {
      utils.contests.detail.invalidate({ slug });
      utils.contests.list.invalidate();
      toast.show("Registration cancelled", "success");
    },
  });

  if (query.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView label="Loading contest" />
      </Screen>
    );
  }
  if (query.isError || !query.data) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(query.error, "This contest could not be found.")} onRetry={() => query.refetch()} />
      </Screen>
    );
  }

  const contest = query.data;
  const live = new Date(contest.startsAt).getTime() <= now && new Date(contest.endsAt).getTime() > now;
  const upcoming = new Date(contest.startsAt).getTime() > now;
  const ended = new Date(contest.endsAt).getTime() <= now;

  return (
    <Screen responsive={responsive}>
      <BackBar right={<Chip label={live ? "LIVE" : upcoming ? "UPCOMING" : "ENDED"} tone={live ? "success" : upcoming ? "primary" : "default"} />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.primary}>CLUB CONTEST</Txt>
        <Txt variant="display" style={{ marginTop: 5 }}>{contest.title}</Txt>
        <Txt variant="body" color={C.inkSoft} style={{ marginTop: 10, lineHeight: 23 }}>{contest.description}</Txt>

        <View style={{ flexDirection: "row", gap: 9, marginTop: 16 }}>
          <View style={styles.meta}>
            <Feather name="calendar" size={14} color={C.ink} />
            <View>
              <Txt variant="label" color={C.faint}>STARTS</Txt>
              <Txt variant="monoSm">{formatDateTimeShort(contest.startsAt)}</Txt>
            </View>
          </View>
          <View style={styles.meta}>
            <Feather name="flag" size={14} color={C.ink} />
            <View>
              <Txt variant="label" color={C.faint}>ENDS</Txt>
              <Txt variant="monoSm">{formatDateTimeShort(contest.endsAt)}</Txt>
            </View>
          </View>
        </View>

        {live ? (
          <Card tone="accent" style={{ marginTop: 14, borderColor: C.ink, flexDirection: "row", alignItems: "center", gap: 10 }}>
            <View style={styles.liveDot} />
            <View style={{ flex: 1 }}>
              <Txt variant="bodyBold">The clock is running.</Txt>
              <Txt variant="caption" color={C.inkSoft}>Ends {formatDateTimeShort(contest.endsAt)}. Submit early and often.</Txt>
            </View>
          </Card>
        ) : upcoming ? (
          <Card style={{ marginTop: 14, backgroundColor: C.primary, borderWidth: 0 }}>
            {contest.registered ? (
              <>
                <Txt variant="label" color={C.paper}>YOU&apos;RE IN</Txt>
                <Txt variant="heading" color={C.paper} style={{ marginTop: 6 }}>Your spot is reserved.</Txt>
                <Txt variant="caption" color={C.paper} style={{ marginTop: 4, opacity: 0.88 }}>
                  Starts {countdown(contest.startsAt)}. We will keep a seat for you.
                </Txt>
                <Pressable onPress={() => unregister.mutate({ contestId: contest.id })} style={{ marginTop: 18 }}>
                  <Txt variant="monoSm" color={C.paper}>CHANGE YOUR MIND? CANCEL REGISTRATION</Txt>
                </Pressable>
              </>
            ) : (
              <>
                <Txt variant="label" color={C.paper}>STARTS {countdown(contest.startsAt).toUpperCase()}</Txt>
                <Txt variant="heading" color={C.paper} style={{ marginTop: 6 }}>Register to reserve your spot.</Txt>
                <Txt variant="caption" color={C.paper} style={{ marginTop: 4, opacity: 0.88 }}>
                  {contest.registeredCount} {contest.registeredCount === 1 ? "member" : "members"} already registered.
                </Txt>
                <Button
                  title="Register for this contest"
                  variant="secondary"
                  icon="arrow-right"
                  onPress={() => (user ? register.mutate({ contestId: contest.id }) : router.push("/welcome"))}
                  loading={register.isPending}
                  style={{ marginTop: 14 }}
                />
              </>
            )}
          </Card>
        ) : null}

        {contest.rules ? (
          <Card style={{ marginTop: 16 }}>
            <Txt variant="label" color={C.primary}>RULES</Txt>
            <Txt variant="body" style={{ marginTop: 7, lineHeight: 22 }}>{contest.rules}</Txt>
          </Card>
        ) : null}

        <View style={{ marginTop: 24 }}>
          <Txt variant="heading">Problems</Txt>
          <Txt variant="caption" color={C.muted} style={{ marginTop: 3 }}>{contest.problems.length} problems in this set</Txt>
          <View style={{ gap: 8, marginTop: 12 }}>
            {contest.problems.length ? (
              contest.problems.map((problem, index) => (
                <Pressable key={problem.id} onPress={() => router.push(`/problem/${problem.slug}`)}>
                  <Card style={{ padding: 13 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                      <Txt variant="monoSm" color={C.faint} style={{ width: 22 }}>{String(index + 1).padStart(2, "0")}</Txt>
                      <View style={{ flex: 1 }}>
                        <Txt variant="bodyBold">{problem.title}</Txt>
                        <Txt variant="monoSm" color={C.muted} style={{ marginTop: 2 }}>{problem.topic} · {problem.difficulty.toUpperCase()}</Txt>
                      </View>
                      <Feather name="chevron-right" size={15} color={C.faint} />
                    </View>
                  </Card>
                </Pressable>
              ))
            ) : (
              <Txt variant="caption" color={C.faint}>Problems will be published when the contest starts.</Txt>
            )}
          </View>
        </View>

        {ended || contest.standings.length ? (
          <View style={{ marginTop: 24 }}>
            <Txt variant="heading">Standings</Txt>
            <Txt variant="caption" color={C.muted} style={{ marginTop: 3 }}>Final results, checked by the committee</Txt>
            <Card style={{ padding: 0, marginTop: 12 }}>
              {contest.standings.length ? (
                contest.standings.map((row, index) => (
                  <View key={row.id} style={[styles.standingRow, index > 0 && { borderTopWidth: 1, borderTopColor: C.line }]}>
                    <Txt variant="title" color={row.rank === 1 ? C.primary : C.muted} style={{ width: 34, fontSize: 20 }}>{row.rank}</Txt>
                    <Txt variant="body" style={{ flex: 1 }}>{row.displayName}</Txt>
                    <Txt variant="monoSm" color={C.muted}>{row.solved} solved</Txt>
                    <Txt variant="monoSm" color={C.ink} style={{ width: 50, textAlign: "right" }}>{row.points} pts</Txt>
                  </View>
                ))
              ) : (
                <View style={{ padding: 18, alignItems: "center" }}>
                  <Txt variant="caption" color={C.muted}>Standings will appear after the contest closes.</Txt>
                </View>
              )}
            </Card>
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const createStyles = (C: ReturnType<typeof useDesignColors>) => ({
  meta: { flex: 1, flexDirection: "row" as const, gap: 8, alignItems: "center" as const, backgroundColor: C.cream, borderWidth: 1, borderColor: C.line, borderRadius: RADIUS.md, padding: 11 },
  liveDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.green },
  standingRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8, paddingHorizontal: 14, paddingVertical: 11 },
});
