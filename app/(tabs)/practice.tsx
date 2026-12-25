import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { Avatar, Badge, BrandHeader, Card, Chip, ErrorView, IconButton, ListRow, Pagination, Screen, SearchField, SectionHeader, Skeleton, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useNow } from "@/hooks/use-now";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

type Platform = "all" | "mangucodes" | "codeforces" | "leetcode";
type Difficulty = "easy" | "medium" | "hard";

export default function PracticeScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { isMobile } = responsive;
  const router = useRouter();
  const { user, loading } = useAuth();
  // Guest prompts wait for the session check, so a signed-in person never sees them.
  const guest = !loading && !user;
  const [platform, setPlatform] = useState<Platform>("all");
  const [topic, setTopic] = useState("all");
  const [difficulty, setDifficulty] = useState<Difficulty | undefined>(undefined);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const gutter = isMobile ? 16 : 24;

  const problems = trpc.practice.problems.useQuery({ platform, topic, difficulty, q: q.trim() || undefined, page, limit: 30 });
  const contests = trpc.contests.list.useQuery();
  const now = useNow();
  const leaderboard = trpc.community.leaderboard.useQuery({ period: "week" });

  const nextContest = contests.data?.find((contest) => new Date(contest.endsAt).getTime() > now);
  const solvedCount = problems.data?.solvedCount ?? 0;
  const total = problems.data?.total ?? 0;
  const hasFilters = platform !== "all" || topic !== "all" || Boolean(difficulty) || q.length > 0;
  const clearFilters = () => {
    setPlatform("all");
    setTopic("all");
    setDifficulty(undefined);
    setQ("");
    setPage(1);
  };
  const difficultyTone = (value: string): "success" | "warning" | "danger" | "default" => (value === "easy" ? "success" : value === "medium" ? "warning" : value === "hard" ? "danger" : "default");

  return (
    <Screen responsive={responsive}>
      <BrandHeader
        right={<IconButton icon="award" accessibilityLabel="Open leaderboard" tone="ghost" onPress={() => router.push("/leaderboard")} />}
      />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={problems.isRefetching}
            onRefresh={() => {
              problems.refetch();
              contests.refetch();
              leaderboard.refetch();
            }}
            tintColor={C.cobalt}
          />
        }
      >
        <View style={{ marginTop: 12 }}>
          <Txt variant="label" color={C.cobalt}>The judge is open</Txt>
          <Txt variant="display" level={1} style={{ marginTop: 4 }}>Practise.</Txt>
          <Txt variant="bodyLarge" color={C.inkSoft} style={{ marginTop: 6, maxWidth: 620 }}>
            Solve ManguCodes challenges, then explore public Codeforces and LeetCode problem catalogs by topic and difficulty.
          </Txt>
        </View>

        <View style={{ flexDirection: "row", gap: 12, marginTop: 18 }}>
          <Card style={{ flex: 1, padding: 14 }}>
            <Txt variant="h2">{solvedCount}</Txt>
            <Txt variant="label" color={C.muted} style={{ marginTop: 2 }}>Solved</Txt>
          </Card>
          <Card style={{ flex: 1, padding: 14 }}>
            <Txt variant="h2">{total}</Txt>
            <Txt variant="label" color={C.muted} style={{ marginTop: 2 }}>In view</Txt>
          </Card>
          <Card style={{ flex: 1, padding: 14 }}>
            <Txt variant="h2">{problems.data?.topics.length ?? 0}</Txt>
            <Txt variant="label" color={C.muted} style={{ marginTop: 2 }}>Topics</Txt>
          </Card>
        </View>

        {nextContest ? (
          <Card style={{ marginTop: 12, padding: 0 }}>
            <ListRow
              icon="zap"
              title={nextContest.title}
              subtitle={`Contest · ${new Date(nextContest.startsAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`}
              meta={nextContest.endsAt ? `Ends ${new Date(nextContest.endsAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : undefined}
              onPress={() => router.push(`/contest/${nextContest.slug}`)}
              style={{ borderRadius: 0 }}
            />
          </Card>
        ) : null}

        <View style={{ marginTop: 16 }}>
          <SearchField value={q} onChangeText={(value) => { setQ(value); setPage(1); }} placeholder="Search problems or topics" accessibilityLabel="Search problems or topics" />
        </View>

        <View style={{ gap: 8, marginTop: 12 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingRight: gutter }}>
            <Chip label="All platforms" active={platform === "all"} onPress={() => { setPlatform("all"); setTopic("all"); setPage(1); }} />
            <Chip label="ManguCodes" active={platform === "mangucodes"} onPress={() => { setPlatform("mangucodes"); setTopic("all"); setPage(1); }} />
            <Chip label="Codeforces" active={platform === "codeforces"} onPress={() => { setPlatform("codeforces"); setTopic("all"); setPage(1); }} />
            <Chip label="LeetCode" active={platform === "leetcode"} onPress={() => { setPlatform("leetcode"); setTopic("all"); setPage(1); }} />
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingRight: gutter }}>
            <Chip label="Any level" active={!difficulty} onPress={() => { setDifficulty(undefined); setPage(1); }} />
            <Chip label="Easy" active={difficulty === "easy"} onPress={() => { setDifficulty("easy"); setPage(1); }} tone="success" />
            <Chip label="Medium" active={difficulty === "medium"} onPress={() => { setDifficulty("medium"); setPage(1); }} tone="warning" />
            <Chip label="Hard" active={difficulty === "hard"} onPress={() => { setDifficulty("hard"); setPage(1); }} tone="danger" />
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingRight: gutter }}>
            <Chip label="All topics" active={topic === "all"} onPress={() => { setTopic("all"); setPage(1); }} />
            {(problems.data?.topics ?? []).map((item) => (
              <Chip key={item} label={item} active={topic === item} onPress={() => { setTopic(item); setPage(1); }} />
            ))}
          </ScrollView>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 16, marginBottom: 8 }}>
          <Txt variant="h4">Problem set</Txt>
          {hasFilters ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Clear filters" onPress={clearFilters} hitSlop={8}>
              <Txt variant="caption" color={C.cobalt} style={{ fontWeight: "600" }}>Clear filters</Txt>
            </Pressable>
          ) : null}
        </View>

        {problems.isLoading ? (
          <View style={{ gap: 8 }}>
            <Skeleton height={56} />
            <Skeleton height={56} />
            <Skeleton height={56} />
          </View>
        ) : problems.isError ? (
          <ErrorView message={problems.error.message} onRetry={() => problems.refetch()} />
        ) : problems.data?.problems.length ? (
          <Card padded={false}>
            {!isMobile ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.subtle, borderBottomWidth: 1, borderBottomColor: C.line }}>
                <Txt variant="label" color={C.muted} style={{ width: 46 }}>Status</Txt>
                <Txt variant="label" color={C.muted} style={{ flex: 1 }}>Problem</Txt>
                <Txt variant="label" color={C.muted} style={{ width: 86 }}>Difficulty</Txt>
                <Txt variant="label" color={C.muted} style={{ width: 110 }}>Platform</Txt>
                <View style={{ width: 16 }} />
              </View>
            ) : null}
            {problems.data.problems.map((problem, index) => (
              <Pressable
                key={problem.id}
                accessibilityRole="button"
                accessibilityLabel={`${problem.title}, ${problem.difficulty}, ${problem.platform}`}
                onPress={() => router.push(`/problem/${problem.slug}`)}
                style={({ pressed }) => [
                  { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 52 },
                  index > 0 && { borderTopWidth: 1, borderTopColor: C.line },
                  pressed && { backgroundColor: C.hover },
                ]}
              >
                <View
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 6,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: problem.solved ? C.successSurface : C.paper,
                    borderWidth: 1,
                    borderColor: problem.solved ? C.success : C.line,
                  }}
                >
                  {problem.solved ? (
                    <Feather name="check" size={14} color={C.success} />
                  ) : (
                    <Txt variant="monoSm" color={C.muted}>{String(index + 1).padStart(2, "0")}</Txt>
                  )}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt variant="bodyBold" numberOfLines={1}>{problem.title}</Txt>
                  <Txt variant="caption" color={C.muted} numberOfLines={1} style={{ marginTop: 2 }}>
                    {problem.topic}
                    {problem.sourceRating ? ` · rating ${problem.sourceRating}` : ""}
                    {problem.attempted && !problem.solved ? " · attempted" : ""}
                  </Txt>
                </View>
                <Badge label={problem.difficulty === "unknown" ? "Unrated" : problem.difficulty} tone={difficultyTone(problem.difficulty)} />
                {!isMobile ? (
                  <Txt variant="caption" color={C.muted} style={{ width: 110, textTransform: "capitalize" }}>{problem.platform}</Txt>
                ) : null}
                <Feather name="chevron-right" size={16} color={C.muted} />
              </Pressable>
            ))}
            {problems.data.pages > 1 ? (
              <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingBottom: 12 }}>
                <Pagination page={page} pages={problems.data.pages} onChange={setPage} />
              </View>
            ) : null}
          </Card>
        ) : (
          <Card style={{ padding: 28, alignItems: "center" }}>
            <Feather name="inbox" size={22} color={C.muted} />
            <Txt variant="body" color={C.inkSoft} style={{ marginTop: 8 }}>No problems match that filter.</Txt>
            <Txt variant="caption" color={C.cobalt} style={{ marginTop: 10 }} onPress={clearFilters}>Clear filters</Txt>
          </Card>
        )}

        {guest ? (
          <Card style={{ marginTop: 16, backgroundColor: C.cobaltSoft, borderWidth: 0 }}>
            <Txt variant="bodyBold">Ready to submit?</Txt>
            <Txt variant="body" color={C.inkSoft} style={{ marginTop: 4 }}>
              Sign in to submit code, get a verdict and keep a record of what you solve.
            </Txt>
          </Card>
        ) : null}

        {leaderboard.data?.length ? (
          <>
            <SectionHeader label="Weekly board" title="Leading the pack" action="Full board" onAction={() => router.push("/leaderboard")} />
            <Card padded={false}>
              {leaderboard.data.slice(0, 4).map((member, index) => (
                <View key={member.userId} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
                  <ListRow
                    leading={<Avatar avatar={member.avatar} size={32} />}
                    title={member.displayName}
                    meta={`#${String(member.rank).padStart(2, "0")}`}
                    right={<Txt variant="monoSm" color={C.muted}>{member.xp} XP</Txt>}
                    onPress={() => router.push(`/member/${member.username}`)}
                    style={{ borderRadius: 0 }}
                  />
                </View>
              ))}
            </Card>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
