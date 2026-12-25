import { Feather } from "@expo/vector-icons";
import { useRouter, type Href } from "expo-router";
import React from "react";
import { RefreshControl, ScrollView, View } from "react-native";

import { Avatar, Badge, BrandHeader, Button, Card, Chip, ErrorView, IconButton, ListRow, ProgressBar, Screen, SectionHeader, Skeleton, Txt, type BadgeTone } from "@/components/kit";
import { BrandMark } from "@/components/brand-mark";
import { STAFF_LABEL } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

const ACHIEVEMENT_ICONS: Record<string, keyof typeof Feather.glyphMap> = {
  book: "book",
  graduation: "award",
  check: "check-circle",
  code: "code",
  rocket: "send",
  message: "message-circle",
  flame: "zap",
  zap: "zap",
};

const SKILL_ORDER = ["beginner", "developing", "intermediate", "advanced", "expert"] as const;

const MENU_GROUPS: { label: string; items: { icon: keyof typeof Feather.glyphMap; title: string; subtitle: string; route: Href }[] }[] = [
  {
    label: "Learning",
    items: [
      { icon: "layers", title: "My learning", subtitle: "Paths, lessons and progress", route: "/(tabs)/learn" },
      { icon: "book-open", title: "Book library", subtitle: "Approved resources for the lab", route: "/library" },
      { icon: "terminal", title: "My submissions", subtitle: "Judge results and mentor feedback", route: "/submissions" },
      { icon: "zap", title: "Flashcards", subtitle: "Recall drills and quick reviews", route: "/study" },
      { icon: "award", title: "Courses", subtitle: "Full programmes built from paths", route: "/courses" },
    ],
  },
  {
    label: "Community",
    items: [
      { icon: "folder", title: "My projects", subtitle: "What you are building", route: "/projects" },
      { icon: "award", title: "Leaderboard", subtitle: "Weekly and all-time XP", route: "/leaderboard" },
      { icon: "bell", title: "Notifications", subtitle: "Replies, mentions and updates", route: "/notifications" },
      { icon: "message-square", title: "Messages", subtitle: "Direct and group conversations", route: "/messages" },
    ],
  },
  {
    label: "Account",
    items: [
      { icon: "settings", title: "Settings", subtitle: "Profile, appearance and privacy", route: "/settings" },
      { icon: "life-buoy", title: "Support & resources", subtitle: "Help and club resources", route: "/support" },
      { icon: "info", title: "About ManguCodes", subtitle: "The club and the platform", route: "/about" },
    ],
  },
];

export default function MeScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { isDesktop } = responsive;
  const router = useRouter();
  const { user, loading, logout } = useAuth();
  const profile = trpc.profile.me.useQuery(undefined, { enabled: Boolean(user) });
  const learning = trpc.learn.myLearning.useQuery(undefined, { enabled: Boolean(user) });
  const notifications = trpc.notifications.list.useQuery(undefined, { enabled: Boolean(user) });
  const utils = trpc.useUtils();
  const gutter = responsive.isMobile ? 16 : 24;

  const signOut = async () => {
    await logout();
    utils.invalidate();
    router.replace("/welcome");
  };

  // Keep the title, heading and landmark in place while the session check runs,
  // and never show the guest card to a person who may be signed in.
  if (!user && loading) {
    return (
      <Screen responsive={responsive}>
        <BrandHeader />
        <View style={{ paddingHorizontal: gutter, paddingBottom: 40 }}>
          <Txt variant="label" color={C.cobalt} style={{ marginTop: 12 }}>Your corner</Txt>
          <Txt variant="display" level={1} style={{ marginTop: 4 }}>Profile.</Txt>
          <View style={{ gap: 12, marginTop: 20 }}>
            <Skeleton height={72} />
            <Skeleton height={150} />
            <Skeleton height={200} />
          </View>
        </View>
      </Screen>
    );
  }

  if (!user) {
    return (
      <Screen responsive={responsive}>
        <BrandHeader />
        <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}>
          <Txt variant="label" color={C.cobalt} style={{ marginTop: 12 }}>Your corner</Txt>
          <Txt variant="display" level={1} style={{ marginTop: 4 }}>Profile.</Txt>
          <Card style={{ marginTop: 20, backgroundColor: C.cobaltSoft, borderWidth: 0 }}>
            <BrandMark size={44} />
            <Txt variant="h3" style={{ marginTop: 14 }}>Sign in to make this yours.</Txt>
            <Txt variant="body" color={C.inkSoft} style={{ marginTop: 6 }}>
              Your streak, XP, solved problems, projects and drafts all live here once you join.
            </Txt>
            <Button title="Sign in to continue" iconRight="arrow-right" onPress={() => router.push("/welcome")} style={{ marginTop: 16, alignSelf: "flex-start" }} />
          </Card>
          <Card style={{ marginTop: 12 }}>
            <Txt variant="label" color={C.muted}>What you get</Txt>
            {["A public member profile", "XP, levels and club achievements", "A submission history with mentor feedback", "Access to contests and project showcases"].map((item) => (
              <View key={item} style={{ flexDirection: "row", gap: 9, marginTop: 10, alignItems: "center" }}>
                <Feather name="check" size={14} color={C.green} />
                <Txt variant="body" style={{ flex: 1 }}>{item}</Txt>
              </View>
            ))}
          </Card>
        </ScrollView>
      </Screen>
    );
  }

  if (profile.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BrandHeader />
        <View style={{ padding: gutter, gap: 12 }}>
          <Skeleton height={72} />
          <Skeleton height={150} />
          <Skeleton height={200} />
        </View>
      </Screen>
    );
  }

  if (profile.isError) {
    return (
      <Screen responsive={responsive}>
        <BrandHeader />
        <ErrorView message={profile.error.message} onRetry={() => profile.refetch()} />
      </Screen>
    );
  }

  const data = profile.data;
  if (!data) {
    router.replace("/onboarding");
    return null;
  }

  const { profile: me, engagement } = data;
  const staff = STAFF_LABEL[me.staffRole];
  const lessonsDone = (learning.data ?? []).reduce((sum, item) => sum + item.completed, 0);
  const unread = notifications.data?.unread ?? 0;
  const nextLevel = engagement.level.nextMin;
  const skillTone: BadgeTone = me.skillLevel === "advanced" || me.skillLevel === "expert" ? "accent" : "info";

  const identity = (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginTop: 8 }}>
        <Avatar avatar={me.avatar} size={60} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="h1" numberOfLines={1}>{me.displayName}</Txt>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2, flexWrap: "wrap" }}>
            <Txt variant="caption" color={C.muted}>@{me.username}</Txt>
            {staff ? <Badge label={staff} tone="accent" /> : null}
            <Badge label={me.skillLevel} tone={skillTone} />
          </View>
        </View>
        <IconButton icon="edit-2" accessibilityLabel="Edit profile" onPress={() => router.push("/settings")} />
      </View>
      {me.bio ? <Txt variant="bodyLarge" color={C.inkSoft} style={{ marginTop: 14, maxWidth: 620 }}>{me.bio}</Txt> : null}
      {me.interests ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
          {me.interests.split(",").filter(Boolean).map((interest) => (
            <Chip key={interest} label={interest.trim()} />
          ))}
        </View>
      ) : null}

      <Card style={{ marginTop: 18 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Txt variant="label" color={C.cobalt}>Level {engagement.level.n}</Txt>
            <Txt variant="h2" style={{ marginTop: 2 }}>{engagement.level.name}</Txt>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Txt variant="h2">{engagement.xp}</Txt>
            <Txt variant="label" color={C.muted}>Total XP</Txt>
          </View>
        </View>
        <View style={{ marginTop: 14 }}>
          <ProgressBar value={engagement.level.progress} color={C.cobalt} height={6} />
        </View>
        <Txt variant="caption" color={C.muted} style={{ marginTop: 7 }}>
          {nextLevel ? `${nextLevel - engagement.xp} XP to the next level` : "Top level. You are the standard."}
        </Txt>
        <View style={{ flexDirection: "row", marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line }}>
          <View style={{ flex: 1 }}>
            <Txt variant="h4">{engagement.streak} days</Txt>
            <Txt variant="label" color={C.muted}>Streak</Txt>
          </View>
          <View style={{ flex: 1, borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 12 }}>
            <Txt variant="h4">{engagement.todayCount}/{engagement.goal}</Txt>
            <Txt variant="label" color={C.muted}>Today</Txt>
          </View>
          <View style={{ flex: 1, borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 12 }}>
            <Txt variant="h4">{engagement.acceptedCount}</Txt>
            <Txt variant="label" color={C.muted}>Solved</Txt>
          </View>
          <View style={{ flex: 1, borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 12 }}>
            <Txt variant="h4">{lessonsDone}</Txt>
            <Txt variant="label" color={C.muted}>Lessons</Txt>
          </View>
        </View>
      </Card>

      <SectionHeader label="Trophy cabinet" title={`Achievements · ${engagement.earnedCount}/${engagement.achievements.length}`} style={{ marginTop: 24 }} />
      <Card>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {engagement.achievements.map((achievement) => (
            <View key={achievement.key} style={{ width: "47%", flexGrow: 1, flexDirection: "row", gap: 10, alignItems: "flex-start", opacity: achievement.earned ? 1 : 0.5 }}>
              <View
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  backgroundColor: achievement.earned ? C.cobaltSoft : C.subtle,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Feather name={ACHIEVEMENT_ICONS[achievement.icon] ?? "award"} size={15} color={achievement.earned ? C.cobalt : C.muted} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt variant="bodyBold" numberOfLines={2}>{achievement.title}</Txt>
                <Txt variant="caption" color={C.muted} numberOfLines={2} style={{ marginTop: 1 }}>{achievement.desc}</Txt>
              </View>
            </View>
          ))}
        </View>
      </Card>
    </>
  );

  const menu = (
    <>
      {MENU_GROUPS.map((group) => (
        <View key={group.label} style={{ marginTop: 18 }}>
          <Txt variant="label" color={C.muted} style={{ marginBottom: 8 }}>{group.label}</Txt>
          <Card padded={false}>
            {group.items.map((item, index) => (
              <View key={item.title} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
                <ListRow
                  icon={item.icon}
                  title={item.title}
                  subtitle={item.subtitle}
                  right={
                    item.route === "/notifications" && unread > 0 ? (
                      <Badge label={`${unread} new`} tone="accent" />
                    ) : undefined
                  }
                  onPress={() => router.push(item.route)}
                  style={{ borderRadius: 0 }}
                />
              </View>
            ))}
          </Card>
        </View>
      ))}
      <Button title="Sign out" variant="outline" icon="log-out" onPress={signOut} style={{ marginTop: 20, alignSelf: "flex-start" }} />
      <Txt variant="caption" color={C.muted} style={{ marginTop: 16 }}>
        ManguCodes · Built in the lab
      </Txt>
    </>
  );

  return (
    <Screen responsive={responsive}>
      <BrandHeader right={<IconButton icon="settings" accessibilityLabel="Open settings" tone="ghost" onPress={() => router.push("/settings")} />} />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={profile.isRefetching}
            onRefresh={() => {
              profile.refetch();
              learning.refetch();
              notifications.refetch();
            }}
            tintColor={C.cobalt}
          />
        }
      >
        {isDesktop ? (
          <View style={{ flexDirection: "row", gap: 28, alignItems: "flex-start" }}>
            <View style={{ flex: 1.5, minWidth: 0 }}>{identity}</View>
            <View style={{ flex: 1, minWidth: 300, maxWidth: 400 }}>{menu}</View>
          </View>
        ) : (
          <>
            {identity}
            {menu}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
