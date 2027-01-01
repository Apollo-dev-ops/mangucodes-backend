import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { Avatar, BrandHeader, Button, Card, ErrorView, FilterChip, ListRow, PageIntro, Pagination, Screen, SearchField, SectionHeading, Skeleton, Txt, LevelPill } from "@/components/kit";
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
  const { isMobile, isDesktop } = responsive;
  const router = useRouter();
  const { user } = useAuth();
  const [platform, setPlatform] = useState<Platform>("all");
  const [topic, setTopic] = useState("all");
  const [difficulty, setDifficulty] = useState<Difficulty | undefined>(undefined);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [saved, setSaved] = useState<Set<number>>(() => new Set());
  const gutter = isMobile ? 16 : 24;

  const problems = trpc.practice.problems.useQuery({ platform, topic, difficulty, q: q.trim() || undefined, page, limit: 30 });
  const contests = trpc.contests.list.useQuery();
  const now = useNow();
  const leaderboard = trpc.community.leaderboard.useQuery({ period: "week" });
  const profile = trpc.profile.me.useQuery(undefined, { enabled: Boolean(user) });
  const myUsername = profile.data?.profile.username;

  const nextContest = contests.data?.find((contest) => new Date(contest.endsAt).getTime() > now);
  const solvedCount = problems.data?.solvedCount ?? 0;
  const total = problems.data?.total ?? 0;
  const topics = problems.data?.topics ?? [];
  const activeFilterCount = (platform !== "all" ? 1 : 0) + (difficulty ? 1 : 0) + (topic !== "all" ? 1 : 0);
  const hasFilters = activeFilterCount > 0 || q.length > 0;
  const clearFilters = () => {
    setPlatform("all");
    setTopic("all");
    setDifficulty(undefined);
    setQ("");
    setPage(1);
  };
  const toggleSaved = (id: number) => {
    setSaved((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const selected = useMemo(
    () => (problems.data?.problems ?? []).find((problem) => problem.id === selectedId) ?? null,
    [problems.data?.problems, selectedId],
  );

  const statStrip = (
    <View style={{ flexDirection: "row", marginTop: 18, backgroundColor: C.cream, borderRadius: 14, borderWidth: 1, borderColor: C.line, overflow: "hidden" }}>
      {[
        { value: solvedCount, label: "Solved", hint: "reviewed by the judge" },
        { value: total, label: "In view", hint: "match your filters" },
        { value: topics.length, label: "Topics", hint: "tagged and searchable" },
      ].map((stat, index) => (
        <View key={stat.label} style={{ flex: 1, padding: isMobile ? 12 : 16, borderLeftWidth: index > 0 ? 1 : 0, borderLeftColor: C.line }}>
          <Txt variant="h2">{stat.value}</Txt>
          <Txt variant="label" color={C.muted} style={{ marginTop: 2 }}>{stat.label}</Txt>
          {!isMobile ? <Txt variant="caption" color={C.muted} style={{ marginTop: 2 }} numberOfLines={2}>{stat.hint}</Txt> : null}
        </View>
      ))}
    </View>
  );

  const mainColumn = (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <SearchField
          value={q}
          onChangeText={(value) => { setQ(value); setPage(1); setSelectedId(null); }}
          placeholder="Search problems or topics"
          accessibilityLabel="Search problems or topics"
          style={{ flex: 1, minWidth: 180, borderRadius: 999 }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={activeFilterCount ? `Filters, ${activeFilterCount} active` : "Filters"}
          accessibilityState={{ expanded: filtersOpen }}
          onPress={() => setFiltersOpen((value) => !value)}
          style={({ pressed }) => [
            {
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              minHeight: 44,
              paddingHorizontal: 14,
              borderRadius: 999,
              borderWidth: 1.5,
              borderColor: filtersOpen || activeFilterCount ? C.foreground : C.line,
              backgroundColor: filtersOpen || activeFilterCount ? C.foreground : C.surface,
            },
            pressed && { opacity: 0.85 },
          ]}
        >
          <Feather name="sliders" size={14} color={filtersOpen || activeFilterCount ? C.paper : C.secondaryText} />
          <Txt variant="bodyBold" color={filtersOpen || activeFilterCount ? C.paper : C.secondaryText}>
            Filters{activeFilterCount ? ` · ${activeFilterCount}` : ""}
          </Txt>
        </Pressable>
      </View>

      <View style={{ gap: 8, marginTop: 12 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          <FilterChip label="All platforms" active={platform === "all"} onPress={() => { setPlatform("all"); setTopic("all"); setPage(1); setSelectedId(null); }} />
          <FilterChip label="ManguCodes" active={platform === "mangucodes"} onPress={() => { setPlatform("mangucodes"); setTopic("all"); setPage(1); setSelectedId(null); }} />
          <FilterChip label="Codeforces" active={platform === "codeforces"} onPress={() => { setPlatform("codeforces"); setTopic("all"); setPage(1); setSelectedId(null); }} />
          <FilterChip label="LeetCode" active={platform === "leetcode"} onPress={() => { setPlatform("leetcode"); setTopic("all"); setPage(1); setSelectedId(null); }} />
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          <FilterChip label="Any level" active={!difficulty} onPress={() => { setDifficulty(undefined); setPage(1); setSelectedId(null); }} />
          <FilterChip label="Easy" active={difficulty === "easy"} onPress={() => { setDifficulty("easy"); setPage(1); setSelectedId(null); }} />
          <FilterChip label="Medium" active={difficulty === "medium"} onPress={() => { setDifficulty("medium"); setPage(1); setSelectedId(null); }} />
          <FilterChip label="Hard" active={difficulty === "hard"} onPress={() => { setDifficulty("hard"); setPage(1); setSelectedId(null); }} />
        </View>
      </View>

      {filtersOpen ? (
        <View style={{ marginTop: 10, backgroundColor: C.subtle, borderRadius: 12, borderWidth: 1, borderColor: C.line, padding: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
            <Txt variant="label" color={C.muted}>Topic</Txt>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear topic filter"
              onPress={() => { setTopic("all"); setPage(1); setSelectedId(null); }}
              style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 6 }}
            >
              <Txt variant="caption" color={C.primary} style={{ fontWeight: "600" }}>Clear</Txt>
            </Pressable>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <FilterChip label="All topics" active={topic === "all"} onPress={() => { setTopic("all"); setPage(1); setSelectedId(null); }} />
            {topics.map((item) => (
              <FilterChip key={item} label={item} active={topic === item} onPress={() => { setTopic(item === topic ? "all" : item); setPage(1); setSelectedId(null); }} />
            ))}
          </View>
        </View>
      ) : null}

      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 16, marginBottom: 8, gap: 10, flexWrap: "wrap", minHeight: 44 }}>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
          <Txt variant="h4">Problem set</Txt>
          <Txt variant="monoSm" color={C.muted}>
            {total} in view{saved.size ? ` · ${saved.size} saved` : ""}
          </Txt>
        </View>
        {hasFilters ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear filters" onPress={clearFilters} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 8 }}>
            <Txt variant="caption" color={C.primary} style={{ fontWeight: "600" }}>Clear filters</Txt>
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
        <ErrorView message={getUserMessage(problems.error)} onRetry={() => problems.refetch()} />
      ) : problems.data?.problems.length ? (
        <Card padded={false}>
          {!isMobile ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.subtle, borderBottomWidth: 1, borderBottomColor: C.line }}>
              <Txt variant="label" color={C.muted} style={{ width: 34 }}>Done</Txt>
              <Txt variant="label" color={C.muted} style={{ flex: 1 }}>Problem</Txt>
              <Txt variant="label" color={C.muted} style={{ width: 86 }}>Level</Txt>
              <Txt variant="label" color={C.muted} style={{ width: 100 }}>Source</Txt>
              <View style={{ width: 44 }} />
            </View>
          ) : null}
          {problems.data.problems.map((problem, index) => {
            const isSelected = problem.id === selectedId;
            const isSaved = saved.has(problem.id);
            return (
              <Pressable
                key={problem.id}
                accessibilityRole="button"
                accessibilityLabel={`${problem.title}, ${problem.difficulty}, ${problem.platform}${problem.solved ? ", solved" : ""}`}
                accessibilityState={{ selected: isSelected }}
                onPress={() => setSelectedId((current) => (current === problem.id ? null : problem.id))}
                style={({ pressed }) => [
                  { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10, minHeight: 56, backgroundColor: isSelected ? C.accentSurface : "transparent" },
                  index > 0 && { borderTopWidth: 1, borderTopColor: C.line },
                  pressed && !isSelected && { backgroundColor: C.hover },
                ]}
              >
                <View style={{ width: 34, alignItems: "center" }}>
                  {problem.solved ? (
                    <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: C.successSurface, alignItems: "center", justifyContent: "center" }}>
                      <Feather name="check" size={13} color={C.success} />
                    </View>
                  ) : (
                    <Txt variant="monoSm" color={C.muted}>{String((page - 1) * 30 + index + 1).padStart(2, "0")}</Txt>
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
                <LevelPill level={problem.difficulty === "unknown" ? "unrated" : problem.difficulty} style={{ minWidth: isMobile ? undefined : 86, justifyContent: "center" }} />
                {!isMobile ? (
                  <Txt variant="caption" color={C.muted} style={{ width: 100, textTransform: "capitalize" }} numberOfLines={1}>{problem.platform}</Txt>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={isSaved ? `Remove bookmark for ${problem.title}` : `Bookmark ${problem.title}`}
                  accessibilityState={{ selected: isSaved }}
                  onPress={(event) => { (event as any)?.stopPropagation?.(); toggleSaved(problem.id); }}
                  hitSlop={4}
                  style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
                >
                  <Feather name="bookmark" size={16} color={isSaved ? C.primary : C.muted} />
                </Pressable>
              </Pressable>
            );
          })}
          {problems.data.pages > 1 ? (
            <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingBottom: 12 }}>
              <Pagination page={page} pages={problems.data.pages} onChange={(next) => { setPage(next); setSelectedId(null); }} />
            </View>
          ) : null}
        </Card>
      ) : (
        <Card style={{ padding: 28, alignItems: "center" }}>
          <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: C.accentSurface, alignItems: "center", justifyContent: "center" }}>
            <Feather name="inbox" size={20} color={C.primary} />
          </View>
          <Txt variant="h4" center style={{ marginTop: 12 }}>No problems match that filter.</Txt>
          <Txt variant="body" color={C.inkSoft} center style={{ marginTop: 6 }}>Try another level or platform.</Txt>
          <Button title="Clear filters" variant="outline" small onPress={clearFilters} style={{ marginTop: 12 }} />
        </Card>
      )}
    </>
  );

  const asideColumn = (
    <>
      {selected ? (
        <Card style={{ padding: 20, backgroundColor: C.accentSurface, borderColor: C.primarySoft }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <Txt variant="label" color={C.primary}>Selected problem</Txt>
            <Pressable accessibilityRole="button" accessibilityLabel="Close selected problem" onPress={() => setSelectedId(null)} style={{ width: 44, height: 44, alignItems: "flex-end", justifyContent: "center" }}>
              <Feather name="x" size={16} color={C.secondaryText} />
            </Pressable>
          </View>
          <Txt variant="h3" style={{ marginTop: 4 }}>{selected.title}</Txt>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
            <LevelPill level={selected.difficulty === "unknown" ? "unrated" : selected.difficulty} />
            <Txt variant="caption" color={C.inkSoft}>{selected.topic}</Txt>
          </View>
          <View style={{ marginTop: 12, gap: 6 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
              <Txt variant="caption" color={C.muted}>Source</Txt>
              <Txt variant="caption" style={{ textTransform: "capitalize" }}>{selected.platform}</Txt>
            </View>
            {selected.sourceRating ? (
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                <Txt variant="caption" color={C.muted}>Rating</Txt>
                <Txt variant="caption">{selected.sourceRating}</Txt>
              </View>
            ) : null}
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
              <Txt variant="caption" color={C.muted}>Your status</Txt>
              <Txt variant="caption">{selected.solved ? "Solved" : selected.attempted ? "Attempted" : "Not started"}</Txt>
            </View>
          </View>
          <Button title="Open in the judge" iconRight="arrow-right" onPress={() => router.push(`/problem/${selected.slug}`)} style={{ marginTop: 14, alignSelf: "flex-start" }} />
        </Card>
      ) : (
        <Card tone="ink" style={{ padding: 20 }}>
          <Txt variant="label" color={C.accent}>Practice</Txt>
          <Txt variant="h3" color={C.paper} style={{ marginTop: 6 }}>Ready to submit?</Txt>
          <Txt variant="body" color={C.paper} style={{ marginTop: 6, opacity: 0.82 }}>
            {user
              ? "Pick a problem, write your solution and get a verdict from the judge."
              : "Sign in to submit code, get a verdict and keep a record of what you solve."}
          </Txt>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={user ? "View submissions" : "Sign in to submit"}
            onPress={() => router.push(user ? "/submissions" : "/welcome")}
            style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", minHeight: 44, paddingHorizontal: 16, marginTop: 14, borderRadius: 999, backgroundColor: C.paper }, pressed && { opacity: 0.85 }]}
          >
            <Txt variant="bodyBold" color={C.ink}>{user ? "View submissions" : "Sign in to submit"}</Txt>
            <Feather name="arrow-right" size={15} color={C.ink} />
          </Pressable>
        </Card>
      )}

      {leaderboard.data?.length ? (
        <View>
          <SectionHeading eyebrow="Weekly board" title="Leading the pack" action="Full board" onAction={() => router.push("/leaderboard")} />
          <Card padded={false}>
            {leaderboard.data.slice(0, 5).map((member, index) => {
              const isMe = Boolean(myUsername) && member.username === myUsername;
              return (
                <View key={member.userId} style={[{ backgroundColor: isMe ? C.accentSurface : "transparent" }, index > 0 && { borderTopWidth: 1, borderTopColor: C.line }]}>
                  <ListRow
                    leading={<Avatar avatar={member.avatar} size={32} tone={isMe ? "accent" : "default"} />}
                    title={isMe ? "You" : member.displayName}
                    meta={`#${String(member.rank).padStart(2, "0")}`}
                    right={<Txt variant="monoSm" color={isMe ? C.primary : C.muted}>{member.xp} XP</Txt>}
                    onPress={() => router.push(`/member/${member.username}`)}
                    style={{ borderRadius: 0 }}
                  />
                </View>
              );
            })}
          </Card>
        </View>
      ) : null}

      {nextContest ? (
        <View>
          <SectionHeading eyebrow="Contest" title={nextContest.title} action="All contests" onAction={() => router.push("/contests")} />
          <Card padded={false}>
            <ListRow
              icon="zap"
              title={nextContest.title}
              subtitle={`Starts ${new Date(nextContest.startsAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`}
              meta={nextContest.endsAt ? `Ends ${new Date(nextContest.endsAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : undefined}
              onPress={() => router.push(`/contest/${nextContest.slug}`)}
              style={{ borderRadius: 0 }}
            />
          </Card>
        </View>
      ) : null}
    </>
  );

  return (
    <Screen responsive={responsive}>
      <BrandHeader />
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
            tintColor={C.primary}
          />
        }
      >
        <PageIntro
          eyebrow="The judge is open"
          title="Practise."
          description="Solve ManguCodes challenges, then explore public Codeforces and LeetCode problem catalogs by topic and difficulty."
          meta={total ? `${total} problems in view` : undefined}
        />

        {statStrip}

        {isDesktop ? (
          <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start", marginTop: 16 }}>
            <View style={{ flex: 1.65, minWidth: 0 }}>{mainColumn}</View>
            <View style={{ flex: 1, minWidth: 280, maxWidth: 340 }}>{asideColumn}</View>
          </View>
        ) : (
          <>
            <View style={{ marginTop: 16 }}>{mainColumn}</View>
            <View style={{ marginTop: 8 }}>{asideColumn}</View>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
