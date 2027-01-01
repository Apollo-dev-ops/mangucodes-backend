import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import { useRouter, type Href } from "expo-router";
import React, { useMemo } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { Avatar, Badge, BrandHeader, Button, Card, Chip, ErrorView, IconButton, ListRow, ProgressBar, Screen, SectionHeading, Skeleton, Txt, type BadgeTone } from "@/components/kit";
import { BrandMark } from "@/components/brand-mark";
import { F, STAFF_LABEL } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { useColors } from "@/hooks/use-colors";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { timeAgo } from "@/lib/format";
import { languageLabel } from "@/lib/starters";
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

const VERDICT: Record<string, { label: string; tone: BadgeTone }> = {
  reviewed: { label: "Accepted", tone: "success" },
  needs_revision: { label: "Retry", tone: "accent" },
  pending_review: { label: "Pending", tone: "warning" },
};

function dayKey(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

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
      { icon: "trending-up", title: "Progress", subtitle: "XP, level, quests and achievements", route: "/progress" as any },
      { icon: "bell", title: "Notifications", subtitle: "Replies, mentions and updates", route: "/notifications" },
      { icon: "message-square", title: "Messages", subtitle: "Direct and group conversations", route: "/messages" },
    ],
  },
  {
    label: "Admin & access",
    items: [
      { icon: "shield", title: "Admin centre", subtitle: "Roles, approvals, expiry and audit", route: "/admin-centre" },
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
  const colors = useColors();
  const responsive = useResponsive();
  const { isDesktop } = responsive;
  const router = useRouter();
  const { user, logout } = useAuth();
  const profile = trpc.profile.me.useQuery(undefined, { enabled: Boolean(user) });
  const learning = trpc.learn.myLearning.useQuery(undefined, { enabled: Boolean(user) });
  const notifications = trpc.notifications.list.useQuery(undefined, { enabled: Boolean(user) });
  const session = trpc.auth.me.useQuery(undefined, { enabled: Boolean(user) });
  const submissions = trpc.practice.submissions.useQuery(undefined, { enabled: Boolean(user) });
  const streakCalendar = trpc.progression.streakCalendar.useQuery(undefined, { enabled: Boolean(user) });
  const utils = trpc.useUtils();
  const gutter = responsive.isMobile ? 16 : 24;

  const signOut = async () => {
    await logout();
    utils.invalidate();
    router.replace("/welcome");
  };

  const days = useMemo(() => {
    const done = new Set(streakCalendar.data ?? []);
    const result: { key: string; active: boolean; label: string }[] = [];
    const today = new Date();
    for (let i = 34; i >= 0; i -= 1) {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      result.push({ key: dayKey(date), active: done.has(dayKey(date)), label: date.toLocaleDateString(undefined, { day: "numeric", month: "short" }) });
    }
    return result;
  }, [streakCalendar.data]);

  const week = useMemo(() => {
    const last7 = days.slice(-7);
    return last7.map((day) => {
      const date = new Date(`${day.key}T12:00:00`);
      return { active: day.active, label: date.toLocaleDateString(undefined, { weekday: "narrow" }) };
    });
  }, [days]);

  if (!user) {
    return (
      <Screen responsive={responsive}>
        <BrandHeader />
        <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}>
          <Txt variant="label" color={C.primary} style={{ marginTop: 12 }}>Your corner</Txt>
          <Txt variant="display" style={{ marginTop: 4 }}>Profile.</Txt>
          <Card style={{ marginTop: 20, backgroundColor: C.accentSurface, borderWidth: 0 }}>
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
        <ErrorView message={getUserMessage(profile.error)} onRetry={() => profile.refetch()} />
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
  const recentSubmissions = (submissions.data ?? []).slice(0, 5);
  const paths = learning.data ?? [];

  const identity = (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginTop: 8 }}>
        <Avatar avatar={me.avatar} size={60} tone="accent" />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="h1" numberOfLines={1}>{me.displayName}</Txt>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2, flexWrap: "wrap" }}>
            <Txt variant="caption" color={C.muted}>@{me.username}</Txt>
            {staff ? <Badge label={staff} tone="accent" /> : null}
            <Badge label={me.skillLevel} tone={skillTone} />
          </View>
          {me.admissionNumber ? (
            <Txt variant="caption" color={C.muted} style={{ marginTop: 2 }}>Admission {me.admissionNumber}</Txt>
          ) : null}
          {me.form ? (
            <Txt variant="caption" color={C.muted} style={{ marginTop: 2 }}>{me.form}</Txt>
          ) : null}
        </View>
        <IconButton icon="edit-2" accessibilityLabel="Edit profile" onPress={() => router.push("/settings")} />
      </View>
      {me.bio ? <Txt variant="bodyLarge" color={C.inkSoft} style={{ marginTop: 12, maxWidth: 620 }}>{me.bio}</Txt> : null}

      <Card tone="ink" style={{ marginTop: 16, padding: 20 }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: colors["primary-500"] }}>
              <Txt variant="monoSm" color={C.paper} style={{ fontFamily: F.sansBold, fontSize: 11 }}>Level {engagement.level.n}, {engagement.level.name}</Txt>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: C.accentSoft }}>
              <Feather name="zap" size={12} color={C.accent} />
              <Txt variant="monoSm" color={C.accent} style={{ fontFamily: F.sansBold, fontSize: 11 }}>{engagement.streak} day streak</Txt>
            </View>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Txt variant="h1" color={C.paper}>{engagement.xp}</Txt>
            <Txt variant="label" color={C.paper} style={{ opacity: 0.7 }}>Total XP</Txt>
          </View>
        </View>

        <View style={{ marginTop: 14 }}>
          <ProgressBar value={engagement.level.progress} tone="accent" height={5} />
          <Txt variant="caption" color={C.paper} style={{ marginTop: 7, opacity: 0.8 }}>
            {nextLevel ? `${Math.max(0, nextLevel - engagement.xp)} XP to the next level` : "Top level. You are the standard."}
          </Txt>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 12, flexWrap: "wrap" }}>
          <Txt variant="monoSm" color={C.paper} style={{ opacity: 0.75 }}>{engagement.todayCount} of {engagement.goal} activities today</Txt>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={engagement.goalMet ? "Keep going" : "Start today's goal"}
            onPress={() => router.push("/(tabs)/learn")}
            style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 16, borderRadius: 999, backgroundColor: C.paper }, pressed && { opacity: 0.85 }]}
          >
            <Txt variant="bodyBold" color={C.ink}>{engagement.goalMet ? "Keep going" : "Start today's goal"}</Txt>
            <Feather name="arrow-right" size={15} color={C.ink} />
          </Pressable>
        </View>

        <View style={{ flexDirection: "row", marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: C.line }}>
          <View style={{ flex: 1 }}>
            <Txt variant="h4" color={C.paper}>{engagement.acceptedCount}</Txt>
            <Txt variant="label" color={C.paper} style={{ opacity: 0.7, marginTop: 2 }}>Solved</Txt>
          </View>
          <View style={{ flex: 1, borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 12 }}>
            <Txt variant="h4" color={C.paper}>{lessonsDone}</Txt>
            <Txt variant="label" color={C.paper} style={{ opacity: 0.7, marginTop: 2 }}>Lessons</Txt>
          </View>
          <View style={{ flex: 1, borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 12 }}>
            <Txt variant="h4" color={C.paper}>{engagement.streak}</Txt>
            <Txt variant="label" color={C.paper} style={{ opacity: 0.7, marginTop: 2 }}>Day streak</Txt>
          </View>
        </View>

        <View style={{ marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line }}>
          <Txt variant="label" color={C.paper} style={{ opacity: 0.7, marginBottom: 8 }}>Days in the lab, last 5 weeks</Txt>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
            {days.map((day) => (
              <View
                key={day.key}
                accessibilityLabel={`${day.label}${day.active ? ", active" : ""}`}
                style={{ width: 13, height: 13, borderRadius: 3, backgroundColor: day.active ? colors["accent-400"] : C.paper, opacity: day.active ? 1 : 0.18 }}
              />
            ))}
          </View>
        </View>
      </Card>

      <SectionHeading eyebrow="Craft" title="Your paths" meta={me.interests ? me.interests : undefined} />
      <Card padded={false}>
        {paths.length ? (
          paths.map((item, index) => {
            const percent = Math.round((item.completed / Math.max(1, item.total)) * 100);
            return (
              <View key={item.path.id} style={[{ paddingHorizontal: 16, paddingVertical: 12, gap: 8 }, index > 0 && { borderTopWidth: 1, borderTopColor: C.line }]}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <Txt variant="bodyBold" numberOfLines={1} style={{ flex: 1 }}>{item.path.title}</Txt>
                  <Txt variant="monoSm" color={C.muted}>{item.completed}/{item.total}</Txt>
                </View>
                <ProgressBar value={percent} height={4} />
              </View>
            );
          })
        ) : (
          <View style={{ padding: 16, gap: 10 }}>
            <Txt variant="body" color={C.muted}>You have not joined a path yet.</Txt>
            <Button title="Browse paths" variant="outline" small onPress={() => router.push("/(tabs)/learn")} style={{ alignSelf: "flex-start" }} />
          </View>
        )}
      </Card>
      {me.interests ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
          {me.interests.split(",").filter(Boolean).map((interest) => (
            <Chip key={interest} label={interest.trim()} />
          ))}
        </View>
      ) : null}

      <SectionHeading eyebrow="Judge" title="Recent submissions" action="All submissions" onAction={() => router.push("/submissions")} />
      {submissions.isLoading ? (
        <Skeleton height={120} />
      ) : submissions.isError ? (
        <ErrorView message={getUserMessage(submissions.error)} onRetry={() => submissions.refetch()} />
      ) : recentSubmissions.length ? (
        <Card padded={false}>
          {!responsive.isMobile ? (
            <View style={{ flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.subtle, borderBottomWidth: 1, borderBottomColor: C.line }}>
              <Txt variant="label" color={C.muted} style={{ flex: 1 }}>Problem</Txt>
              <Txt variant="label" color={C.muted} style={{ width: 86 }}>Verdict</Txt>
              <Txt variant="label" color={C.muted} style={{ width: 90 }}>Language</Txt>
              <Txt variant="label" color={C.muted} style={{ width: 54, textAlign: "right" }}>When</Txt>
            </View>
          ) : null}
          {recentSubmissions.map((submission, index) => {
            const verdict = VERDICT[submission.status] ?? VERDICT.pending_review;
            return (
              <View
                key={submission.id}
                style={[{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 52, flexWrap: "wrap" }, index > 0 && { borderTopWidth: 1, borderTopColor: C.line }]}
              >
                <Txt variant="bodyBold" numberOfLines={1} style={{ flex: 1, minWidth: 120 }}>{submission.problemTitle}</Txt>
                <Badge label={verdict.label} tone={verdict.tone} style={responsive.isMobile ? undefined : { width: 86, justifyContent: "center" }} />
                {!responsive.isMobile ? (
                  <Txt variant="caption" color={C.muted} style={{ width: 90 }}>{languageLabel(submission.language)}</Txt>
                ) : null}
                {!responsive.isMobile ? (
                  <Txt variant="monoSm" color={C.muted} style={{ width: 54, textAlign: "right" }}>{timeAgo(submission.createdAt)}</Txt>
                ) : null}
              </View>
            );
          })}
        </Card>
      ) : (
        <Card style={{ padding: 18 }}>
          <Txt variant="body" color={C.muted}>No submissions yet. Solve a problem and the result shows here.</Txt>
        </Card>
      )}

      <SectionHeading eyebrow="Activity" title="This week" meta={`${engagement.streak} day streak`} />
      <Card style={{ padding: 16 }}>
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, height: 64 }}>
          {week.map((day, index) => (
            <View key={index} style={{ flex: 1, alignItems: "center", gap: 6 }}>
              <View style={{ flex: 1, width: "100%", justifyContent: "flex-end" }}>
                <View style={{ height: day.active ? 40 : 10, borderRadius: 4, backgroundColor: day.active ? C.primary : C.line }} />
              </View>
              <Txt variant="monoSm" color={C.muted} style={{ fontSize: 10 }}>{day.label}</Txt>
            </View>
          ))}
        </View>
        <View style={{ flexDirection: "row", gap: 10, marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line }}>
          <Txt variant="monoSm" color={C.muted}>{engagement.streak} day streak</Txt>
          <Txt variant="monoSm" color={C.muted}>·</Txt>
          <Txt variant="monoSm" color={C.muted}>{engagement.acceptedCount} solved</Txt>
        </View>
      </Card>

      <SectionHeading eyebrow="Earned" title={`Badges · ${engagement.earnedCount}/${engagement.achievements.length}`} />
      <Card>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {engagement.achievements.map((achievement) => (
            <View key={achievement.key} style={{ width: "47%", flexGrow: 1, flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
              <View
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  backgroundColor: achievement.earned ? C.primary : C.subtle,
                  borderWidth: achievement.earned ? 0 : 1,
                  borderColor: C.line,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Feather name={ACHIEVEMENT_ICONS[achievement.icon] ?? "award"} size={15} color={achievement.earned ? C.paper : C.muted} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt variant="bodyBold" numberOfLines={2} color={achievement.earned ? C.ink : C.muted}>{achievement.title}</Txt>
                <Txt variant="caption" color={C.muted} numberOfLines={2} style={{ marginTop: 1 }}>{achievement.desc}</Txt>
              </View>
            </View>
          ))}
        </View>
      </Card>
    </>
  );

  const canOpenAdmin = session.data?.role === "admin" || (me.staffRole !== undefined && me.staffRole !== "none");
  const groups = MENU_GROUPS.filter((group) => group.label !== "Admin & access" || canOpenAdmin);

  const menu = (
    <>
      {groups.map((group) => (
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
      <BrandHeader />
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
              submissions.refetch();
              streakCalendar.refetch();
            }}
            tintColor={C.primary}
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
