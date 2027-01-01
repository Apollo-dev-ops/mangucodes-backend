import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { Avatar, Badge, BrandHeader, Button, Card, EmptyState, ErrorView, Field, FilterChip, ListRow, PageIntro, Screen, SearchField, SectionHeading, Segmented, Skeleton, Txt } from "@/components/kit";
import { PostCard } from "@/components/post-card";
import { presenceColor } from "@/constants/presence";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useNow } from "@/hooks/use-now";
import { useResponsive } from "@/hooks/use-responsive";
import { timeAgo } from "@/lib/format";
import { trpc } from "@/lib/trpc";

type ViewKey = "activity" | "spaces" | "members";
type MemberFilter = "everyone" | "online" | "skills";

const VIEWS: { value: ViewKey; label: string }[] = [
  { value: "activity", label: "Activity" },
  { value: "spaces", label: "Spaces" },
  { value: "members", label: "Members" },
];

const SPACE_TONES = [
  { bgKey: "accentSurface", fgKey: "primary" },
  { bgKey: "secondarySurface", fgKey: "foreground" },
  { bgKey: "subtle", fgKey: "primary" },
  { bgKey: "accentSoft", fgKey: "primary" },
] as const;

export default function CommunityScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { isDesktop, isMobile } = responsive;
  const router = useRouter();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const now = useNow();
  const gutter = isMobile ? 16 : 24;

  const [view, setView] = useState<ViewKey>("activity");
  const [sort, setSort] = useState<"hot" | "new">("hot");
  const [community, setCommunity] = useState("all");
  const [composerOpen, setComposerOpen] = useState(false);
  const [postTitle, setPostTitle] = useState("");
  const [postBody, setPostBody] = useState("");
  const [postSpaceId, setPostSpaceId] = useState<number | undefined>(undefined);
  const [notice, setNotice] = useState("");
  const [memberQ, setMemberQ] = useState("");
  const [memberFilter, setMemberFilter] = useState<MemberFilter>("everyone");
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const communities = trpc.community.communities.useQuery();
  const feed = trpc.community.feed.useQuery({ sort, community });
  const directory = trpc.commons.profiles.list.useQuery();
  const liveRooms = trpc.live.list.useQuery(undefined, { refetchInterval: 60000 });
  const events = trpc.events.list.useQuery();
  const createPost = trpc.community.createPost.useMutation({
    onSuccess: () => {
      void utils.community.feed.invalidate();
      void utils.home.dashboard.invalidate();
      setComposerOpen(false);
      setPostTitle("");
      setPostBody("");
      setNotice(`Posted to ${postSpaceId ? communities.data?.find((item) => item.id === postSpaceId)?.name ?? "the Commons" : "the Commons"}`);
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
      noticeTimer.current = setTimeout(() => setNotice(""), 3000);
    },
  });
  const vote = trpc.community.vote.useMutation({
    onSuccess: () => {
      utils.community.feed.invalidate();
    },
    onError: () => router.push("/welcome"),
  });

  useEffect(() => () => { if (noticeTimer.current) clearTimeout(noticeTimer.current); }, []);

  const openRooms = (liveRooms.data ?? []).filter((room) => room.status === "open");
  const upcomingEvents = (events.data ?? []).filter((event) => new Date(event.startsAt).getTime() > now).slice(0, 3);
  const posts = feed.data ?? [];
  const spaces = communities.data ?? [];
  const canPost = postTitle.trim().length >= 4 && postBody.trim().length >= 10 && postBody.length <= 600;

  const members = useMemo(() => {
    const needle = memberQ.trim().toLowerCase();
    return (directory.data ?? []).filter((member) => {
      if (memberFilter === "online" && member.presence !== "online") return false;
      if (memberFilter === "skills" && !member.skills) return false;
      if (!needle) return true;
      return (
        (member.username ?? "").toLowerCase().includes(needle) ||
        (member.bio ?? "").toLowerCase().includes(needle) ||
        (member.skills ?? "").toLowerCase().includes(needle)
      );
    });
  }, [directory.data, memberQ, memberFilter]);

  const pulse = (
    <View style={{ flexDirection: "row", backgroundColor: C.cream, borderRadius: 14, borderWidth: 1, borderColor: C.line, overflow: "hidden", marginTop: 16 }}>
      <View style={{ flex: 1, padding: isMobile ? 12 : 16 }}>
        <Txt variant="label" color={C.accent}>Live now</Txt>
        <Txt variant="h4" style={{ marginTop: 4 }} numberOfLines={1}>{openRooms.length ? `${openRooms.length} ${openRooms.length === 1 ? "room" : "rooms"}` : "Quiet"}</Txt>
        <Txt variant="caption" color={C.muted} numberOfLines={1} style={{ marginTop: 2 }}>{openRooms[0]?.name ?? "No room is open"}</Txt>
      </View>
      <View style={{ flex: 1, padding: isMobile ? 12 : 16, borderLeftWidth: 1, borderLeftColor: C.line }}>
        <Txt variant="label" color={C.muted}>Around now</Txt>
        <Txt variant="h4" style={{ marginTop: 4 }} numberOfLines={1}>{posts.length} {posts.length === 1 ? "post" : "posts"}</Txt>
        <Txt variant="caption" color={C.muted} numberOfLines={1} style={{ marginTop: 2 }}>{spaces.length} spaces</Txt>
      </View>
      <View style={{ flex: 1, padding: isMobile ? 12 : 16, borderLeftWidth: 1, borderLeftColor: C.line }}>
        <Txt variant="label" color={C.muted}>Next in the club</Txt>
        <Txt variant="h4" style={{ marginTop: 4 }} numberOfLines={1}>{upcomingEvents[0] ? new Date(upcomingEvents[0].startsAt).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "—"}</Txt>
        <Txt variant="caption" color={C.muted} numberOfLines={1} style={{ marginTop: 2 }}>{upcomingEvents[0]?.title ?? "Nothing scheduled"}</Txt>
      </View>
    </View>
  );

  const composer = user ? (
    <Card style={{ marginTop: 16, padding: 14 }}>
      {!composerOpen ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Start a post in the Commons"
          onPress={() => setComposerOpen(true)}
          style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }, pressed && { opacity: 0.8 }]}
        >
          <Avatar name={user.name ?? "Member"} size={34} tone="accent" />
          <Txt variant="body" color={C.muted} style={{ flex: 1 }}>Ask the Commons anything…</Txt>
          <Txt variant="monoSm" color={C.primary}>Write</Txt>
        </Pressable>
      ) : (
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Avatar name={user.name ?? "Member"} size={34} tone="accent" />
            <Txt variant="bodyBold" style={{ flex: 1 }}>New post</Txt>
            {!isMobile ? (
              <Txt variant="monoSm" color={C.muted}>{postBody.length}/600</Txt>
            ) : null}
          </View>
          <Field label="Title" value={postTitle} onChangeText={setPostTitle} placeholder="What do you want to ask or share?" maxLength={160} />
          <Field
            label="Body"
            value={postBody}
            onChangeText={(value) => setPostBody(value.slice(0, 600))}
            placeholder="Add the details. Small, specific questions get the best replies."
            multiline
            style={{ height: 92 }}
          />
          <View style={{ gap: 6 }}>
            <Txt variant="label" color={C.muted}>Space</Txt>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <FilterChip label="The Commons" active={postSpaceId === undefined} onPress={() => setPostSpaceId(undefined)} />
              {spaces.map((space) => (
                <FilterChip key={space.id} label={space.name} active={postSpaceId === space.id} onPress={() => { setPostSpaceId(space.id); setCommunity(space.slug); }} />
              ))}
            </View>
          </View>
          {isMobile ? <Txt variant="monoSm" color={C.muted}>{postBody.length}/600</Txt> : null}
          {createPost.isError ? <Txt variant="caption" color={C.red}>{getUserMessage(createPost.error)}</Txt> : null}
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
            <Button title="Cancel" variant="ghost" onPress={() => { setComposerOpen(false); setPostTitle(""); setPostBody(""); }} />
            <Button
              title="Post"
              iconRight="arrow-right"
              disabled={!canPost}
              loading={createPost.isPending}
              onPress={() => createPost.mutate({ title: postTitle.trim(), body: postBody.trim(), communityId: postSpaceId })}
            />
          </View>
        </View>
      )}
    </Card>
  ) : (
    <Card style={{ marginTop: 16, padding: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
      <Txt variant="body" color={C.inkSoft} style={{ flex: 1, minWidth: 160 }}>Sign in to post, reply and vote.</Txt>
      <Button title="Sign in" variant="outline" small onPress={() => router.push("/welcome")} />
    </Card>
  );

  const activity = (
    <>
      {composer}
      {notice ? (
        <View accessibilityLiveRegion="polite" style={{ marginTop: 10, flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Feather name="check-circle" size={14} color={C.green} />
          <Txt variant="caption" color={C.green}>{notice}</Txt>
        </View>
      ) : null}

      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
        <Segmented
          options={[{ value: "hot", label: "Top" }, { value: "new", label: "New" }]}
          value={sort}
          onChange={(value) => setSort(value as "hot" | "new")}
        />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Button title="Saved" variant="outline" small icon="bookmark" onPress={() => router.push("/saved")} />
          <Button title="New post" icon="edit-3" small onPress={() => router.push("/post/new")} />
        </View>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingVertical: 12 }}>
        <FilterChip label="All spaces" active={community === "all"} onPress={() => setCommunity("all")} />
        {spaces.map((space) => (
          <FilterChip key={space.slug} label={`${space.icon} ${space.name}`} active={community === space.slug} onPress={() => setCommunity(space.slug)} />
        ))}
      </View>

      {feed.isLoading ? (
        <View style={{ gap: 10 }}>
          <Skeleton height={140} />
          <Skeleton height={140} />
          <Skeleton height={140} />
        </View>
      ) : feed.isError ? (
        <ErrorView message={getUserMessage(feed.error)} onRetry={() => feed.refetch()} />
      ) : posts.length ? (
        <Card padded={false}>
          {posts.map((post, index) => (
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
        <EmptyState icon="message-circle" title="Nothing here yet." body="Have a question or a build to share? Start the conversation." action={user ? "New post" : "Sign in"} onAction={() => router.push(user ? "/post/new" : "/welcome")} />
      )}
    </>
  );

  const spacesView = (
    <View style={{ marginTop: 16 }}>
      <Txt variant="body" color={C.inkSoft} style={{ marginBottom: 12 }}>
        Pick a space to read its posts. Every space lives inside the Commons.
      </Txt>
      {communities.isLoading ? (
        <View style={{ gap: 10 }}>
          <Skeleton height={120} />
          <Skeleton height={120} />
        </View>
      ) : communities.isError ? (
        <ErrorView message={getUserMessage(communities.error)} onRetry={() => communities.refetch()} />
      ) : spaces.length === 0 ? (
        <EmptyState icon="hash" title="No spaces yet." body="An admin can open the first space for the club." />
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {spaces.map((space, index) => {
            const tone = SPACE_TONES[index % SPACE_TONES.length];
            const active = community === space.slug;
            return (
              <Pressable
                key={space.slug}
                accessibilityRole="button"
                accessibilityLabel={`Open ${space.name} space, ${space.membersCount} members`}
                onPress={() => { setCommunity(space.slug); setView("activity"); }}
                style={({ pressed }) => [
                  {
                    flexGrow: 1,
                    width: isMobile ? "100%" : "47%",
                    minWidth: 180,
                    padding: 16,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: active ? C.primary : C.line,
                    backgroundColor: (C as any)[tone.bgKey] ?? C.cream,
                  },
                  pressed && { opacity: 0.9 },
                ]}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <View style={{ width: 36, height: 36, borderRadius: 9, backgroundColor: C.cream, alignItems: "center", justifyContent: "center" }}>
                    <Txt variant="h4" color={C.primary}>{space.icon}</Txt>
                  </View>
                  <Feather name="arrow-up-right" size={16} color={C.inkSoft} />
                </View>
                <Txt variant="h3" style={{ marginTop: 12 }}>{space.name}</Txt>
                {space.description ? (
                  <Txt variant="body" color={C.inkSoft} numberOfLines={2} style={{ marginTop: 4 }}>{space.description}</Txt>
                ) : null}
                <Txt variant="monoSm" color={C.inkSoft} style={{ marginTop: 10 }}>
                  {space.membersCount} {space.membersCount === 1 ? "member" : "members"}
                </Txt>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );

  const membersView = (
    <View style={{ marginTop: 16 }}>
      <SearchField value={memberQ} onChangeText={setMemberQ} placeholder="Search members by name or skill" accessibilityLabel="Search members by name or skill" />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
        <FilterChip label="Everyone" active={memberFilter === "everyone"} onPress={() => setMemberFilter("everyone")} />
        <FilterChip label="Online" active={memberFilter === "online"} onPress={() => setMemberFilter("online")} />
        <FilterChip label="With skills" active={memberFilter === "skills"} onPress={() => setMemberFilter("skills")} />
      </View>
      {directory.isLoading ? (
        <View style={{ gap: 8, marginTop: 12 }}>
          <Skeleton height={52} />
          <Skeleton height={52} />
        </View>
      ) : directory.isError ? (
        <ErrorView message={getUserMessage(directory.error)} onRetry={() => directory.refetch()} />
      ) : members.length === 0 ? (
        <View style={{ marginTop: 12 }}>
          <EmptyState icon="users" title="No members match those filters." body="Try another name or clear the filter." action="Clear filters" onAction={() => { setMemberQ(""); setMemberFilter("everyone"); }} />
        </View>
      ) : (
        <Card padded={false} style={{ marginTop: 12 }}>
          {members.map((member, index) => (
            <View key={member.userId} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open ${member.username}'s profile, ${member.presence}`}
                onPress={() => router.push(`/member/${member.username}`)}
                style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12, minHeight: 56 }, pressed && { backgroundColor: C.hover }]}
              >
                <View>
                  <Avatar avatar={undefined} name={member.username} size={36} />
                  <View style={{ position: "absolute", right: -1, bottom: -1, width: 11, height: 11, borderRadius: 6, backgroundColor: presenceColor(member.presence, C), borderWidth: 2, borderColor: C.cream }} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt variant="bodyBold" numberOfLines={1}>@{member.username}</Txt>
                  <Txt variant="caption" color={C.muted} numberOfLines={1} style={{ marginTop: 2 }}>
                    {member.skills ? member.skills : member.bio ? member.bio : "Club member"}
                  </Txt>
                </View>
                {member.presence === "online" ? <Badge label="Online" tone="success" dot /> : null}
                <Feather name="chevron-right" size={15} color={C.muted} />
              </Pressable>
            </View>
          ))}
        </Card>
      )}
    </View>
  );

  const aside = (
    <>
      <Card tone="ink" style={{ padding: 18 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Txt variant="label" color={C.accent}>Live now</Txt>
          <Pressable accessibilityRole="button" accessibilityLabel="Open live rooms" onPress={() => router.push("/live")} style={{ minHeight: 44, justifyContent: "center" }}>
            <Txt variant="monoSm" color={C.paper}>Join →</Txt>
          </Pressable>
        </View>
        {openRooms.length ? (
          openRooms.slice(0, 3).map((room, index) => (
            <Pressable
              key={room.id}
              accessibilityRole="button"
              accessibilityLabel={`Open live room ${room.name}`}
              onPress={() => router.push("/live")}
              style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, marginTop: index === 0 ? 4 : 0 }, pressed && { opacity: 0.8 }]}
            >
              <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: C.accent }} />
              <Txt variant="bodyBold" color={C.paper} numberOfLines={1} style={{ flex: 1 }}>{room.name}</Txt>
            </Pressable>
          ))
        ) : (
          <Txt variant="body" color={C.paper} style={{ marginTop: 4, opacity: 0.82 }}>No room is open right now.</Txt>
        )}
      </Card>

      <SectionHeading eyebrow="Your spaces" title="Where the club talks" />
      <Card padded={false}>
        {spaces.map((space, index) => (
          <View key={space.slug} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open ${space.name}`}
              onPress={() => { setCommunity(space.slug); setView("activity"); }}
              style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 10, minHeight: 48 }, pressed && { backgroundColor: C.hover }]}
            >
              <Txt variant="h4" color={C.primary} style={{ width: 22 }}>{space.icon}</Txt>
              <Txt variant="bodyBold" numberOfLines={1} style={{ flex: 1 }}>{space.name}</Txt>
              <Txt variant="monoSm" color={C.muted}>{space.membersCount}</Txt>
            </Pressable>
          </View>
        ))}
      </Card>

      <SectionHeading eyebrow="Club calendar" title="Coming up" action="All events" onAction={() => router.push("/events")} />
      <Card padded={false}>
        {upcomingEvents.length ? (
          upcomingEvents.map((event, index) => (
            <View key={event.id} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
              <ListRow
                leading={
                  <View style={{ width: 42, height: 42, borderRadius: 8, backgroundColor: C.accentSurface, alignItems: "center", justifyContent: "center" }}>
                    <Txt variant="h4" color={C.primary} style={{ fontSize: 16 }}>{new Date(event.startsAt).getDate()}</Txt>
                    <Txt variant="label" color={C.primary}>{new Date(event.startsAt).toLocaleDateString(undefined, { month: "short" })}</Txt>
                  </View>
                }
                title={event.title}
                subtitle={timeAgo(event.startsAt)}
                onPress={() => router.push(`/event/${event.slug}`)}
                style={{ borderRadius: 0 }}
              />
            </View>
          ))
        ) : (
          <Txt variant="body" color={C.muted} style={{ padding: 14 }}>Nothing on the calendar yet.</Txt>
        )}
      </Card>

      <SectionHeading eyebrow="House rules" title="How we talk here" />
      <Card style={{ padding: 16 }}>
        {["Ask small and specific.", "Be kind. Show your work.", "Give feedback that helps."].map((rule) => (
          <View key={rule} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 5 }}>
            <Feather name="check" size={13} color={C.primary} />
            <Txt variant="body" style={{ flex: 1 }}>{rule}</Txt>
          </View>
        ))}
        <Txt variant="bodyLarge" style={{ marginTop: 10, fontFamily: "Newsreader_500Medium_Italic" }}>
          Be kind. Show your work. Cite your sources.
        </Txt>
      </Card>
    </>
  );

  const main = (
    <>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 16 }}>
        {VIEWS.map((item) => (
          <FilterChip key={item.value} label={item.label} active={view === item.value} onPress={() => setView(item.value)} />
        ))}
      </View>
      {view === "activity" ? activity : view === "spaces" ? spacesView : membersView}
      {!isDesktop ? <View style={{ marginTop: 8 }}>{aside}</View> : null}
    </>
  );

  return (
    <Screen responsive={responsive}>
      <BrandHeader />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={feed.isRefetching} onRefresh={() => { feed.refetch(); communities.refetch(); directory.refetch(); liveRooms.refetch(); }} tintColor={C.primary} />}
      >
        <PageIntro
          eyebrow="Commons"
          title="The"
          emphasis="Commons."
          description="Questions, build logs and honest feedback. Ask small, share early, help someone else."
          meta={`${posts.length} posts · ${spaces.length} spaces`}
        />

        {pulse}

        {isDesktop ? (
          <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start", marginTop: 4 }}>
            <View style={{ flex: 1.7, minWidth: 0 }}>{main}</View>
            <View style={{ flex: 1, minWidth: 280, maxWidth: 360, paddingTop: 16 }}>{aside}</View>
          </View>
        ) : (
          main
        )}
      </ScrollView>
    </Screen>
  );
}
