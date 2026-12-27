import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import { useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Card, EmptyState, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { CommonsRail } from "@/components/commons-rail";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function CommunityHomeScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const gutter = responsive.horizontalGutter;
  const params = useLocalSearchParams<{ id?: string }>();
  const id = Number(params.id);

  const communities = trpc.commons.communities.list.useQuery();
  const community = (communities.data ?? []).find((c: any) => c.id === id);
  const members = trpc.commons.communities.members.useQuery({ communityId: id }, { enabled: Boolean(id) && !Number.isNaN(id), retry: false });
  const channels = trpc.commons.channels.list.useQuery({ communityId: id }, { enabled: Boolean(id) && !Number.isNaN(id) });
  const profiles = trpc.commons.profiles.list.useQuery();
  const events = trpc.events.list.useQuery();

  const profileMap = new Map<number, any>((profiles.data ?? []).map((p: any) => [p.userId, p]));
  const upcoming = (events.data ?? []).filter((e: any) => !e.past).slice(0, 5);

  const body = (
    <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 36 }}>
      {communities.isLoading ? (
        <LoadingView label="Loading community" />
      ) : communities.isError ? (
        <ErrorView message={getUserMessage(communities.error)} onRetry={() => communities.refetch()} />
      ) : !community ? (
        <EmptyState icon="users" title="Community not found." body="It may have been removed." />
      ) : (
        <>
          <Txt variant="label" color={C.cobalt}>COMMUNITY</Txt>
          <Txt variant="display" style={{ marginTop: 4 }}>{community.name}</Txt>
          {community.description ? <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>{community.description}</Txt> : null}
          <Txt variant="caption" color={C.muted} style={{ marginTop: 4 }}>/{community.slug} · {community.visibility}</Txt>

          <View style={{ marginTop: 16 }}>
            <Txt variant="label" color={C.cobalt}>CHANNELS</Txt>
            {channels.isLoading ? (
              <LoadingView label="Loading channels" />
            ) : (channels.data ?? []).length === 0 ? (
              <View style={{ marginTop: 6 }}><EmptyState icon="hash" title="No channels yet." /></View>
            ) : (
              <View style={{ gap: 6, marginTop: 6 }}>
                {(channels.data ?? []).map((ch: any) => (
                  <Pressable key={ch.id} onPress={() => router.push("/channels" as any)} accessibilityRole="button" accessibilityLabel={`Open ${ch.name}`}>
                    <Card style={{ padding: 10 }}>
                      <Txt variant="bodyBold" numberOfLines={1}>{ch.name}</Txt>
                      <Txt variant="caption" color={C.muted}>{ch.type} · {ch.visibility}</Txt>
                    </Card>
                  </Pressable>
                ))}
              </View>
            )}
          </View>

          <View style={{ marginTop: 16 }}>
            <Txt variant="label" color={C.cobalt}>MEMBERS ({members.data?.length ?? 0})</Txt>
            {members.isLoading ? (
              <LoadingView label="Loading members" />
            ) : members.isError ? (
              <Txt variant="caption" color={C.muted} style={{ marginTop: 6 }}>Members are visible to community managers only.</Txt>
            ) : (members.data ?? []).length === 0 ? (
              <View style={{ marginTop: 6 }}><EmptyState icon="users" title="No members." /></View>
            ) : (
              <View style={{ gap: 6, marginTop: 6 }}>
                {(members.data ?? []).slice(0, 10).map((m: any) => {
                  const profile = profileMap.get(m.userId);
                  return (
                    <Card key={m.userId} style={{ padding: 10, flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <View style={{ position: "relative" }}>
                        <Feather name="user" size={14} color={C.cobalt} />
                        <View style={{ position: "absolute", right: -2, bottom: -2, width: 8, height: 8, borderRadius: 4, backgroundColor: (profile?.presence === "online" ? "#22c55e" : profile?.presence === "away" ? "#f59e0b" : profile?.presence === "busy" || profile?.presence === "dnd" ? "#ef4444" : "#9ca3af"), borderWidth: 1, borderColor: C.surface }} />
                      </View>
                      <Txt variant="body" numberOfLines={1} style={{ flex: 1 }}>
                        {profile?.displayName ?? profile?.username ?? `Member #${m.userId}`}
                      </Txt>
                      <Txt variant="caption" color={C.muted}>{m.role} · {profile?.presence ?? "online"}</Txt>
                    </Card>
                  );
                })}
              </View>
            )}
          </View>

          <View style={{ marginTop: 16 }}>
            <Txt variant="label" color={C.cobalt}>UPCOMING EVENTS</Txt>
            {events.isLoading ? (
              <LoadingView label="Loading events" />
            ) : upcoming.length === 0 ? (
              <View style={{ marginTop: 6 }}><EmptyState icon="calendar" title="No upcoming events." /></View>
            ) : (
              <View style={{ gap: 6, marginTop: 6 }}>
                {upcoming.map((e: any) => (
                  <Card key={e.id} style={{ padding: 10 }}>
                    <Txt variant="bodyBold" numberOfLines={1}>{e.title}</Txt>
                    <Txt variant="caption" color={C.muted}>{new Date(e.startsAt).toLocaleString()} · {e.location ?? "TBA"}</Txt>
                  </Card>
                ))}
              </View>
            )}
          </View>
        </>
      )}
    </ScrollView>
  );

  if (Number.isNaN(id)) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <EmptyState icon="users" title="Invalid community." />
      </Screen>
    );
  }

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
