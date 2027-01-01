import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import { useRouter, type Href } from "expo-router";
import React from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { Avatar, BrandHeader, Button, Card, ErrorView, ListRow, ProgressBar, Screen, SectionHeading, Skeleton, Txt } from "@/components/kit";
import { F } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { useColors } from "@/hooks/use-colors";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useNow } from "@/hooks/use-now";
import { useResponsive } from "@/hooks/use-responsive";
import { compact, countdown, formatDate, timeAgo } from "@/lib/format";
import { trpc } from "@/lib/trpc";

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function todayLine() {
  return new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
}

const EXPLORE: { label: string; hint: string; icon: keyof typeof Feather.glyphMap; route: Href }[] = [
  { label: "Build", hint: "Projects", icon: "folder", route: "/projects" },
  { label: "Compete", hint: "Contests", icon: "award", route: "/contests" },
  { label: "Reflect", hint: "Reflection", icon: "eye", route: "/library" },
  { label: "Improve", hint: "Goals and progress", icon: "trending-up", route: "/(tabs)/learn" },
];

export default function HomeScreen() {
  const C = useDesignColors();
  const colors = useColors();
  const responsive = useResponsive();
  const { isDesktop, isMobile } = responsive;
  const router = useRouter();
  const { user } = useAuth();
  const authed = Boolean(user);
  const dashboard = trpc.home.dashboard.useQuery(undefined, { enabled: authed });
  // The dashboard already returns the next contest and the coming events, so a
  // signed-in visitor does not pay for two more requests.
  const contests = trpc.contests.list.useQuery(undefined, { enabled: !authed });
  const events = trpc.events.list.useQuery(undefined, { enabled: !authed });
  const feed = trpc.community.feed.useQuery({ sort: "hot" }, { enabled: !authed });
  const socialFeed = trpc.social.feed.useQuery(undefined, { enabled: authed });
  const liveRooms = trpc.live.list.useQuery(undefined, { refetchInterval: 60000 });
  const openRooms = (liveRooms.data ?? []).filter((room) => room.status === "open").slice(0, 3);

  const refreshing = dashboard.isRefetching || contests.isRefetching || events.isRefetching || feed.isRefetching || socialFeed.isRefetching || liveRooms.isRefetching;
  const onRefresh = () => {
    dashboard.refetch();
    socialFeed.refetch();
    liveRooms.refetch();
    if (!authed) {
      contests.refetch();
      events.refetch();
      feed.refetch();
    }
  };

  const data = dashboard.data;
  const now = useNow();
  const firstName = (data?.profile?.displayName ?? user?.name ?? "friend").split(" ")[0];
  const nextContest = (data?.contest ?? contests.data?.find((contest) => new Date(contest.startsAt).getTime() > now)) as
    | { slug: string; title: string; startsAt: Date | string; registeredCount?: number; registered?: boolean }
    | undefined;
  const upcomingEvents = (data?.events ?? events.data?.filter((event) => !event.past) ?? []).filter((event) => new Date(event.startsAt).getTime() > now).slice(0, isDesktop ? 4 : 2);
  const trending = data?.trending ?? feed.data?.slice(0, 4) ?? [];
  const gutter = isMobile ? 16 : 24;
  const engagement = data?.engagement;

  if (authed && dashboard.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BrandHeader />
        <View style={{ padding: gutter, gap: 14 }}>
          <Skeleton height={14} width="35%" />
          <Skeleton height={34} width="70%" />
          <Skeleton height={150} />
          <Skeleton height={80} />
          <Skeleton height={120} />
        </View>
      </Screen>
    );
  }

  const cp = data?.continuePath ?? null;
  const continueCard = cp ? (
    <Card tone="ink" style={{ padding: 20 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Txt variant="label" color={C.accent}>Continue</Txt>
        <View style={{ flex: 1, height: 1, backgroundColor: C.paper, opacity: 0.2 }} />
        <Txt variant="monoSm" color={C.paper} style={{ opacity: 0.75 }}>
          {cp.subject}
          {cp.nextLesson ? ` · ${cp.nextLesson.estMinutes} min` : ""}
        </Txt>
      </View>
      <Txt variant="h2" color={C.paper} style={{ marginTop: 10, maxWidth: 420 }}>
        {cp.title}
      </Txt>
      <Txt variant="body" color={C.paper} style={{ marginTop: 6, opacity: 0.8, maxWidth: 460 }}>
        {cp.nextLesson ? `Next: ${cp.nextLesson.title}` : "Path complete. Pick another path or review the lessons."}
      </Txt>

      <View style={{ flexDirection: "row", gap: 4, marginTop: 16 }}>
        {Array.from({ length: Math.max(1, cp.total) }).map((_, index) => {
          const done = index < cp.completed;
          const current = index === cp.completed && Boolean(cp.nextLesson);
          return (
            <View
              key={index}
              style={{
                height: 5,
                flex: 1,
                borderRadius: 3,
                backgroundColor: done ? colors["primary-400"] : current ? colors["accent-400"] : C.paper,
                opacity: done || current ? 1 : 0.18,
              }}
            />
          );
        })}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 10, flexWrap: "wrap" }}>
        <Txt variant="monoSm" color={C.paper} style={{ opacity: 0.75 }}>
          {cp.completed} of {cp.total} complete
        </Txt>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={cp.nextLesson ? "Resume lesson" : "Review path"}
            onPress={() =>
              cp.nextLesson
                ? router.push(`/learn/${cp.slug}/${cp.nextLesson.slug}`)
                : router.push(`/learn/${cp.slug}`)
            }
            style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 16, borderRadius: 999, backgroundColor: C.paper }, pressed && { opacity: 0.85 }]}
          >
            <Txt variant="bodyBold" color={C.ink}>{cp.nextLesson ? "Resume lesson" : "Review path"}</Txt>
            <Feather name="arrow-right" size={15} color={C.ink} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="All paths"
            onPress={() => router.push("/(tabs)/learn")}
            style={({ pressed }) => [{ minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: C.paper }, pressed && { opacity: 0.75 }]}
          >
            <Txt variant="bodyBold" color={C.paper}>All paths</Txt>
          </Pressable>
        </View>
      </View>
    </Card>
  ) : null;

  const exploreGrid = (
    <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 14, overflow: "hidden", backgroundColor: C.line }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 1 }}>
        {EXPLORE.map((item, index) => (
          <Pressable
            key={item.label}
            accessibilityRole="button"
            accessibilityLabel={`${item.label}: ${item.hint}`}
            onPress={() => router.push(item.route)}
            style={({ pressed }) => [
              { flexGrow: 1, width: "47%", minWidth: 130, padding: 16, backgroundColor: C.cream },
              pressed && { backgroundColor: C.hover },
            ]}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Txt variant="monoSm" color={C.primary}>{String(index + 1).padStart(2, "0")}</Txt>
              <Feather name="arrow-up-right" size={15} color={C.muted} />
            </View>
            <Txt variant="h3" style={{ marginTop: 14, fontFamily: F.display }}>{item.label}</Txt>
            <Txt variant="caption" color={C.muted} style={{ marginTop: 2 }} numberOfLines={2}>{item.hint}</Txt>
          </Pressable>
        ))}
      </View>
    </View>
  );

  const commonsList = (
    <View>
      <SectionHeading eyebrow="Commons" title="Happening in the club" action="Open Commons" onAction={() => router.push("/(tabs)/community")} />
      {trending.length ? (
        <Card padded={false}>
          {trending.map((post: any, index: number) => (
            <View key={post.id} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${post.title}, by ${post.author?.displayName ?? "Member"}`}
                onPress={() => router.push(`/post/${post.id}`)}
                style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 56 }, pressed && { backgroundColor: C.hover }]}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt variant="h4" numberOfLines={2} style={{ fontFamily: F.serif }}>{post.title}</Txt>
                  <Txt variant="monoSm" color={C.muted} style={{ marginTop: 3 }} numberOfLines={1}>
                    {post.author?.displayName ?? "Member"} · {timeAgo(post.createdAt)} · {post.commentCount ?? 0} replies
                  </Txt>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <Feather name="arrow-up" size={13} color={C.muted} />
                  <Txt variant="monoSm" color={C.muted}>{post.voteCount ?? 0}</Txt>
                </View>
                <Feather name="arrow-right" size={15} color={C.muted} />
              </Pressable>
            </View>
          ))}
        </Card>
      ) : (
        <Card style={{ padding: 18 }}>
          <Txt variant="body" color={C.muted}>Commons is quiet. Be the first to post.</Txt>
        </Card>
      )}
    </View>
  );

  const circleSection = authed ? (
    <View>
      <SectionHeading eyebrow="Your circle" title="From people you follow" action="Following" onAction={() => router.push("/followers")} />
      {(data?.followingCount ?? 0) === 0 ? (
        <Card style={{ padding: 18 }}>
          <Txt variant="bodyBold">You do not follow anyone yet.</Txt>
          <Txt variant="body" color={C.inkSoft} style={{ marginTop: 4 }}>
            Follow members to see their posts, projects and finished lessons here.
          </Txt>
          <Button title="Find members" icon="search" variant="outline" small onPress={() => router.push("/(tabs)/community")} style={{ marginTop: 12, alignSelf: "flex-start" }} />
        </Card>
      ) : socialFeed.isError ? (
        <Card style={{ padding: 16 }}>
          <Txt variant="caption" color={C.muted}>Could not load your feed.</Txt>
          <Button title="Try again" variant="outline" small onPress={() => socialFeed.refetch()} style={{ marginTop: 10, alignSelf: "flex-start" }} />
        </Card>
      ) : (socialFeed.data?.length ?? 0) === 0 ? (
        <Card style={{ padding: 18 }}>
          <Txt variant="bodyBold">Nothing yet from your circle.</Txt>
          <Txt variant="body" color={C.inkSoft} style={{ marginTop: 4 }}>
            Posts, projects and finished lessons from members you follow show up here.
          </Txt>
        </Card>
      ) : (
        <Card padded={false}>
          {socialFeed.data!.slice(0, 4).map((item, index) => (
            <View key={`${item.kind}-${item.link}`} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
              <ListRow
                title={item.title}
                subtitle={`${item.detail} · ${item.actor.displayName} · ${timeAgo(item.at)}`}
                leading={<Avatar avatar={item.actor.avatar} size={34} />}
                onPress={() => router.push(item.link as Href)}
                style={{ borderRadius: 0 }}
              />
            </View>
          ))}
        </Card>
      )}
    </View>
  ) : null;

  const standingPanel = engagement ? (
    <View>
      <SectionHeading eyebrow="Your standing" title={engagement.level.name} meta={`Level ${engagement.level.n}`} style={{ marginTop: 0 }} />
      <Card style={{ padding: 16 }}>
        <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 10 }}>
          <View>
            <Txt variant="h2">{compact(engagement.xp)}</Txt>
            <Txt variant="label" color={C.muted} style={{ marginTop: 2 }}>Total XP</Txt>
          </View>
          <Txt variant="monoSm" color={C.muted}>
            {engagement.level.nextMin ? `${Math.max(0, engagement.level.nextMin - engagement.xp)} XP to next` : "Top level"}
          </Txt>
        </View>
        <View style={{ marginTop: 12 }}>
          <ProgressBar value={engagement.level.progress} height={5} />
        </View>
        <View style={{ flexDirection: "row", marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line }}>
          <View style={{ flex: 1 }}>
            <Txt variant="h4">{engagement.streak}</Txt>
            <Txt variant="label" color={C.muted} style={{ marginTop: 2 }}>Streak</Txt>
          </View>
          <View style={{ flex: 1, borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 12 }}>
            <Txt variant="h4">{engagement.todayCount}/{engagement.goal}</Txt>
            <Txt variant="label" color={C.muted} style={{ marginTop: 2 }}>Today</Txt>
          </View>
          <View style={{ flex: 1, borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 12 }}>
            <Txt variant="h4">{engagement.acceptedCount}</Txt>
            <Txt variant="label" color={C.muted} style={{ marginTop: 2 }}>Solved</Txt>
          </View>
        </View>
        <Txt variant="caption" color={C.inkSoft} style={{ marginTop: 12 }}>
          {engagement.goalMet ? "Daily goal complete. Go one further?" : "One lesson. Twenty minutes."}
        </Txt>
      </Card>
    </View>
  ) : null;

  const livePanel = (
    <View>
      <SectionHeading eyebrow="Live now" title="Rooms open" action="All rooms" onAction={() => router.push("/live")} />
      <Card padded={false}>
        {openRooms.length ? (
          openRooms.map((room, index) => (
            <View key={room.id} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Join live room ${room.name}`}
                onPress={() => router.push("/live")}
                style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12, minHeight: 52 }, pressed && { backgroundColor: C.hover }]}
              >
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.accent }} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt variant="bodyBold" numberOfLines={1}>{room.name}</Txt>
                  {room.topic ? <Txt variant="caption" color={C.muted} numberOfLines={1}>{room.topic}</Txt> : null}
                </View>
                <Txt variant="monoSm" color={C.primary}>Join</Txt>
              </Pressable>
            </View>
          ))
        ) : (
          <Txt variant="body" color={C.muted} style={{ padding: 16 }}>No rooms are open right now.</Txt>
        )}
      </Card>
    </View>
  );

  const upcomingPanel = nextContest || upcomingEvents.length ? (
    <View>
      <SectionHeading eyebrow="Upcoming" title="Next in the club" action="Calendar" onAction={() => router.push("/events")} />
      <Card padded={false}>
        {nextContest ? (
          <View style={{ borderBottomWidth: upcomingEvents.length ? 1 : 0, borderBottomColor: C.line }}>
            <ListRow
              leading={
                <View style={{ width: 44, height: 44, borderRadius: 8, backgroundColor: C.accentSurface, alignItems: "center", justifyContent: "center" }}>
                  <Txt variant="h4" color={C.primary}>{new Date(nextContest.startsAt).getDate()}</Txt>
                  <Txt variant="label" color={C.primary}>{new Date(nextContest.startsAt).toLocaleDateString(undefined, { month: "short" })}</Txt>
                </View>
              }
              title={nextContest.title}
              subtitle={`Contest · ${countdown(nextContest.startsAt)}`}
              meta={nextContest.registeredCount !== undefined ? `${nextContest.registeredCount} registered` : undefined}
              onPress={() => router.push(`/contest/${nextContest.slug}`)}
              style={{ borderRadius: 0 }}
            />
          </View>
        ) : null}
        {upcomingEvents.map((event, index) => (
          <View key={event.id} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
            <ListRow
              leading={
                <View style={{ width: 44, height: 44, borderRadius: 8, backgroundColor: C.subtle, alignItems: "center", justifyContent: "center" }}>
                  <Txt variant="h4" color={C.primary}>{new Date(event.startsAt).getDate()}</Txt>
                  <Txt variant="label" color={C.primary}>{new Date(event.startsAt).toLocaleDateString(undefined, { month: "short" })}</Txt>
                </View>
              }
              title={event.title}
              subtitle={`${formatDate(event.startsAt)}${event.location ? ` · ${event.location}` : ""}`}
              onPress={() => router.push(`/event/${event.slug}`)}
              style={{ borderRadius: 0 }}
            />
          </View>
        ))}
      </Card>
    </View>
  ) : null;

  const mainColumn = (
    <>
      {continueCard}
      <View style={{ marginTop: 24 }}>
        <SectionHeading eyebrow="Four ways in" title="Where to go next" style={{ marginTop: 0 }} />
        {exploreGrid}
      </View>
      <View style={{ marginTop: 8 }}>{commonsList}</View>
      {circleSection}
    </>
  );

  const asideColumn = (
    <>
      {standingPanel}
      <View style={{ marginTop: 8 }}>{livePanel}</View>
      <View style={{ marginTop: 8 }}>{upcomingPanel}</View>
    </>
  );

  return (
    <Screen responsive={responsive}>
      <BrandHeader />

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.primary} />}
      >
        <View style={{ marginTop: 12 }}>
          <Txt variant="label" color={C.primary}>{todayLine()}</Txt>
          {authed && engagement?.streak ? (
            <Txt variant="monoSm" color={C.muted} style={{ marginTop: 4 }}>{engagement.streak}-day streak</Txt>
          ) : null}
          <Txt variant="display" level={1} style={{ marginTop: 4 }}>
            {greeting()}, {firstName}.
          </Txt>
          <Txt variant="bodyLarge" color={C.inkSoft} style={{ marginTop: 6, maxWidth: 560 }}>
            {authed ? "Pick up where you left off, or try something new." : "Explore the club's learning paths, practice problems and community."}
          </Txt>
          <View style={{ flexDirection: "row", gap: 10, marginTop: 14, flexWrap: "wrap" }}>
            <Button title="Open the judge" iconRight="arrow-right" onPress={() => router.push("/(tabs)/practice")} />
            <Button title="Browse paths" variant="outline" onPress={() => router.push("/(tabs)/learn")} />
          </View>
        </View>

        {isDesktop ? (
          <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start", marginTop: 20 }}>
            <View style={{ flex: 1.65, minWidth: 0 }}>{mainColumn}</View>
            <View style={{ flex: 1, minWidth: 280, maxWidth: 360 }}>{asideColumn}</View>
          </View>
        ) : (
          <>
            <View style={{ marginTop: 20 }}>{mainColumn}</View>
            {asideColumn}
          </>
        )}

        {dashboard.isError ? (
          <View style={{ marginTop: 20 }}>
            <ErrorView message={getUserMessage(dashboard.error)} onRetry={() => dashboard.refetch()} />
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
