import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Card, Chip, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { EVENT_KIND, RADIUS } from "@/constants/design";
import { formatDate, formatTime } from "@/lib/format";
import { trpc } from "@/lib/trpc";

export default function EventsScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const styles = createStyles(C);
  const router = useRouter();
  const communities = trpc.community.communities.useQuery();
  const [communityId, setCommunityId] = useState<number | undefined>(undefined);
  const query = trpc.events.list.useQuery(communityId ? { communityId } : undefined);

  const upcoming = (query.data ?? []).filter((event) => !event.past);
  const past = (query.data ?? []).filter((event) => event.past);

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }} showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.primary}>CLUB CALENDAR</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Events.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6, maxWidth: 340 }}>
          Workshops, build nights, hackathons and showcases. Showing up is half the skill.
        </Txt>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, paddingVertical: 12, paddingRight: 20 }}>
          <Chip label="All" active={communityId === undefined} onPress={() => setCommunityId(undefined)} />
          {(communities.data ?? []).map((c: any) => (
            <Chip key={c.id} label={`${c.icon} ${c.name}`} active={communityId === c.id} onPress={() => setCommunityId(c.id)} />
          ))}
        </ScrollView>

        {query.isLoading ? (
          <LoadingView />
        ) : query.isError ? (
          <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} />
        ) : (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 22, marginBottom: 10 }}>
              <Txt variant="heading">Coming up</Txt>
              <Txt variant="monoSm" color={C.faint}>{upcoming.length} EVENTS</Txt>
            </View>
            <View style={{ gap: 11 }}>
              {upcoming.map((event) => (
                <Pressable key={event.id} onPress={() => router.push(`/event/${event.slug}`)}>
                  <Card style={{ padding: 14 }}>
                    <View style={{ flexDirection: "row", gap: 12 }}>
                      <View style={styles.dateBox}>
                        <Txt variant="title" style={{ fontSize: 20, lineHeight: 22 }}>{new Date(event.startsAt).getDate()}</Txt>
                        <Txt variant="label" color={C.primary}>{new Date(event.startsAt).toLocaleDateString(undefined, { month: "short" })}</Txt>
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                          <Chip label={EVENT_KIND[event.kind] ?? event.kind} tone={event.kind === "hackathon" ? "primary" : event.kind === "workshop" ? "primary" : "default"} />
                          {event.registered ? <Chip label="GOING" tone="success" /> : null}
                          {event.full ? <Chip label="FULL" tone="danger" /> : null}
                          {(event as any).community?.slug ? <Chip label={`${(event as any).community.icon} ${(event as any).community.name}`} tone="default" /> : null}
                        </View>
                        <Txt variant="bodyBold" style={{ marginTop: 7 }} numberOfLines={2}>{event.title}</Txt>
                        <Txt variant="caption" color={C.muted} style={{ marginTop: 3 }}>
                          {formatDate(event.startsAt)} · {formatTime(event.startsAt)} · {event.location ?? "Venue TBA"}
                        </Txt>
                        <Txt variant="monoSm" color={C.faint} style={{ marginTop: 5 }}>
                          {event.registeredCount}{event.capacity ? `/${event.capacity}` : ""} REGISTERED
                        </Txt>
                      </View>
                      <Feather name="chevron-right" size={16} color={C.faint} />
                    </View>
                  </Card>
                </Pressable>
              ))}
              {!upcoming.length ? <Txt variant="caption" color={C.faint}>No upcoming events. Check back after the term break.</Txt> : null}
            </View>

            {past.length ? (
              <>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 26, marginBottom: 10 }}>
                  <Txt variant="heading">Past events</Txt>
                  <Txt variant="monoSm" color={C.faint}>{past.length} ARCHIVED</Txt>
                </View>
                <View style={{ gap: 9 }}>
                  {past.map((event) => (
                    <Pressable key={event.id} onPress={() => router.push(`/event/${event.slug}`)}>
                      <View style={styles.pastRow}>
                        <Txt variant="monoSm" color={C.faint} style={{ width: 62 }}>{formatDate(event.startsAt)}</Txt>
                        <Txt variant="body" style={{ flex: 1 }} numberOfLines={1}>{event.title}</Txt>
                        <Txt variant="monoSm" color={C.faint}>{EVENT_KIND[event.kind]?.toUpperCase()}</Txt>
                        <Feather name="chevron-right" size={14} color={C.faint} />
                      </View>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}
          </>
        )}

        <Card style={{ marginTop: 24, backgroundColor: C.primary, borderWidth: 0 }}>
          <Txt variant="label" color={C.paper}>CAN&apos;T MAKE IT?</Txt>
          <Txt variant="body" color={C.paper} style={{ marginTop: 6, lineHeight: 22 }}>
            Cancel your registration so someone else can take the seat. Materials are posted in The Lab afterwards.
          </Txt>
        </Card>
      </ScrollView>
    </Screen>
  );
}

const createStyles = (C: ReturnType<typeof useDesignColors>) => ({
  dateBox: { width: 52, height: 58, borderRadius: 11, backgroundColor: C.accentSurface, alignItems: "center" as const, justifyContent: "center" as const },
  pastRow: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 8,
    backgroundColor: C.cream,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 11,
    paddingVertical: 11,
  },
});
