import { Feather } from "@expo/vector-icons";
import { useRouter, type Href } from "expo-router";
import React, { useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { Avatar, Badge, BrandHeader, Button, Card, Chip, EmptyState, ErrorView, IconButton, ListRow, Screen, Segmented, Skeleton, Tabs, Txt } from "@/components/kit";
import { PostCard } from "@/components/post-card";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

type Destination = "conversations" | "communities" | "overview" | "live" | "messages" | "discover" | "saved" | "activity";

const TABS: { value: Destination; label: string }[] = [
  { value: "conversations", label: "Conversations" },
  { value: "communities", label: "Communities" },
  { value: "overview", label: "Overview" },
  { value: "messages", label: "Messages" },
  { value: "live", label: "Live" },
  { value: "discover", label: "Discover" },
  { value: "saved", label: "Saved" },
  { value: "activity", label: "Activity" },
];

const QUICK_LINKS: { icon: keyof typeof Feather.glyphMap; title: string; subtitle: string; route: Href }[] = [
  { icon: "hash", title: "Channels", subtitle: "Persistent spaces for conversation", route: "/channels" },
  { icon: "inbox", title: "Messages", subtitle: "Direct and group conversations", route: "/messages" },
  { icon: "bookmark", title: "Saved", subtitle: "Messages, threads and resources you kept", route: "/saved" },
  { icon: "shield", title: "Moderation", subtitle: "Reports and review tools", route: "/moderation" },
  { icon: "layers", title: "Council review", subtitle: "Ask several AI seats one question", route: "/council-review" },
  { icon: "bell", title: "Notifications", subtitle: "Mentions, replies and direct message preferences", route: "/notification-settings" },
  { icon: "user", title: "Commons profile", subtitle: "How you appear in the Commons", route: "/commons-profile" },
  { icon: "users", title: "Member directory", subtitle: "Find people by skill and presence", route: "/members" },
  { icon: "bar-chart-2", title: "Discussions", subtitle: "Questions, polls and collaboration", route: "/discussions" },
  { icon: "shield", title: "Community admin", subtitle: "Manage communities and members", route: "/community-admin" },
  { icon: "cpu", title: "AI assistant", subtitle: "Your study and code helper", route: "/ai-assistant" },
  { icon: "radio", title: "Live rooms", subtitle: "Voice and video sessions", route: "/live" },
];

export default function CommunityScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { isDesktop } = responsive;
  const router = useRouter();
  const { user, loading } = useAuth();
  // Hold guest-only content until the session check settles.
  const guest = !loading && !user;
  const utils = trpc.useUtils();
  const [sort, setSort] = useState<"hot" | "new">("hot");
  const [community, setCommunity] = useState("all");
  const [destination, setDestination] = useState<Destination>("conversations");
  const gutter = responsive.isMobile ? 16 : 24;

  const handleDestination = (value: Destination) => {
    if (value === "discover") { router.push("/discover"); return; }
    if (value === "saved") { router.push("/saved"); return; }
    if (value === "activity") { router.push("/notifications"); return; }
    if (value === "messages") { router.push("/messages"); return; }
    if (value === "live") { router.push("/live"); return; }
    setDestination(value);
  };

  const communities = trpc.community.communities.useQuery();
  const feed = trpc.community.feed.useQuery({ sort, community });
  const suggestions = trpc.social.suggestions.useQuery({ limit: 8 }, { enabled: Boolean(user) });
  const conversations = trpc.commons.conversations.list.useQuery(undefined, { enabled: Boolean(user) });
  const savedItems = trpc.commons.saved.list.useQuery(undefined, { enabled: Boolean(user) });
  const followSuggestion = trpc.social.follow.useMutation({ onSuccess: () => void suggestions.refetch() });
  const vote = trpc.community.vote.useMutation({
    onSuccess: () => {
      utils.community.feed.invalidate();
    },
    onError: () => router.push("/welcome"),
  });

  const rail = (
    <Card padded={false}>
      <View style={{ padding: 8 }}>
        <Txt variant="label" color={C.muted} style={{ paddingHorizontal: 8, paddingTop: 6, paddingBottom: 4 }}>Browse</Txt>
        {TABS.slice(0, 5).map((item) => (
          <ListRow
            key={item.value}
            icon={item.value === "conversations" ? "message-square" : item.value === "communities" ? "users" : item.value === "overview" ? "grid" : item.value === "messages" ? "inbox" : "radio"}
            title={item.label}
            showChevron={false}
            selected={destination === item.value}
            onPress={() => handleDestination(item.value)}
            style={{ minHeight: 42, paddingVertical: 8 }}
          />
        ))}
        <Txt variant="label" color={C.muted} style={{ paddingHorizontal: 8, paddingTop: 12, paddingBottom: 4 }}>Manage</Txt>
        {QUICK_LINKS.filter((item) => item.title !== "Messages").map((item) => (
          <ListRow
            key={item.title}
            icon={item.icon}
            title={item.title}
            showChevron={false}
            onPress={() => router.push(item.route)}
            style={{ minHeight: 42, paddingVertical: 8 }}
          />
        ))}
      </View>
    </Card>
  );

  const renderDestination = () => {
    switch (destination) {
      case "overview":
        return (
          <View style={{ marginTop: 12, gap: 16 }}>
            <Txt variant="body" color={C.inkSoft}>
              {loading ? "Loading your workspace…" : user ? `Welcome back, ${user.name ?? "friend"}. Your conversations, communities and saved items.` : "Sign in to see your personal workspace."}
            </Txt>
            {user ? (
              <>
                <Card>
                  <Txt variant="h4">Attention</Txt>
                  <View style={{ flexDirection: "row", gap: 12, marginTop: 10, flexWrap: "wrap" }}>
                    <Badge label={`${conversations.data?.length ?? 0} conversations`} tone="accent" />
                    <Badge label={`${savedItems.data?.length ?? 0} saved items`} tone="accent" />
                    <Badge label={`${communities.data?.length ?? 0} communities`} tone="accent" />
                  </View>
                </Card>
                <Card padded={false}>
                  <View style={{ padding: 12 }}>
                    <Txt variant="h4">Recent conversations</Txt>
                  </View>
                  {(conversations.data ?? []).length === 0 ? (
                    <View style={{ padding: 12 }}>
                      <Txt variant="body" color={C.inkSoft}>No conversations yet.</Txt>
                    </View>
                  ) : (
                    (conversations.data ?? []).slice(0, 5).map((conv, index) => (
                      <View key={conv.id} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
                        <ListRow
                          icon="message-square"
                          title={conv.title ?? `Conversation ${conv.id}`}
                          subtitle={conv.kind}
                          onPress={() => router.push(`/chat?id=${conv.id}` as Href)}
                          style={{ borderRadius: 0 }}
                        />
                      </View>
                    ))
                  )}
                </Card>
              </>
            ) : null}
            <Card padded={false}>
              {QUICK_LINKS.map((item, index) => (
                <View key={item.title} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
                  <ListRow icon={item.icon} title={item.title} subtitle={item.subtitle} onPress={() => router.push(item.route)} style={{ borderRadius: 0 }} />
                </View>
              ))}
            </Card>
          </View>
        );
      case "communities":
        return (
          <View style={{ marginTop: 12 }}>
            <Txt variant="body" color={C.inkSoft} style={{ marginBottom: 12 }}>
              Choose a space to filter conversations.
            </Txt>
            <Card padded={false}>
              <View style={{ borderBottomWidth: 1, borderBottomColor: C.line }}>
                <ListRow
                  icon="grid"
                  title="All spaces"
                  selected={community === "all"}
                  onPress={() => { setCommunity("all"); setDestination("conversations"); }}
                  style={{ borderRadius: 0 }}
                />
              </View>
              {(communities.data ?? []).map((item, index) => (
                <View key={item.slug} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
                  <ListRow
                    icon="hash"
                    title={item.name}
                    selected={community === item.slug}
                    onPress={() => { setCommunity(item.slug); setDestination("conversations"); }}
                    style={{ borderRadius: 0 }}
                  />
                </View>
              ))}
            </Card>
          </View>
        );
      case "live":
        return (
          <View style={{ marginTop: 12, gap: 12 }}>
            <EmptyState icon="radio" title="Live rooms" body="Join or create a voice and video room. Share the room name with others to meet there." />
            <Button title="Open live rooms" onPress={() => router.push("/live")} />
          </View>
        );
      default:
        return null;
    }
  };

  const feedSection = (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8, gap: 12 }}>
        <Segmented
          options={[
            { value: "hot", label: "Hot" },
            { value: "new", label: "New" },
          ]}
          value={sort}
          onChange={(value) => setSort(value as "hot" | "new")}
        />
        {user ? (
          <Button title="New post" icon="edit-3" small onPress={() => router.push("/post/new")} />
        ) : loading ? (
          <Skeleton height={36} width={110} />
        ) : (
          <Button title="Sign in to post" variant="outline" small onPress={() => router.push("/welcome")} />
        )}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 12, paddingRight: gutter }}>
        <Chip label="All spaces" active={community === "all"} onPress={() => setCommunity("all")} />
        {(communities.data ?? []).map((item) => (
          <Chip key={item.slug} label={`${item.icon} ${item.name}`} active={community === item.slug} onPress={() => setCommunity(item.slug)} />
        ))}
      </ScrollView>

      {user && suggestions.data?.length ? (
        <View style={{ marginBottom: 16 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Txt variant="label" color={C.muted}>Members to follow</Txt>
            <Pressable accessibilityRole="link" accessibilityLabel="Open your network" onPress={() => router.push("/followers")} hitSlop={8}>
              <Txt variant="caption" color={C.cobalt}>Your network</Txt>
            </Pressable>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 8, paddingRight: gutter }}>
            {suggestions.data.map((member) => (
              <Card key={member.userId} style={{ width: 190, padding: 12 }}>
                <Pressable accessibilityRole="link" accessibilityLabel={`Open ${member.displayName}'s profile`} onPress={() => router.push(`/member/${member.username}`)} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Avatar avatar={member.avatar} size={32} />
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyBold" numberOfLines={1}>{member.displayName}</Txt>
                    <Txt variant="caption" color={C.muted} numberOfLines={1}>@{member.username}</Txt>
                  </View>
                </Pressable>
                <Button title="Follow" variant="outline" small fullWidth onPress={() => followSuggestion.mutate({ username: member.username })} loading={followSuggestion.isPending} style={{ marginTop: 8 }} />
              </Card>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {feed.isLoading ? (
        <View style={{ gap: 10 }}>
          <Skeleton height={140} />
          <Skeleton height={140} />
          <Skeleton height={140} />
        </View>
      ) : feed.isError ? (
        <ErrorView message={feed.error.message} onRetry={() => feed.refetch()} />
      ) : feed.data?.length ? (
        <Card padded={false}>
          {feed.data.map((post, index) => (
            <View key={post.id} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
              <PostCard
                post={post as never}
                onPress={() => router.push(`/post/${post.id}`)}
                onAuthor={() => router.push(`/member/${post.author.username}`)}
                onVote={(value) => (user ? vote.mutate({ postId: post.id, value }) : router.push("/welcome"))}
              />
            </View>
          ))}
        </Card>
      ) : (
        <EmptyState icon="message-circle" title="Nothing here yet." body="Have a question or a build to share? Start the conversation." action={loading ? undefined : user ? "New post" : "Sign in"} onAction={loading ? undefined : () => router.push(user ? "/post/new" : "/welcome")} />
      )}

      <View style={{ marginTop: 20, alignItems: "center" }}>
        <Txt variant="caption" color={C.muted}>Be kind. Show your work. Cite your sources.</Txt>
      </View>
    </>
  );

  return (
    <Screen responsive={responsive}>
      <BrandHeader
        right={
          <>
            <IconButton icon="search" accessibilityLabel="Search Commons" tone="ghost" onPress={() => router.push("/search")} />
            <IconButton icon="inbox" accessibilityLabel="Messages" tone="ghost" onPress={() => router.push("/messages")} />
            <IconButton icon="award" accessibilityLabel="Open leaderboard" tone="ghost" onPress={() => router.push("/leaderboard")} />
          </>
        }
      />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: isDesktop ? 40 : 96 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={feed.isRefetching} onRefresh={() => { feed.refetch(); }} tintColor={C.cobalt} />}
      >
        <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginTop: 12, gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Txt variant="label" color={C.cobalt}>Commons</Txt>
            <Txt variant="display" level={1} style={{ marginTop: 4 }}>The Commons.</Txt>
          </View>
          <Txt variant="caption" color={C.muted} style={{ marginBottom: 4 }}>{feed.data?.length ?? 0} posts</Txt>
        </View>
        <Txt variant="bodyLarge" color={C.inkSoft} style={{ marginTop: 6, maxWidth: 560 }}>
          Questions, build logs and honest feedback. Ask small, share early, help someone else.
        </Txt>

        {isDesktop ? (
          <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start", marginTop: 16 }}>
            <View style={{ width: 240 }}>
              {rail}
              {community !== "all" ? (
                <View style={{ marginTop: 10 }}>
                  <Badge label={`Space: ${community}`} tone="accent" />
                </View>
              ) : null}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              {destination === "conversations" ? feedSection : renderDestination()}
            </View>
          </View>
        ) : (
          <>
            <View style={{ marginTop: 12 }}>
              <Tabs
                tabs={TABS.map((tab) => ({ value: tab.value, label: tab.label }))}
                value={destination}
                onChange={(value) => handleDestination(value as Destination)}
              />
            </View>
            {destination === "conversations" ? feedSection : renderDestination()}
          </>
        )}
      </ScrollView>

      {!isDesktop && destination === "conversations" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New post"
          onPress={() => { if (loading) return; router.push(user ? "/post/new" : "/welcome"); }}
          style={({ pressed }) => [
            {
              position: "absolute",
              right: 16,
              bottom: 16,
              width: 52,
              height: 52,
              borderRadius: 14,
              backgroundColor: C.cobalt,
              alignItems: "center",
              justifyContent: "center",
              shadowColor: C.code,
              shadowOpacity: 0.2,
              shadowRadius: 10,
              shadowOffset: { width: 0, height: 4 },
              elevation: 4,
            },
            pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] },
          ]}
        >
          <Feather name="edit-3" size={20} color={C.white} />
        </Pressable>
      ) : null}
    </Screen>
  );
}
