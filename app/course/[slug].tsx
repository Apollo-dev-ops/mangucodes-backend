import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import { useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, ErrorView, LoadingView, ProgressBar, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function CourseDetailScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const query = trpc.courses.detail.useQuery({ slug: slug ?? "" }, { enabled: Boolean(slug) });
  const enroll = trpc.courses.enroll.useMutation({
    onSuccess: () => {
      void utils.courses.detail.invalidate({ slug });
      void utils.courses.myCourses.invalidate();
    },
  });
  const unenroll = trpc.courses.unenroll.useMutation({
    onSuccess: () => {
      void utils.courses.detail.invalidate({ slug });
      void utils.courses.myCourses.invalidate();
    },
  });

  if (query.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView label="Opening course" />
      </Screen>
    );
  }
  if (query.isError || !query.data) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(query.error, "This course could not be found.")} onRetry={() => query.refetch()} />
      </Screen>
    );
  }

  const { course, instructor, paths, enrolled, progress, isOwner } = query.data;
  const percent = progress.total ? (progress.done / progress.total) * 100 : 0;

  return (
    <Screen responsive={responsive}>
      <BackBar right={<Chip label={course.status.toUpperCase()} tone={course.status === "published" ? "success" : "warning"} />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.primary}>{course.level.toUpperCase()} · COURSE</Txt>
        <Txt variant="display" style={{ marginTop: 6 }}>{course.title}</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 8 }}>{course.summary}</Txt>
        {course.description ? <Txt variant="caption" color={C.muted} style={{ marginTop: 10, lineHeight: 20 }}>{course.description}</Txt> : null}

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 14 }}>
          <Txt variant="monoSm" color={C.faint}>BY @{instructor.username}</Txt>
          <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: C.line }} />
          <Txt variant="monoSm" color={C.faint}>{paths.length} PATHS</Txt>
          <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: C.line }} />
          <Txt variant="monoSm" color={C.faint}>{progress.total} LESSONS</Txt>
        </View>

        <Card style={{ marginTop: 16 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Txt variant="label" color={C.muted}>YOUR PROGRESS</Txt>
            <Txt variant="monoSm" color={C.ink}>{progress.done}/{progress.total}</Txt>
          </View>
          <View style={{ marginTop: 9 }}>
            <ProgressBar value={percent} height={6} />
          </View>
          {user ? (
            <Button
              title={enrolled ? (isOwner ? "You teach this course" : "Leave course") : "Enrol in this course"}
              variant={enrolled ? "outline" : "primary"}
              icon={enrolled ? "log-out" : "plus"}
              onPress={() =>
                enrolled
                  ? unenroll.mutate({ courseId: course.id })
                  : enroll.mutate({ courseId: course.id })
              }
              loading={enroll.isPending || unenroll.isPending}
              disabled={isOwner && enrolled}
              style={{ marginTop: 12 }}
            />
          ) : (
            <Button title="Sign in to enrol" icon="log-in" variant="outline" onPress={() => router.push("/welcome")} style={{ marginTop: 12 }} />
          )}
        </Card>

        {isOwner ? (
          <Button title="Edit this course" variant="outline" icon="edit-3" onPress={() => router.push(`/course-builder?slug=${course.slug}`)} style={{ marginTop: 10 }} />
        ) : null}

        <Txt variant="label" color={C.muted} style={{ marginTop: 24, marginBottom: 10 }}>CURRICULUM</Txt>
        {paths.length === 0 ? (
          <Txt variant="caption" color={C.faint}>This course has no paths yet.</Txt>
        ) : (
          <View style={{ gap: 10 }}>
            {paths.map((path, index) => (
              <Card key={path.id} style={{ padding: 14 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
                  <View style={{ width: 26, height: 26, borderRadius: 8, backgroundColor: C.accentSurface, alignItems: "center", justifyContent: "center" }}>
                    <Txt variant="monoSm" color={C.primary}>{String(index + 1).padStart(2, "0")}</Txt>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyBold">{path.title}</Txt>
                    <Txt variant="monoSm" color={C.faint}>{path.lessons.length} LESSONS · {path.estHours}H</Txt>
                  </View>
                  <Pressable accessibilityRole="link" accessibilityLabel={`Open ${path.title}`} onPress={() => router.push(`/learn/${path.slug}`)} hitSlop={8} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
                    <Feather name="arrow-up-right" size={17} color={C.ink} />
                  </Pressable>
                </View>
                {path.lessons.length ? (
                  <View style={{ gap: 2, marginTop: 8 }}>
                    {path.lessons.map((lesson) => (
                      <Pressable key={lesson.id} accessibilityRole="link" onPress={() => router.push(`/learn/${path.slug}/${lesson.slug}`)} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8 }}>
                        <Feather name={lesson.done ? "check-circle" : lesson.hasVideo ? "play-circle" : "circle"} size={14} color={lesson.done ? C.green : lesson.hasVideo ? C.primary : C.line} />
                        <Txt variant="caption" style={{ flex: 1 }} numberOfLines={1}>{lesson.title}</Txt>
                        <Txt variant="monoSm" color={C.faint}>{lesson.estMinutes}M</Txt>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </Card>
            ))}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}
