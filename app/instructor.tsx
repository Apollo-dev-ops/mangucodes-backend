import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Badge, Button, Card, EmptyState, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { StatGrid } from "@/components/platform/bits";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

function EnrolmentBars({ data }: { data: { date: string; enrolled: number }[] }) {
  const C = useDesignColors();
  const max = Math.max(1, ...data.map((item) => item.enrolled));
  return (
    <Card style={{ gap: 8 }}>
      <Txt variant="bodyBold">Enrolments in the last 14 days</Txt>
      {data.map((item) => (
        <View key={item.date} style={{ flexDirection: "row", alignItems: "center", gap: 8 }} accessibilityLabel={`${item.date}: ${item.enrolled} enrolments`}>
          <Txt variant="caption" color={C.muted} style={{ width: 82 }}>{item.date.slice(5)}</Txt>
          <View style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: C.subtle, overflow: "hidden" }}>
            <View style={{ width: `${Math.max(item.enrolled > 0 ? 4 : 0, (item.enrolled / max) * 100)}%`, height: 8, borderRadius: 4, backgroundColor: C.cobalt }} />
          </View>
          <Txt variant="caption" color={C.ink} style={{ width: 30, textAlign: "right" }}>{item.enrolled}</Txt>
        </View>
      ))}
    </Card>
  );
}

export default function InstructorScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const gutter = responsive.horizontalGutter;
  const overview = trpc.courses.instructorOverview.useQuery(undefined, { enabled: Boolean(user), retry: false });
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const courses = overview.data?.courses ?? [];
  useEffect(() => {
    if (selectedId === null && courses.length > 0) setSelectedId(courses[0].id);
  }, [courses, selectedId]);
  const analytics = trpc.courses.courseAnalytics.useQuery(
    { courseId: selectedId as number },
    { enabled: Boolean(user) && Boolean(selectedId), retry: false },
  );

  if (!user && typeof window === "undefined") { 
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <EmptyState icon="lock" title="Sign in to see your teaching dashboard." action="Sign in" onAction={() => router.push("/welcome")} />
      </Screen>
    );
  }

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40, gap: 16 }}>
        <View>
          <Txt variant="caption" color={C.cobalt}>Teaching</Txt>
          <Txt variant="display" style={{ marginTop: 4 }}>Instructor dashboard.</Txt>
          <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>
            Only your own courses appear here, with real enrolment and lesson completion data.
          </Txt>
          <View style={{ flexDirection: "row", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
            <Button title="Open course builder" small variant="outline" onPress={() => router.push("/course-builder" as any)} accessibilityLabel="Open course builder" />
            <Button title="Browse courses" small variant="outline" onPress={() => router.push("/courses" as any)} accessibilityLabel="Browse courses" />
          </View>
        </View>

        {overview.isLoading ? <LoadingView label="Loading your courses" /> : null}
        {overview.isError ? <ErrorView message="Could not load your teaching dashboard." onRetry={() => overview.refetch()} /> : null}

        {overview.data ? (
          <>
            <StatGrid
              items={[
                { label: "Your courses", value: overview.data.totals.courses },
                { label: "Published", value: overview.data.totals.published },
                { label: "Enrolments", value: overview.data.totals.enrollments },
                { label: "Completion rate", value: `${overview.data.totals.completionRate}%`, hint: "Completed lessons out of possible" },
              ]}
            />

            {courses.length === 0 ? (
              <EmptyState icon="book" title="You have no courses yet." body="Create a course in the course builder to see analytics." action="Open course builder" onAction={() => router.push("/course-builder" as any)} />
            ) : (
              <>
                <View style={{ gap: 8 }}>
                  <Txt variant="bodyBold">Your courses</Txt>
                  {courses.map((course) => (
                    <Pressable
                      key={course.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: selectedId === course.id }}
                      accessibilityLabel={`Show analytics for ${course.title}`}
                      onPress={() => setSelectedId(course.id)}
                    >
                      <Card style={{ padding: 12, gap: 6, backgroundColor: selectedId === course.id ? C.subtle : undefined }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <Txt variant="bodyBold" style={{ flex: 1, minWidth: 140 }}>{course.title}</Txt>
                          <Badge label={course.status} tone={course.status === "published" ? "success" : course.status === "review" ? "warning" : "default"} />
                        </View>
                        <Txt variant="caption" color={C.muted}>
                          {course.enrolledCount} enrolled / {course.lessonCount} lessons / {course.completionRate}% completion
                        </Txt>
                        <View style={{ flexDirection: "row", gap: 8 }}>
                          <Button title="Open course" small variant="outline" onPress={() => router.push(`/course/${course.slug}` as any)} accessibilityLabel={`Open course ${course.title}`} />
                          <Button title="Edit" small variant="outline" onPress={() => router.push(`/course-builder?slug=${course.slug}` as any)} accessibilityLabel={`Edit course ${course.title}`} />
                        </View>
                      </Card>
                    </Pressable>
                  ))}
                </View>

                {selectedId ? (
                  analytics.isLoading ? <LoadingView label="Loading course analytics" /> : analytics.isError ? (
                    <ErrorView message="Could not load course analytics." onRetry={() => analytics.refetch()} />
                  ) : analytics.data ? (
                    <View style={{ gap: 12 }}>
                      <Txt variant="bodyBold">Lesson completion for {analytics.data.course.title}</Txt>
                      <Card style={{ padding: 12, gap: 6 }}>
                        <Txt variant="caption" color={C.muted}>Enrolled learners: {analytics.data.enrolledCount}</Txt>
                        {analytics.data.lessons.length === 0 ? (
                          <Txt variant="caption" color={C.muted}>No published lessons in this course yet.</Txt>
                        ) : (
                          analytics.data.lessons.map((lesson) => (
                            <View key={lesson.id} style={{ gap: 4 }} accessibilityLabel={`${lesson.title}: ${lesson.completions} completions, ${lesson.rate} percent`}>
                              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                                <Txt variant="body" style={{ flex: 1 }}>{lesson.title}</Txt>
                                <Txt variant="caption" color={C.muted}>{lesson.completions} / {lesson.rate}%</Txt>
                              </View>
                              <View style={{ height: 6, borderRadius: 3, backgroundColor: C.subtle, overflow: "hidden" }}>
                                <View style={{ width: `${Math.min(100, lesson.rate)}%`, height: 6, borderRadius: 3, backgroundColor: C.cobalt }} />
                              </View>
                            </View>
                          ))
                        )}
                      </Card>
                      <EnrolmentBars data={analytics.data.dailyEnrollments} />
                    </View>
                  ) : null
                ) : null}
              </>
            )}
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
