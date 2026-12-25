import { useResponsive } from "@/hooks/use-responsive";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import { Alert, Platform, Pressable, ScrollView, View } from "react-native";

import { Avatar, BackBar, Button, Card, Chip, ErrorView, LoadingView, ProgressBar, Screen, Txt } from "@/components/kit";
import { PROJECT_STATUS, STAFF_LABEL } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { timeAgo } from "@/lib/format";
import { trpc } from "@/lib/trpc";

export default function MemberScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const styles = createStyles(C);
  const { username } = useLocalSearchParams<{ username: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const query = trpc.community.member.useQuery({ username: username ?? "" }, { enabled: Boolean(username) });
  const refresh = () => utils.community.member.invalidate({ username: username ?? "" });
  const follow = trpc.social.follow.useMutation({ onSuccess: refresh });
  const unfollow = trpc.social.unfollow.useMutation({ onSuccess: refresh });
  const respond = trpc.social.respond.useMutation({ onSuccess: refresh });
  const toggleBlock = trpc.commons.blocks.toggle.useMutation({ onSuccess: refresh });
  const createDirectMut = trpc.commons.conversations.createDirect.useMutation();
  const [messageError, setMessageError] = React.useState<string | null>(null);

  if (query.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView label="Loading member" />
      </Screen>
    );
  }
  if (query.isError || !query.data) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={query.error?.message ?? "This member could not be found."} onRetry={() => query.refetch()} />
      </Screen>
    );
  }

  const { profile, recentPosts, recentProjects, engagement, followState, followersCount, followingCount, restricted, isBlocked } = query.data;
  const staff = STAFF_LABEL[profile.staffRole];
  const isMe = profile.userId === user?.id;
  const busy = follow.isPending || unfollow.isPending || respond.isPending;
  const followLabel = followState === "accepted" ? "Following" : followState === "pending" ? "Requested" : "Follow";
  const toggleFollow = () => {
    if (!username) return;
    if (followState === "accepted" || followState === "pending") unfollow.mutate({ username });
    else follow.mutate({ username });
  };
  const confirmBlock = () => {
    if (!username) return;
    const message = isBlocked
      ? `Unblock @${profile.username}? They can follow you again.`
      : `Block @${profile.username}? They cannot follow you, and your follow link is removed.`;
    if (Platform.OS === "web" && typeof window !== "undefined") {
      if (window.confirm(message)) toggleBlock.mutate({ userId: profile.userId });
      return;
    }
    Alert.alert(isBlocked ? "Unblock member?" : "Block member?", message, [
      { text: "Cancel", style: "cancel" },
      { text: isBlocked ? "Unblock" : "Block", style: "destructive", onPress: () => toggleBlock.mutate({ userId: profile.userId }) },
    ]);
  };

  return (
    <Screen responsive={responsive}>
      <BackBar right={isMe ? <Pressable onPress={() => router.push("/settings")} style={styles.edit}><Feather name="edit-2" size={14} color={C.ink} /></Pressable> : undefined} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <View style={{ alignItems: "center", marginTop: 10 }}>
          <Avatar avatar={profile.avatar} size={82} />
          <Txt variant="title" style={{ marginTop: 12, textAlign: "center" }}>{profile.displayName}</Txt>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
            <Txt variant="monoSm" color={C.muted}>@{profile.username}</Txt>
            {staff ? <Chip label={staff.toUpperCase()} tone="cobalt" /> : null}
          </View>
          {profile.bio ? (
            <Txt variant="body" color={C.inkSoft} center style={{ marginTop: 10, lineHeight: 22, maxWidth: 320 }}>{profile.bio}</Txt>
          ) : null}
          {profile.interests ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, justifyContent: "center", marginTop: 10 }}>
              {profile.interests.split(",").map((interest) => (
                <View key={interest} style={styles.interest}>
                  <Txt variant="monoSm" color={C.muted}>{interest.trim()}</Txt>
                </View>
              ))}
            </View>
          ) : null}

          <View style={{ flexDirection: "row", alignItems: "center", gap: 16, marginTop: 14 }}>
            <Txt variant="caption" color={C.muted}><Txt variant="bodyBold" color={C.ink}>{followersCount}</Txt> followers</Txt>
            <Txt variant="caption" color={C.muted}><Txt variant="bodyBold" color={C.ink}>{followingCount}</Txt> following</Txt>
            {profile.isPrivate ? <Chip label="PRIVATE" /> : null}
            {isBlocked ? <Chip label="BLOCKED" tone="danger" /> : null}
          </View>

          {!isMe && followState !== "guest" && !isBlocked ? (
            <Button
              title={followLabel}
              variant={followState === "none" ? "lime" : "outline"}
              icon={followState === "none" ? "user-plus" : "user-check"}
              onPress={toggleFollow}
              loading={busy}
              small
              style={{ marginTop: 12, minWidth: 150 }}
            />
          ) : null}

          {!isMe && !isBlocked ? (
            <Button
              title="Message"
              variant="outline"
              icon="message-square"
              small
              loading={createDirectMut.isPending}
              style={{ marginTop: 12, minWidth: 150 }}
              onPress={async () => {
                setMessageError(null);
                try {
                  const res: any = await createDirectMut.mutateAsync({ userId: profile.userId });
                  if (res?.id) router.push(`/chat?id=${res.id}`);
                } catch (e: any) {
                  setMessageError(e?.message ?? "Could not start the conversation.");
                }
              }}
            />
          ) : null}
          {messageError ? <Txt variant="caption" color={C.red} style={{ marginTop: 8 }}>{messageError}</Txt> : null}

          {isMe && followState === "self" ? (
            <Button title="Follow requests" variant="outline" icon="inbox" onPress={() => router.push("/followers")} small style={{ marginTop: 12 }} />
          ) : null}

          {!isMe ? (
            <Pressable accessibilityRole="button" accessibilityLabel={isBlocked ? "Unblock member" : "Block member"} onPress={confirmBlock} disabled={toggleBlock.isPending} style={{ marginTop: 12, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Feather name={isBlocked ? "unlock" : "slash"} size={14} color={isBlocked ? C.cobalt : C.red} />
              <Txt variant="caption" color={isBlocked ? C.cobalt : C.red}>{isBlocked ? "Unblock this member" : "Block this member"}</Txt>
            </Pressable>
          ) : null}
        </View>

        {restricted ? (
          <Card style={{ marginTop: 18 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Feather name="lock" size={14} color={C.muted} />
              <Txt variant="bodyBold">This profile is private</Txt>
            </View>
            <Txt variant="caption" color={C.muted} style={{ marginTop: 6, lineHeight: 18 }}>
              Follow this member to see their posts, projects and learning activity.
            </Txt>
          </Card>
        ) : null}

        <Card style={{ marginTop: 20 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <View>
              <Txt variant="label" color={C.cobalt}>LEVEL {engagement.level.n}</Txt>
              <Txt variant="heading" style={{ marginTop: 2 }}>{engagement.level.name}</Txt>
            </View>
            <Txt variant="title" color={C.cobalt} style={{ fontSize: 25 }}>{engagement.xp} <Txt variant="label" color={C.faint}>XP</Txt></Txt>
          </View>
          <View style={{ marginTop: 12 }}>
            <ProgressBar value={engagement.level.progress} color={C.cobalt} />
          </View>
          <View style={{ flexDirection: "row", marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line }}>
            <View style={{ flex: 1 }}>
              <Txt variant="subhead">{engagement.streak} days</Txt>
              <Txt variant="label" color={C.faint}>STREAK</Txt>
            </View>
            <View style={{ flex: 1, borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 12 }}>
              <Txt variant="subhead">{engagement.acceptedCount}</Txt>
              <Txt variant="label" color={C.faint}>SOLVED</Txt>
            </View>
            <View style={{ flex: 1, borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 12 }}>
              <Txt variant="subhead">{engagement.earnedCount}/{engagement.achievements.length}</Txt>
              <Txt variant="label" color={C.faint}>BADGES</Txt>
            </View>
          </View>
        </Card>

        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 14 }}>
          {engagement.achievements.filter((achievement) => achievement.earned).slice(0, 6).map((achievement) => (
            <View key={achievement.key} style={styles.badge}>
              <Feather name="award" size={12} color={C.ink} />
              <Txt variant="monoSm" color={C.ink}>{achievement.title}</Txt>
            </View>
          ))}
          {!engagement.earnedCount ? <Txt variant="caption" color={C.faint}>No badges yet. The first lesson is the hardest.</Txt> : null}
        </View>

        {!restricted ? <>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 26, marginBottom: 10 }}>
          <Txt variant="heading">Recent posts</Txt>
          <Txt variant="monoSm" color={C.faint}>{recentPosts.length}</Txt>
        </View>
        <View style={{ gap: 8 }}>
          {recentPosts.map((post) => (
            <Pressable key={post.id} onPress={() => router.push(`/post/${post.id}`)}>
              <Card style={{ padding: 12 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Chip label={post.kind.toUpperCase()} tone={post.kind === "question" ? "cobalt" : "default"} />
                  <Txt variant="caption" color={C.faint}>{timeAgo(post.createdAt)}</Txt>
                </View>
                <Txt variant="body" style={{ marginTop: 7 }} numberOfLines={2}>{post.title}</Txt>
              </Card>
            </Pressable>
          ))}
          {!recentPosts.length ? <Txt variant="caption" color={C.faint}>No posts yet.</Txt> : null}
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 26, marginBottom: 10 }}>
          <Txt variant="heading">Projects</Txt>
          <Txt variant="monoSm" color={C.faint}>{recentProjects.length}</Txt>
        </View>
        <View style={{ gap: 8 }}>
          {recentProjects.map((project) => (
            <Pressable key={project.id} onPress={() => router.push(`/project/${project.slug}`)}>
              <Card style={{ padding: 12 }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <Txt variant="bodyBold" style={{ flex: 1 }} numberOfLines={1}>{project.title}</Txt>
                  <Chip label={PROJECT_STATUS[project.status] ?? project.status} tone={project.status === "completed" ? "success" : "default"} />
                </View>
                <Txt variant="caption" color={C.muted} numberOfLines={2} style={{ marginTop: 4 }}>{project.summary}</Txt>
              </Card>
            </Pressable>
          ))}
          {!recentProjects.length ? <Txt variant="caption" color={C.faint}>No projects published yet.</Txt> : null}
        </View>
        </> : null}

        {isMe ? (
          <Button title="Edit my profile" variant="outline" icon="edit-2" onPress={() => router.push("/settings")} style={{ marginTop: 20 }} />
        ) : (
          <Button title="Back to The Lab" variant="outline" icon="message-circle" onPress={() => router.push("/(tabs)/community")} style={{ marginTop: 20 }} />
        )}
      </ScrollView>
    </Screen>
  );
}

const createStyles = (C: ReturnType<typeof useDesignColors>) => ({
  edit: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: C.lineDark, backgroundColor: C.cream, alignItems: "center" as const, justifyContent: "center" as const },
  interest: { backgroundColor: C.cream, borderWidth: 1, borderColor: C.line, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  badge: { flexDirection: "row" as const, alignItems: "center" as const, gap: 5, backgroundColor: C.limeSoft, borderWidth: 1, borderColor: C.line, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5 },
});
