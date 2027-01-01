import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import { useRouter, type Href } from "expo-router";
import React, { useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { Badge, BrandHeader, Button, Card, ErrorView, FilterChip, PageIntro, Screen, SectionHeading, Skeleton, Txt, type BadgeTone } from "@/components/kit";
import { F } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

const DIFFICULTY_TONE: Record<string, BadgeTone> = { beginner: "success", intermediate: "warning", advanced: "danger" };

const STUDIO: { icon: keyof typeof Feather.glyphMap; title: string; body: string; href: Href }[] = [
  { icon: "award", title: "Courses", body: "Full programmes built from paths", href: "/courses" },
  { icon: "layers", title: "Flashcards", body: "Recall drills and quick reviews", href: "/study" },
  { icon: "zap", title: "Kahoot", body: "Live club quizzes and sessions", href: "/kahoot" },
  { icon: "terminal", title: "Practice sets", body: "Face the judge on real problems", href: "/(tabs)/practice" },
];

type PathRow = {
  id: number;
  slug: string;
  title: string;
  description: string;
  subject: string;
  difficulty: string;
  estHours: number;
  lessonsCount: number;
  enrolledCount: number;
};

type ProgressRow = {
  completed: number;
  total: number;
  next: { slug: string; title: string } | null;
};

function PathCard({
  path,
  index,
  progress,
  wide,
  onOpen,
}: {
  path: PathRow;
  index: number;
  progress?: ProgressRow;
  wide: boolean;
  onOpen: () => void;
}) {
  const C = useDesignColors();
  const [expanded, setExpanded] = useState(false);
  const detail = trpc.learn.path.useQuery({ slug: path.slug }, { enabled: expanded });
  const lessons = detail.data?.lessons ?? [];
  const nextLesson = lessons.find((lesson) => !lesson.done);
  const percent = progress ? Math.round((progress.completed / Math.max(1, progress.total)) * 100) : 0;

  return (
    <Card padded={false} style={{ width: wide ? "48.8%" : "100%" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${path.title}, ${path.difficulty}, ${path.lessonsCount} lessons`}
        onPress={onOpen}
        style={({ pressed }) => [{ padding: 16 }, pressed && { backgroundColor: C.hover }]}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
            <Txt variant="monoSm" color={C.muted}>{String(index + 1).padStart(2, "0")}</Txt>
            <Txt variant="label" color={C.primary} numberOfLines={1}>{path.subject}</Txt>
          </View>
          {progress ? (
            <Badge label={progress.completed === progress.total ? "Done" : "Enrolled"} tone={progress.completed === progress.total ? "success" : "accent"} dot />
          ) : null}
        </View>
        <Txt variant="h3" style={{ marginTop: 8 }} numberOfLines={2}>{path.title}</Txt>
        <Txt variant="body" color={C.inkSoft} numberOfLines={3} style={{ marginTop: 4 }}>
          {path.description}
        </Txt>

        {progress ? (
          <View style={{ marginTop: 12, gap: 6 }}>
            <Txt variant="monoSm" color={C.muted}>{progress.completed} of {progress.total} done, {percent}%</Txt>
            <View accessible={false} style={{ height: 4, backgroundColor: C.line, borderRadius: 2, overflow: "hidden" }}>
              <View style={{ width: `${percent}%`, height: 4, backgroundColor: C.primary }} />
            </View>
          </View>
        ) : (
          <Txt variant="monoSm" color={C.muted} style={{ marginTop: 12 }}>Not started, {path.estHours}h of lab time</Txt>
        )}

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

      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 8, paddingBottom: 8, borderTopWidth: 1, borderTopColor: C.line }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={expanded ? `Hide lessons for ${path.title}` : `Show ${path.lessonsCount} lessons for ${path.title}`}
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((value) => !value)}
          style={{ flexDirection: "row", alignItems: "center", gap: 5, minHeight: 44, paddingHorizontal: 8 }}
        >
          <Txt variant="caption" color={C.secondaryText} style={{ fontWeight: "600" }}>
            {expanded ? "Hide lessons" : `${path.lessonsCount} lessons`}
          </Txt>
          <Feather name={expanded ? "chevron-up" : "chevron-down"} size={14} color={C.muted} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={progress ? `Continue ${path.title}` : `Start ${path.title}`}
          onPress={onOpen}
          style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 5, minHeight: 44, paddingHorizontal: 10 }, pressed && { opacity: 0.7 }]}
        >
          <Txt variant="caption" color={C.primary} style={{ fontWeight: "700" }}>{progress ? "Continue" : "Open path"}</Txt>
          <Feather name="arrow-right" size={14} color={C.primary} />
        </Pressable>
      </View>

      {expanded ? (
        <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingHorizontal: 14, paddingBottom: 12 }}>
          {detail.isLoading ? (
            <View style={{ gap: 8, paddingTop: 12 }}>
              <Skeleton height={26} />
              <Skeleton height={26} />
              <Skeleton height={26} />
            </View>
          ) : detail.isError ? (
            <Txt variant="caption" color={C.muted} style={{ paddingTop: 12 }}>Could not load the lesson outline.</Txt>
          ) : lessons.length === 0 ? (
            <Txt variant="caption" color={C.muted} style={{ paddingTop: 12 }}>No lessons published yet.</Txt>
          ) : (
            lessons.map((lesson, lessonIndex) => {
              const isNext = lesson.id === nextLesson?.id;
              return (
                <Pressable
                  key={lesson.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Lesson ${lessonIndex + 1}: ${lesson.title}${lesson.done ? ", done" : isNext ? ", next" : ""}`}
                  onPress={() => onOpen()}
                  style={({ pressed }) => [
                    { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, paddingVertical: 6 },
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <View
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 12,
                      alignItems: "center",
                      justifyContent: "center",
                      borderWidth: isNext ? 1.5 : 1,
                      borderColor: isNext ? C.accent : lesson.done ? C.primary : C.line,
                      backgroundColor: lesson.done ? C.primarySoft : "transparent",
                    }}
                  >
                    {lesson.done ? (
                      <Feather name="check" size={12} color={C.primary} />
                    ) : (
                      <Txt variant="monoSm" color={isNext ? C.accent : C.muted} style={{ fontSize: 10 }}>{lessonIndex + 1}</Txt>
                    )}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Txt
                      variant="body"
                      color={lesson.done ? C.muted : C.ink}
                      numberOfLines={1}
                      style={lesson.done ? { textDecorationLine: "line-through" } : undefined}
                    >
                      {lesson.title}
                    </Txt>
                    <Txt variant="monoSm" color={C.muted} style={{ fontSize: 10 }}>{lesson.estMinutes} min</Txt>
                  </View>
                  {isNext ? <Badge label="Next" tone="accent" /> : null}
                </Pressable>
              );
            })
          )}
        </View>
      ) : null}
    </Card>
  );
}

export default function LearnScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { isDesktop, isTablet, isMobile } = responsive;
  const wide = isDesktop || isTablet;
  const router = useRouter();
  const { user } = useAuth();
  const [subject, setSubject] = useState("all");
  const paths = trpc.learn.paths.useQuery();
  const mine = trpc.learn.myLearning.useQuery(undefined, { enabled: Boolean(user) });
  const privateLibrary = trpc.support.privateLibrary.useQuery(undefined, { enabled: Boolean(user) });
  const gutter = isMobile ? 16 : 24;

  const enrolled = useMemo(() => new Map((mine.data ?? []).map((item) => [item.path.slug, item])), [mine.data]);
  const subjects = useMemo(() => Array.from(new Set((paths.data ?? []).map((path) => path.subject))), [paths.data]);
  const subjectCounts = useMemo(() => {
    const counts: Record<string, number> = { all: paths.data?.length ?? 0 };
    (paths.data ?? []).forEach((path) => { counts[path.subject] = (counts[path.subject] ?? 0) + 1; });
    return counts;
  }, [paths.data]);
  const visiblePaths = useMemo(
    () => (paths.data ?? []).filter((path) => subject === "all" || path.subject === subject),
    [paths.data, subject],
  );
  const pathOrder = useMemo(
    () => new Map((paths.data ?? []).map((path, index) => [path.id, index])),
    [paths.data],
  );
  const here = useMemo(() => {
    const list = mine.data ?? [];
    return list.find((item) => item.completed < item.total && item.next) ?? list.find((item) => item.next) ?? list[0] ?? null;
  }, [mine.data]);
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
      <BrandHeader />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={paths.isRefetching || mine.isRefetching} onRefresh={refresh} tintColor={C.primary} />}
      >
        <PageIntro
          eyebrow="Curriculum"
          title="Learn by"
          emphasis="doing."
          description="Short, practical paths written by ManguCodes mentors. Every lesson ends with something you can run."
          meta={paths.data ? `${paths.data.length} paths` : undefined}
        />

        {here ? (
          <Card tone="ink" style={{ padding: 20, marginBottom: 22 }}>
            <Txt variant="label" color={C.accent}>
              You are here, lesson {Math.min(here.completed + 1, here.total)} of {here.total}
            </Txt>
            <Txt variant="h3" color={C.paper} style={{ marginTop: 6 }}>{here.path.title}</Txt>
            <Txt variant="body" color={C.paper} style={{ marginTop: 4, opacity: 0.82 }}>
              {here.next ? `Next: ${here.next.title}` : "Path complete. Pick another path or review the lessons."}
            </Txt>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={here.next ? `Resume ${here.path.title}` : `Review ${here.path.title}`}
              onPress={() => router.push(here.next ? `/learn/${here.path.slug}/${here.next.slug}` : `/learn/${here.path.slug}`)}
              style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", minHeight: 44, paddingHorizontal: 16, marginTop: 14, borderRadius: 999, backgroundColor: C.paper }, pressed && { opacity: 0.85 }]}
            >
              <Txt variant="bodyBold" color={C.ink}>{here.next ? "Resume" : "Review path"}</Txt>
              <Feather name="arrow-right" size={15} color={C.ink} />
            </Pressable>
          </Card>
        ) : null}

        <SectionHeading eyebrow="All paths" title={`Structured learning${visiblePaths.length ? ` · ${visiblePaths.length}` : ""}`} />
        {subjects.length > 1 ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingBottom: 12, flexWrap: "wrap" }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, flex: 1, minWidth: 0 }}>
              <FilterChip label="All subjects" active={subject === "all"} count={subjectCounts.all} onPress={() => setSubject("all")} />
              {subjects.map((item) => (
                <FilterChip key={item} label={item} active={subject === item} count={subjectCounts[item]} onPress={() => setSubject(item)} />
              ))}
            </View>
            <Txt variant="monoSm" color={C.muted}>{visiblePaths.length} paths</Txt>
          </View>
        ) : null}

        {paths.isLoading ? (
          <View style={{ gap: 10 }}>
            <Skeleton height={142} />
            <Skeleton height={142} />
            <Skeleton height={142} />
          </View>
        ) : paths.isError ? (
          <ErrorView message={getUserMessage(paths.error)} onRetry={() => paths.refetch()} />
        ) : visiblePaths.length === 0 ? (
          <Card style={{ padding: 28, alignItems: "center" }}>
            <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: C.accentSurface, alignItems: "center", justifyContent: "center" }}>
              <Feather name="search" size={20} color={C.primary} />
            </View>
            <Txt variant="h4" center style={{ marginTop: 12 }}>No paths in {subject} yet.</Txt>
            <Txt variant="body" color={C.inkSoft} center style={{ marginTop: 6, maxWidth: 340 }}>
              Ask in the Commons what should be covered first, then check back.
            </Txt>
            <Button title="Ask in the Commons" variant="outline" small onPress={() => router.push("/(tabs)/community")} style={{ marginTop: 14 }} />
          </Card>
        ) : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
            {visiblePaths.map((path, index) => (
              <PathCard
                key={path.id}
                path={path}
                index={pathOrder.get(path.id) ?? index}
                progress={enrolled.get(path.slug)}
                wide={wide}
                onOpen={() => router.push(`/learn/${path.slug}`)}
              />
            ))}
          </View>
        )}

        <SectionHeading eyebrow="Studio" title="Other ways to learn" />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {STUDIO.map((item) => (
            <Pressable
              key={item.title}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}: ${item.body}`}
              onPress={() => router.push(item.href)}
              style={({ pressed }) => [
                { flexGrow: 1, width: "47%", minWidth: 140, padding: 14, backgroundColor: C.cream, borderRadius: 14, borderWidth: 1, borderColor: C.line },
                pressed && { backgroundColor: C.hover },
              ]}
            >
              <View style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: C.accentSurface, alignItems: "center", justifyContent: "center" }}>
                <Feather name={item.icon} size={15} color={C.primary} />
              </View>
              <Txt variant="bodyBold" style={{ marginTop: 10 }}>{item.title}</Txt>
              <Txt variant="caption" color={C.muted} style={{ marginTop: 2 }}>{item.body}</Txt>
            </Pressable>
          ))}
        </View>

        <SectionHeading eyebrow="Resource shelf" title="For the lab bench" />
        <View style={{ flexDirection: wide ? "row" : "column", gap: 12, alignItems: "stretch" }}>
          <Card style={{ flex: 1, padding: 18 }}>
            <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt variant="bodyBold">Your cybersecurity shelf</Txt>
                <Txt variant="body" color={C.inkSoft} style={{ marginTop: 4 }}>
                  Reference books for Python, penetration testing, Linux, reverse engineering and assembly.
                </Txt>
              </View>
              <View style={{ width: 36, height: 36, borderRadius: 8, backgroundColor: C.accentSurface, alignItems: "center", justifyContent: "center" }}>
                <Feather name="book-open" size={17} color={C.primary} />
              </View>
            </View>
            {privateLibrary.data?.requiresTerms ? (
              <Txt variant="caption" color={C.muted} style={{ marginTop: 12 }}>
                Accept the current Terms in your private library to open these books.
              </Txt>
            ) : privateLibrary.data?.items.length ? (
              <View style={{ marginTop: 10 }}>
                {Object.entries(bookCategories).map(([category, titles], index) => (
                  <View key={category} style={[{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 7 }, index > 0 && { borderTopWidth: 1, borderTopColor: C.line }]}>
                    <Txt variant="body" style={{ flex: 1 }}>{category}</Txt>
                    <Txt variant="monoSm" color={C.muted}>{titles.length} books</Txt>
                  </View>
                ))}
              </View>
            ) : !user ? (
              <Txt variant="caption" color={C.muted} style={{ marginTop: 12 }}>Sign in to open the private book library.</Txt>
            ) : null}
            <Button title="Open book library" small variant="outline" iconRight="arrow-right" onPress={() => router.push("/library")} style={{ marginTop: 14, alignSelf: "flex-start" }} />
          </Card>
          <Card style={{ flex: 1, padding: 18, backgroundColor: C.accentSoft, borderColor: C.accentSoft }}>
            <Txt variant="label" color={C.primary}>From the mentors</Txt>
            <Txt variant="h4" style={{ marginTop: 8, fontFamily: F.italic }}>
              &quot;Do not wait until you understand everything. Write the smallest thing that runs, then make it better.&quot;
            </Txt>
            <Txt variant="caption" color={C.inkSoft} style={{ marginTop: 10 }}>Victor, club president</Txt>
          </Card>
        </View>

        {!user ? (
          <Card style={{ marginTop: 16, backgroundColor: C.accentSurface, borderWidth: 0 }}>
            <Txt variant="bodyBold">Want to keep your progress?</Txt>
            <Txt variant="body" color={C.inkSoft} style={{ marginTop: 4 }}>
              Sign in to enrol, tick off lessons and earn XP towards Builder and beyond.
            </Txt>
            <Button title="Sign in" small iconRight="arrow-right" onPress={() => router.push("/welcome")} style={{ marginTop: 12, alignSelf: "flex-start" }} />
          </Card>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
