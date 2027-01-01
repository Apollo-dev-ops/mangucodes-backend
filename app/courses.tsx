import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, EmptyState, ErrorView, Screen, SectionHeader, Skeleton, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

const LEVEL_TONE: Record<string, "success" | "warning" | "danger"> = {
  beginner: "success",
  intermediate: "warning",
  advanced: "danger",
};

export default function CoursesScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const list = trpc.courses.list.useQuery();
  const mine = trpc.courses.mine.useQuery(undefined, { enabled: Boolean(user) });
  const enrolled = trpc.courses.myCourses.useQuery(undefined, { enabled: Boolean(user) });

  return (
    <Screen responsive={responsive}>
      <BackBar right={<Chip label="LEARNING STUDIO" tone="primary" />} />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40, width: "100%", maxWidth: 960, alignSelf: "center" }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={list.isRefetching}
            onRefresh={() => {
              void list.refetch();
              if (user) {
                void mine.refetch();
                void enrolled.refetch();
              }
            }}
            tintColor={C.primary}
          />
        }
      >
        <Txt variant="label" color={C.primary} style={{ marginTop: 8 }}>COURSES</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>A full programme.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6, maxWidth: 560 }}>
          Courses join learning paths into one order. Finish a path, then move to the next.
        </Txt>

        <Button title="Build a course" icon="plus" variant="primary" onPress={() => router.push("/course-builder")} style={{ marginTop: 16, alignSelf: "flex-start" }} />

        {user && enrolled.data?.length ? (
          <>
            <SectionHeader label="YOUR COURSES" title="Enrolled" />
            <View style={{ gap: 8 }}>
              {enrolled.data.map((course) => (
                <Pressable key={course.id} onPress={() => router.push(`/course/${course.slug}`)}>
                  <Card style={{ padding: 13, flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <Feather name="award" size={17} color={C.primary} />
                    <View style={{ flex: 1 }}>
                      <Txt variant="bodyBold" numberOfLines={1}>{course.title}</Txt>
                      <Txt variant="monoSm" color={C.faint}>{course.level.toUpperCase()} · {course.status.toUpperCase()}</Txt>
                    </View>
                    <Feather name="chevron-right" size={16} color={C.faint} />
                  </Card>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}

        {user && mine.data?.length ? (
          <>
            <SectionHeader label="YOURS" title="Courses you teach" />
            <View style={{ gap: 8 }}>
              {mine.data.map((course) => (
                <Pressable key={course.id} onPress={() => router.push(`/course/${course.slug}`)}>
                  <Card style={{ padding: 13, flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <Feather name="edit-3" size={17} color={C.muted} />
                    <View style={{ flex: 1 }}>
                      <Txt variant="bodyBold" numberOfLines={1}>{course.title}</Txt>
                      <Txt variant="monoSm" color={C.faint}>{course.pathCount} PATHS · {course.status.toUpperCase()}</Txt>
                    </View>
                    <Feather name="chevron-right" size={16} color={C.faint} />
                  </Card>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}

        <SectionHeader label="CATALOGUE" title="Published courses" />
        {list.isLoading ? (
          <View style={{ gap: 10 }}>
            <Skeleton height={110} />
            <Skeleton height={110} />
          </View>
        ) : list.isError ? (
          <ErrorView message={getUserMessage(list.error)} onRetry={() => list.refetch()} />
        ) : !list.data?.length ? (
          <EmptyState icon="award" title="No courses yet" body="A mentor can build the first course from learning paths." action="Build a course" onAction={() => router.push("/course-builder")} />
        ) : (
          <View style={{ gap: 10 }}>
            {list.data.map((course) => (
              <Pressable key={course.id} onPress={() => router.push(`/course/${course.slug}`)}>
                <Card style={{ padding: 15 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <Txt variant="label" color={C.primary}>{course.level.toUpperCase()}</Txt>
                    <Chip label={`${course.pathCount} PATHS`} tone={LEVEL_TONE[course.level] ?? "default"} />
                  </View>
                  <Txt variant="heading" style={{ marginTop: 7 }}>{course.title}</Txt>
                  <Txt variant="caption" color={C.muted} numberOfLines={2} style={{ marginTop: 4 }}>{course.summary}</Txt>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 10 }}>
                    <Txt variant="monoSm" color={C.faint}>{course.lessonCount} LESSONS</Txt>
                    <Txt variant="monoSm" color={C.faint}>{course.enrolledCount} ENROLLED</Txt>
                    <View style={{ flex: 1 }} />
                    <Txt variant="monoSm" color={C.primary}>@{course.instructor.username}</Txt>
                  </View>
                </Card>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}
