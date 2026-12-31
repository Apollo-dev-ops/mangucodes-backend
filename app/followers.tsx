import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { Avatar, BackBar, Button, Card, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";

type Tab = "requests" | "followers" | "following";

export default function FollowersScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const [tab, setTab] = useState<Tab>("requests");

  const meQuery = trpc.profile.me.useQuery(undefined, { enabled: Boolean(user) });
  const username = meQuery.data?.profile.username ?? "";
  const requests = trpc.social.requests.useQuery(undefined, { enabled: Boolean(user) });
  const followers = trpc.social.followers.useQuery({ username }, { enabled: Boolean(username) });
  const following = trpc.social.following.useQuery({ username }, { enabled: Boolean(username) });
  const refresh = () => {
    void utils.social.requests.invalidate();
    void utils.social.followers.invalidate();
    void utils.social.following.invalidate();
    void utils.profile.me.invalidate();
  };
  const respond = trpc.social.respond.useMutation({ onSuccess: refresh });
  const unfollow = trpc.social.unfollow.useMutation({ onSuccess: refresh });
  const follow = trpc.social.follow.useMutation({ onSuccess: refresh });

  if (!user && typeof window === "undefined") { 
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24, alignItems: "center" }}>
          <Feather name="users" size={24} color={C.faint} />
          <Txt variant="heading" style={{ marginTop: 10 }}>Sign in to see your followers</Txt>
          <Button title="Sign in to continue" onPress={() => router.push("/welcome")} style={{ marginTop: 16 }} />
        </View>
      </Screen>
    );
  }

  const active = tab === "requests" ? requests : tab === "followers" ? followers : following;
  const rows = (active.data ?? []) as { userId: number; username: string; displayName: string; avatar: string; isFollowing?: boolean }[];

  const tabs: { key: Tab; label: string }[] = [
    { key: "requests", label: `Requests${requests.data?.length ? ` (${requests.data.length})` : ""}` },
    { key: "followers", label: "Followers" },
    { key: "following", label: "Following" },
  ];

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <Txt variant="title" style={{ marginTop: 8 }}>Your network</Txt>
        <View style={{ flexDirection: "row", gap: 7, marginTop: 14 }}>
          {tabs.map((item) => (
            <Pressable
              key={item.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === item.key }}
              onPress={() => setTab(item.key)}
              style={{
                borderRadius: 999,
                borderWidth: 1,
                borderColor: tab === item.key ? C.cobalt : C.line,
                backgroundColor: tab === item.key ? C.cobalt : C.cream,
                paddingHorizontal: 12,
                paddingVertical: 7,
              }}
            >
              <Txt variant="monoSm" color={tab === item.key ? C.white : C.muted}>{item.label.toUpperCase()}</Txt>
            </Pressable>
          ))}
        </View>

        <View style={{ marginTop: 16, gap: 8 }}>
          {active.isLoading ? <LoadingView label="Loading members" /> : null}
          {active.isError ? <ErrorView message={getUserMessage(active.error, "Could not load members.")} onRetry={() => active.refetch()} /> : null}
          {rows.map((row) => (
            <Card key={row.userId} style={{ padding: 12 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap", rowGap: 10 }}>
                <Pressable accessibilityRole="link" onPress={() => router.push(`/member/${row.username}`)} style={{ flex: 1, minWidth: 150, flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Avatar avatar={row.avatar} size={38} />
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyBold" numberOfLines={1}>{row.displayName}</Txt>
                    <Txt variant="monoSm" color={C.faint}>@{row.username}</Txt>
                  </View>
                </Pressable>
                {tab === "requests" ? (
                  <View style={{ flexDirection: "row", gap: 6, marginLeft: "auto" }}>
                    <Button title="Accept" variant="lime" small loading={respond.isPending && respond.variables?.username === row.username} onPress={() => respond.mutate({ username: row.username, accept: true })} />
                    <Button title="Decline" variant="outline" small onPress={() => respond.mutate({ username: row.username, accept: false })} />
                  </View>
                ) : tab === "following" || row.isFollowing ? (
                  <Button style={{ marginLeft: "auto" }} title="Unfollow" variant="outline" small loading={unfollow.isPending && unfollow.variables?.username === row.username} onPress={() => unfollow.mutate({ username: row.username })} />
                ) : (
                  <Button style={{ marginLeft: "auto" }} title="Follow" variant="lime" small loading={follow.isPending && follow.variables?.username === row.username} onPress={() => follow.mutate({ username: row.username })} />
                )}
              </View>
            </Card>
          ))}
          {!active.isLoading && !active.isError && rows.length === 0 ? (
            <Txt variant="caption" color={C.faint}>
              {tab === "requests" ? "No follow requests right now." : tab === "followers" ? "No followers yet. Share your profile to get started." : "You are not following anyone yet."}
            </Txt>
          ) : null}
        </View>
      </ScrollView>
    </Screen>
  );
}
