import { Feather } from "@expo/vector-icons";
import { useRouter, type Href } from "expo-router";
import React, { useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { Badge, BrandHeader, Button, Card, Chip, ErrorView, IconButton, ListRow, ProgressBar, Screen, SectionHeader, Skeleton, Txt, type BadgeTone } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

const DIFFICULTY_TONE: Record<string, BadgeTone> = { beginner: "success", intermediate: "warning", advanced: "danger" };

const STUDIO: { icon: keyof typeof Feather.glyphMap; title: string; body: string; href: Href }[] = [
  { icon: "award", title: "Courses", body: "Full programmes built from paths", href: "/courses" },
  { icon: "layers", title: "Flashcards", body: "Recall drills and quick reviews", href: "/study" },
  { icon: "zap", title: "Kahoot", body: "Live club quizzes and sessions", href: "/kahoot" },
];

export default function LearnScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { isDesktop, isTablet } = responsive;
  const router = useRouter();
  const { user, loading } = useAuth();
  // Guest prompts wait for the session check, so a signed-in person never sees them.
  const guest = !loading && !user;
  const [subject, setSubject] = useState("all");
  const paths = trpc.learn.paths.useQuery();
  const mine = trpc.learn.myLearning.useQuery(undefined, { enabled: Boolean(user) });
  const privateLibrary = trpc.support.privateLibrary.useQuery(undefined, { enabled: Boolean(user) });
  const gutter = responsive.isMobile ? 16 : 24;

  const enrolled = useMemo(() => new Map((mine.data ?? []).map((item) => [item.path.slug, item])), [mine.data]);
  const subjects = useMemo(() => Array.from(new Set((paths.data ?? []).map((path) => path.subject))), [paths.data]);
  const visiblePaths = useMemo(
    () => (paths.data ?? []).filter((path) => subject === "all" || path.subject === subject),
    [paths.data, subject],
  );
  const bookCategories = (privateLibrary.data?.items ?? []).reduce<Record<string, string[]>>((groups, item) => {
    (groups[item.category] ??= []).push(item.title);
    return groups;
  }, {});
  const refresh = () => {
    paths.refetch();
    if (user) mine.refetch();
  };

  return (
    <Screen responsive={responsive}>
      <BrandHeader
        right={<IconButton icon="search" accessibilityLabel="Search learning paths" tone="ghost" onPress={() => router.push("/search")} />}
      />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={paths.isRefetching || mine.isRefetching} onRefresh={refresh} tintColor={C.cobalt} />}
      >
        <View style={{ marginTop: 12 }}>
          <Txt variant="label" color={C.cobalt}>Curriculum</Txt>
          <Txt variant="display" level={1} style={{ marginTop: 4 }}>Learn by doing.</Txt>
          <Txt variant="bodyLarge" color={C.inkSoft} style={{ marginTop: 6, maxWidth: 560 }}>
            Short, practical paths written by ManguCodes mentors. Every lesson ends with something you can run.
          </Txt>
        </View>

        {user && mine.data?.length ? (
          <>
            <SectionHeader label="Your progress" title="Pick up where you left off" />
            <Card style={{ padding: 0 }}>
              {mine.data.map((item, index) => (
                <View key={item.path.id} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${item.path.title}, ${item.completed} of ${item.total} lessons done`}
                    onPress={() => router.push(item.next ? `/learn/${item.path.slug}/${item.next.slug}` : `/learn/${item.path.slug}`)}
                    style={({ pressed }) => [{ padding: 16, gap: 8 }, pressed && { backgroundColor: C.hover }]}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                      <Txt variant="bodyBold" style={{ flex: 1 }} numberOfLines={1}>{item.path.title}</Txt>
                      <Txt variant="monoSm" color={C.muted}>{item.completed}/{item.total}</Txt>
                    </View>
                    <ProgressBar value={(item.completed / Math.max(1, item.total)) * 100} color={C.cobalt} height={4} />
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <Txt variant="caption" color={C.inkSoft} numberOfLines={1} style={{ flex: 1 }}>
                        {item.next ? `Next: ${item.next.title}` : "Path complete. Ship something."}
                      </Txt>
                      <Feather name="arrow-right" size={14} color={C.cobalt} />
                    </View>
                  </Pressable>
                </View>
              ))}
            </Card>
          </>
        ) : null}

        <SectionHeader label="All paths" title={`Structured learning${visiblePaths.length ? ` · ${visiblePaths.length}` : ""}`} />
        {subjects.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 12, paddingRight: gutter }}>
            <Chip label="All subjects" active={subject === "all"} onPress={() => setSubject("all")} />
            {subjects.map((item) => (
              <Chip key={item} label={item} active={subject === item} onPress={() => setSubject(item)} />
            ))}
          </ScrollView>
        ) : null}

        {paths.isLoading ? (
          <View style={{ gap: 10 }}>
            <Skeleton height={118} />
            <Skeleton height={118} />
            <Skeleton height={118} />
          </View>
        ) : paths.isError ? (
          <ErrorView message={paths.error.message} onRetry={() => paths.refetch()} />
        ) : visiblePaths.length === 0 ? (
          <Card style={{ padding: 24, alignItems: "center" }}>
            <Txt variant="body" color={C.muted}>No paths match this subject yet.</Txt>
            <Button title="Show all subjects" variant="outline" small onPress={() => setSubject("all")} style={{ marginTop: 12 }} />
          </Card>
        ) : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
            {visiblePaths.map((path, index) => {
              const progress = enrolled.get(path.slug);
              return (
                <Card
                  key={path.id}
                  padded={false}
                  style={{ width: isDesktop || isTablet ? "48.8%" : "100%" }}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${path.title}, ${path.difficulty}, ${path.lessonsCount} lessons`}
                    onPress={() => router.push(`/learn/${path.slug}`)}
                    style={({ pressed }) => [{ padding: 16 }, pressed && { backgroundColor: C.hover }]}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                        <Txt variant="monoSm" color={C.muted}>{String((paths.data ?? []).indexOf(path) + 1 || index + 1).padStart(2, "0")}</Txt>
                        <Txt variant="label" color={C.cobalt} numberOfLines={1}>{path.subject}</Txt>
                      </View>
                      {progress ? (
                        <Badge label={progress.completed === progress.total ? "Done" : "Enrolled"} tone={progress.completed === progress.total ? "success" : "accent"} dot />
                      ) : null}
                    </View>
                    <Txt variant="h4" style={{ marginTop: 8 }} numberOfLines={2}>{path.title}</Txt>
                    <Txt variant="body" color={C.inkSoft} numberOfLines={2} style={{ marginTop: 4 }}>
                      {path.description}
                    </Txt>
                    {progress ? (
                      <View style={{ marginTop: 10 }}>
                        <ProgressBar value={(progress.completed / Math.max(1, progress.total)) * 100} color={C.cobalt} height={4} />
                      </View>
                    ) : null}
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginTop: 12, flexWrap: "wrap" }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                        <Feather name="layers" size={12} color={C.muted} />
                        <Txt variant="caption" color={C.muted}>{path.lessonsCount} lessons</Txt>
                      </View>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                        <Feather name="clock" size={12} color={C.muted} />
                        <Txt variant="caption" color={C.muted}>{path.estHours}h</Txt>
                      </View>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                        <Feather name="users" size={12} color={C.muted} />
                        <Txt variant="caption" color={C.muted}>{path.enrolledCount}</Txt>
                      </View>
                      <View style={{ flex: 1 }} />
                      <Badge label={path.difficulty} tone={DIFFICULTY_TONE[path.difficulty] ?? "default"} />
                    </View>
                  </Pressable>
                </Card>
              );
            })}
          </View>
        )}

        <SectionHeader label="Studio" title="More ways to learn" />
        <Card style={{ padding: 0 }}>
          {STUDIO.map((item, index) => (
            <View key={item.title} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
              <ListRow icon={item.icon} title={item.title} subtitle={item.body} onPress={() => router.push(item.href)} style={{ borderRadius: 0 }} />
            </View>
          ))}
        </Card>

        <SectionHeader label="Resource shelf" title="Books for the lab" />
        <Card>
          <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyBold">Your cybersecurity shelf</Txt>
              <Txt variant="body" color={C.inkSoft} style={{ marginTop: 4 }}>
                Reference books for Python, penetration testing, Linux, reverse engineering and assembly.
              </Txt>
            </View>
            <View style={{ width: 36, height: 36, borderRadius: 8, backgroundColor: C.cobaltSoft, alignItems: "center", justifyContent: "center" }}>
              <Feather name="book-open" size={17} color={C.cobalt} />
            </View>
          </View>
          {privateLibrary.data?.requiresTerms ? (
            <Txt variant="caption" color={C.muted} style={{ marginTop: 12 }}>
              Accept the current Terms in your private library to open these books.
            </Txt>
          ) : privateLibrary.data?.items.length ? (
            <View style={{ marginTop: 12 }}>
              {Object.entries(bookCategories).map(([category, titles], index) => (
                <View
                  key={category}
                  style={[{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8 }, index > 0 && { borderTopWidth: 1, borderTopColor: C.line }]}
                >
                  <Txt variant="body" style={{ flex: 1 }}>{category}</Txt>
                  <Txt variant="monoSm" color={C.muted}>{titles.length} books</Txt>
                </View>
              ))}
            </View>
          ) : null}
          <Button title="Open book library" small variant="outline" iconRight="arrow-right" onPress={() => router.push("/library")} style={{ marginTop: 14, alignSelf: "flex-start" }} />
        </Card>

        {guest ? (
          <Card style={{ marginTop: 16, backgroundColor: C.cobaltSoft, borderWidth: 0 }}>
            <Txt variant="bodyBold">Want to keep your progress?</Txt>
            <Txt variant="body" color={C.inkSoft} style={{ marginTop: 4 }}>
              Sign in to enrol, tick off lessons and earn XP towards Builder and beyond.
            </Txt>
          </Card>
        ) : null}

        <View style={{ marginTop: 24, paddingLeft: 16, borderLeftWidth: 2, borderLeftColor: C.cobaltSoft }}>
          <Txt variant="label" color={C.cobalt}>From the mentors</Txt>
          <Txt variant="bodyLarge" style={{ marginTop: 6, maxWidth: 620 }}>
            &quot;Do not wait until you understand everything. Write the smallest thing that runs, then make it better.&quot;
          </Txt>
          <Txt variant="caption" color={C.muted} style={{ marginTop: 8 }}>Victor, club president</Txt>
        </View>
      </ScrollView>
    </Screen>
  );
}
