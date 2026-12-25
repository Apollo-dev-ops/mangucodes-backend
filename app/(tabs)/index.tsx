import { Feather } from "@expo/vector-icons";
import { useRouter, type Href } from "expo-router";
import React from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { Avatar, BrandHeader, Button, Card, ErrorView, IconButton, ListRow, ProgressBar, Screen, SectionHeader, Skeleton, Txt } from "@/components/kit";
import { F } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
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
  { label: "Connect", hint: "Events", icon: "calendar", route: "/events" },
  { label: "Library", hint: "Books", icon: "book", route: "/library" },
];

export default function HomeScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { isDesktop, isMobile } = responsive;
  const router = useRouter();
  const { user, loading } = useAuth();
  const authed = Boolean(user);
  // A signed-in person has a cached user at first render. Until the session
  // check settles for a guest, hold the guest card back so no guest data shows.
  const guest = !loading && !user;
  const dashboard = trpc.home.dashboard.useQuery(undefined, { enabled: authed });
  const contests = trpc.contests.list.useQuery();
  const events = trpc.events.list.useQuery();
  const feed = trpc.community.feed.useQuery({ sort: "hot" }, { enabled: !authed });
  const socialFeed = trpc.social.feed.useQuery(undefined, { enabled: authed });

  const refreshing = dashboard.isRefetching || contests.isRefetching || events.isRefetching || feed.isRefetching || socialFeed.isRefetching;
  const onRefresh = () => {
    dashboard.refetch();
    contests.refetch();
    events.refetch();
    socialFeed.refetch();
    if (!authed) feed.refetch();
  };

  const data = dashboard.data;
  const now = useNow();
  const firstName = (data?.profile?.displayName ?? user?.name ?? "friend").split(" ")[0];
  const nextContest = (data?.contest ?? contests.data?.find((contest) => new Date(contest.startsAt).getTime() > now)) as
    | { slug: string; title: string; startsAt: Date | string; registeredCount?: number; registered?: boolean }
    | undefined;
  const upcomingEvents = (data?.events ?? events.data?.filter((event) => !event.past) ?? []).slice(0, isDesktop ? 4 : 2);
  const trending = data?.trending ?? feed.data?.slice(0, 4) ?? [];
  const unread = data?.unread ?? 0;
  const gutter = isMobile ? 16 : 24;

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

  const continueCard = authed && data?.continuePath ? (
    <Card style={{ padding: 20, borderColor: C.cobaltSoft, backgroundColor: C.cobaltSoft }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Txt variant="label" color={C.cobalt}>
          Continue learning
        </Txt>
        <Txt variant="monoSm" color={C.inkSoft}>
          {data.continuePath.completed}/{data.continuePath.total} lessons
        </Txt>
      </View>
      <Txt variant="h2" style={{ marginTop: 8 }}>{data.continuePath.title}</Txt>
      <Txt variant="body" color={C.inkSoft} style={{ marginTop: 4 }}>
        {data.continuePath.nextLesson ? `Next: ${data.continuePath.nextLesson.title}` : "Path complete. Pick another path."}
      </Txt>
      <View style={{ marginTop: 14 }}>
        <ProgressBar value={(data.continuePath.completed / Math.max(1, data.continuePath.total)) * 100} color={C.cobalt} height={6} />
      </View>
      <View style={{ flexDirection: "row", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
        <Button
          title={data.continuePath.nextLesson ? "Continue lesson" : "Review path"}
          iconRight="arrow-right"
          onPress={() =>
            data.continuePath?.nextLesson
              ? router.push(`/learn/${data.continuePath.slug}/${data.continuePath.nextLesson.slug}`)
              : router.push(`/learn/${data.continuePath?.slug}`)
          }
        />
        <Button title="All paths" variant="outline" onPress={() => router.push("/(tabs)/learn")} />
      </View>
    </Card>
  ) : guest ? (
    <Card style={{ padding: 20 }}>
      <Txt variant="label" color={C.cobalt}>Guest mode</Txt>
      <Txt variant="h3" style={{ marginTop: 6 }}>Keep your progress with you.</Txt>
      <Txt variant="body" color={C.inkSoft} style={{ marginTop: 6 }}>
        Sign in to save your streak, submit code for judge feedback and join the Commons.
      </Txt>
      <Button title="Sign in to continue" iconRight="arrow-right" onPress={() => router.push("/welcome")} style={{ marginTop: 14, alignSelf: "flex-start" }} />
    </Card>
  ) : !authed ? (
    <Card style={{ padding: 20, gap: 10 }}>
      <Skeleton height={12} width="30%" />
      <Skeleton height={22} width="70%" />
      <Skeleton height={44} width="55%" />
    </Card>
  ) : null;

  const questCard = authed && data?.engagement ? (
    <Card style={{ padding: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Txt variant="label" color={C.cobalt}>Daily goal</Txt>
          <Txt variant="bodyBold" style={{ marginTop: 4 }}>
            {data.engagement.goalMet ? "Goal complete. Go one further?" : "One lesson. Twenty minutes."}
          </Txt>
          <Txt variant="caption" color={C.inkSoft} style={{ marginTop: 2 }}>
            {data.engagement.todayCount} of {data.engagement.goal} activities done today
          </Txt>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: C.paper, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5 }}>
          <Feather name="zap" size={13} color={C.cobalt} />
          <Txt variant="monoSm" color={C.ink}>{data.engagement.streak} day streak</Txt>
        </View>
      </View>
      <View style={{ flexDirection: "row", gap: 4, marginTop: 12 }}>
        {Array.from({ length: data?.engagement?.goal ?? 1 }).map((_, index) => (
          <View
            key={index}
            style={{
              height: 6,
              flex: 1,
              borderRadius: 3,
              backgroundColor: index < (data?.engagement?.todayCount ?? 0) ? C.cobalt : C.line,
            }}
          />
        ))}
      </View>
    </Card>
  ) : null;

  const statsCard = authed && data?.engagement ? (
    <Card style={{ padding: 16 }}>
      <View style={{ flexDirection: "row" }}>
        <View style={{ flex: 1 }}>
          <Txt variant="h2">{data.engagement.streak}</Txt>
          <Txt variant="label" color={C.muted} style={{ marginTop: 2 }}>Streak</Txt>
        </View>
        <View style={{ flex: 1, borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 16 }}>
          <Txt variant="h2">{compact(data.engagement.xp)}</Txt>
          <Txt variant="label" color={C.muted} style={{ marginTop: 2 }}>Total XP</Txt>
        </View>
        <View style={{ flex: 1.5, borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 16 }}>
          <Txt variant="h2" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
            {data.engagement.level.name}
          </Txt>
          <Txt variant="label" color={C.muted} style={{ marginTop: 2 }}>Level {data.engagement.level.n}</Txt>
        </View>
      </View>
      <View style={{ marginTop: 14 }}>
        <ProgressBar value={data.engagement.level.progress} color={C.cobalt} height={5} />
      </View>
    </Card>
  ) : null;

  const exploreCard = (
    <Card style={{ padding: 0 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {EXPLORE.map((item) => (
          <Pressable
            key={item.label}
            accessibilityRole="button"
            accessibilityLabel={`${item.label}: ${item.hint}`}
            onPress={() => router.push(item.route)}
            style={({ pressed }) => [
              {
                flexGrow: 1,
                flexBasis: isMobile ? "50%" : "25%",
                minWidth: 120,
                padding: 16,
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
              },
              pressed && { backgroundColor: C.hover },
            ]}
          >
            <View style={{ width: 34, height: 34, borderRadius: 8, backgroundColor: C.cobaltSoft, alignItems: "center", justifyContent: "center" }}>
              <Feather name={item.icon} size={16} color={C.cobalt} />
            </View>
            <View>
              <Txt variant="bodyBold">{item.label}</Txt>
              <Txt variant="caption" color={C.muted}>{item.hint}</Txt>
            </View>
          </Pressable>
        ))}
      </View>
    </Card>
  );

  const contestSection = nextContest ? (
    <View>
      <SectionHeader label="Compete" title="Next contest" action="All contests" onAction={() => router.push("/contests")} />
      <Pressable onPress={() => router.push(`/contest/${nextContest.slug}`)}>
        <Card style={{ padding: 18, backgroundColor: C.cobalt, borderWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Txt variant="label" color={C.paper}>{countdown(nextContest.startsAt)}</Txt>
            <Feather name="arrow-up-right" size={18} color={C.paper} />
          </View>
          <Txt variant="h3" color={C.paper} style={{ marginTop: 8 }}>
            {nextContest.title}
          </Txt>
          <View style={{ flexDirection: "row", gap: 16, marginTop: 12, alignItems: "center", flexWrap: "wrap" }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <Feather name="calendar" size={13} color={C.paper} />
              <Txt variant="caption" color={C.paper}>{formatDate(nextContest.startsAt)}</Txt>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <Feather name="users" size={13} color={C.paper} />
              <Txt variant="caption" color={C.paper}>{nextContest.registeredCount ?? 0} registered</Txt>
            </View>
          </View>
        </Card>
      </Pressable>
    </View>
  ) : null;

  const eventsSection =
    upcomingEvents.length > 0 ? (
      <View>
        <SectionHeader label="Calendar" title="Upcoming events" action="All events" onAction={() => router.push("/events")} />
        <Card style={{ padding: 0 }}>
          {upcomingEvents.map((event, index) => (
            <View key={event.id} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
              <ListRow
                title={event.title}
                subtitle={`${formatDate(event.startsAt)} · ${event.location ?? "Venue TBA"}`}
                leading={
                  <View style={{ width: 42, height: 44, borderRadius: 8, backgroundColor: C.cobaltSoft, alignItems: "center", justifyContent: "center" }}>
                    <Txt variant="h4" color={C.cobalt}>{new Date(event.startsAt).getDate()}</Txt>
                    <Txt variant="label" color={C.cobalt}>{new Date(event.startsAt).toLocaleDateString(undefined, { month: "short" })}</Txt>
                  </View>
                }
                onPress={() => router.push(`/event/${event.slug}`)}
                style={{ borderRadius: 0, paddingVertical: 12 }}
              />
            </View>
          ))}
        </Card>
      </View>
    ) : null;

  const circleSection = authed ? (
    <View>
      <SectionHeader label="Your circle" title="From people you follow" action="Following" onAction={() => router.push("/followers")} />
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
        <Card style={{ padding: 0 }}>
          {socialFeed.data!.slice(0, 5).map((item, index) => (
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

  const trendingSection = (
    <View>
      <SectionHeader label="Commons" title="What members are saying" action="Open Commons" onAction={() => router.push("/(tabs)/community")} />
      {trending.length ? (
        <Card style={{ padding: 0 }}>
          {trending.map((post: any, index: number) => (
            <View key={post.id} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
              <ListRow
                title={post.title}
                subtitle={`${post.author?.displayName ?? "Member"} · ${timeAgo(post.createdAt)} · ${post.commentCount ?? 0} replies`}
                right={
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <Feather name="arrow-up" size={13} color={C.muted} />
                    <Txt variant="monoSm" color={C.muted}>{post.voteCount ?? 0}</Txt>
                  </View>
                }
                onPress={() => router.push(`/post/${post.id}`)}
                style={{ borderRadius: 0 }}
              />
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

  const announcementsSection =
    authed && data?.announcements?.length ? (
      <View>
        <SectionHeader label="From the club" title="Announcements" />
        <Card style={{ padding: 0 }}>
          {data.announcements.map((announcement, index) => (
            <View key={announcement.id} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
              <ListRow
                icon="volume-2"
                title={announcement.title}
                onPress={() => router.push(`/post/${announcement.id}`)}
                style={{ borderRadius: 0 }}
              />
            </View>
          ))}
        </Card>
      </View>
    ) : null;

  const mainColumn = (
    <>
      {continueCard ? <View style={{ marginTop: 20 }}>{continueCard}</View> : null}
      {questCard ? <View style={{ marginTop: 12 }}>{questCard}</View> : null}
      {statsCard ? <View style={{ marginTop: 12 }}>{statsCard}</View> : null}
      <View style={{ marginTop: 20 }}>
        <SectionHeader title="Explore" style={{ marginTop: 0 }} />
        {exploreCard}
      </View>
      {circleSection}
      {trendingSection}
      {announcementsSection}
    </>
  );

  const asideColumn = (
    <>
      {contestSection}
      {eventsSection}
    </>
  );

  return (
    <Screen responsive={responsive}>
      <BrandHeader
        right={
          <>
            <IconButton icon="search" accessibilityLabel="Search" tone="ghost" onPress={() => router.push("/search")} />
            <IconButton icon="message-square" accessibilityLabel="Messages" tone="ghost" onPress={() => router.push("/messages")} />
            <View>
              <IconButton icon="bell" accessibilityLabel={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"} tone="ghost" onPress={() => router.push("/notifications")} />
              {unread > 0 ? (
                <View style={{ position: "absolute", top: 6, right: 6, minWidth: 14, height: 14, borderRadius: 7, backgroundColor: C.cobalt, alignItems: "center", justifyContent: "center", paddingHorizontal: 3, borderWidth: 1.5, borderColor: C.cream }}>
                  <Txt style={{ fontFamily: F.sansBold, fontSize: 8, lineHeight: 10, color: C.white }}>{unread > 9 ? "9+" : unread}</Txt>
                </View>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={authed ? "Open profile" : "Sign in"}
              onPress={() => router.push(authed ? "/(tabs)/me" : "/welcome")}
              style={{ marginLeft: 4 }}
            >
              <Avatar avatar={data?.profile?.avatar} name={firstName} size={36} />
            </Pressable>
          </>
        }
      />

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.cobalt} />}
      >
        <View style={{ marginTop: 12 }}>
          <Txt variant="label" color={C.cobalt}>{todayLine()}</Txt>
          <Txt variant="display" level={1} style={{ marginTop: 4 }}>
            {greeting()}, {firstName}.
          </Txt>
          <Txt variant="bodyLarge" color={C.inkSoft} style={{ marginTop: 6, maxWidth: 560 }}>
            {authed ? "Pick up where you left off, or try something new." : "Explore the club's learning paths, practice problems and community."}
          </Txt>
        </View>

        {isDesktop ? (
          <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start" }}>
            <View style={{ flex: 1.65, minWidth: 0 }}>{mainColumn}</View>
            <View style={{ flex: 1, minWidth: 280, maxWidth: 380 }}>{asideColumn}</View>
          </View>
        ) : (
          <>
            {mainColumn}
            {asideColumn}
          </>
        )}

        {dashboard.isError ? (
          <View style={{ marginTop: 20 }}>
            <ErrorView message={dashboard.error?.message} onRetry={() => dashboard.refetch()} />
          </View>
        ) : null}

        <View style={{ marginTop: 36, alignItems: "center", gap: 4 }}>
          <Txt variant="caption" color={C.muted}>ManguCodes · Code is a team sport · Mangu High School</Txt>
        </View>
      </ScrollView>
    </Screen>
  );
}
