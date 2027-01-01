import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { RADIUS } from "@/constants/design";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, ErrorView, LoadingView, ProgressBar, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/components/toast-provider";
import { trpc } from "@/lib/trpc";

export default function PathScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const styles = createStyles(C);
  const { path: pathSlug } = useLocalSearchParams<{ path: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const toast = useToast();
  const query = trpc.learn.path.useQuery({ slug: pathSlug ?? "" }, { enabled: Boolean(pathSlug) });
  const enroll = trpc.learn.enroll.useMutation({
    onSuccess: () => {
      utils.learn.path.invalidate({ slug: pathSlug });
      utils.learn.myLearning.invalidate();
      toast.show("Enrolled in path", "success");
    },
  });

  if (query.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView label="Opening path" />
      </Screen>
    );
  }
  if (query.isError || !query.data) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(query.error, "This path could not be found.")} onRetry={() => query.refetch()} />
      </Screen>
    );
  }

  const data = query.data;
  const accent = C.primary;
  const next = data.lessons.find((lesson) => !lesson.done) ?? data.lessons[0];

  return (
    <Screen responsive={responsive}>
      <BackBar right={<Chip label={`${data.lessons.length} LESSONS`} tone="primary" />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 120 }} showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.primary}>{data.subject} · {data.difficulty.toUpperCase()}</Txt>
        <Txt variant="display" style={{ marginTop: 6 }}>{data.title}</Txt>
        <Txt variant="body" color={C.inkSoft} style={{ marginTop: 10, lineHeight: 23 }}>{data.description}</Txt>

        <View style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
          <View style={styles.metaBox}>
            <Feather name="clock" size={14} color={C.ink} />
            <Txt variant="monoSm">{data.estHours} hours</Txt>
          </View>
          <View style={styles.metaBox}>
            <Feather name="users" size={14} color={C.ink} />
            <Txt variant="monoSm">{data.enrolledCount} enrolled</Txt>
          </View>
          <View style={styles.metaBox}>
            <Feather name="check-circle" size={14} color={C.ink} />
            <Txt variant="monoSm">{data.completedCount} done</Txt>
          </View>
        </View>

        {data.objectives ? (
          <Card style={{ marginTop: 18 }}>
            <Txt variant="label" color={C.primary}>WHAT YOU WILL LEARN</Txt>
            <View style={{ gap: 7, marginTop: 9 }}>
              {data.objectives.split(",").map((objective) => (
                <View key={objective} style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }}>
                  <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: accent, marginTop: 8 }} />
                  <Txt variant="body" style={{ flex: 1, lineHeight: 21 }}>{objective.trim()}</Txt>
                </View>
              ))}
            </View>
          </Card>
        ) : null}

        <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginTop: 24, marginBottom: 10 }}>
          <Txt variant="heading">Lessons</Txt>
          {data.enrolled ? (
            <View style={{ alignItems: "flex-end" }}>
              <Txt variant="monoSm" color={C.muted}>{data.completedCount}/{data.lessons.length} COMPLETE</Txt>
              <View style={{ width: 100, marginTop: 5 }}>
                <ProgressBar value={(data.completedCount / Math.max(1, data.lessons.length)) * 100} color={accent} height={4} />
              </View>
            </View>
          ) : null}
        </View>

        <Card style={{ padding: 0 }}>
          {data.lessons.map((lesson, index) => (
            <Pressable
              key={lesson.id}
              onPress={() => router.push(`/learn/${data.slug}/${lesson.slug}`)}
              style={({ pressed }) => [styles.lessonRow, index > 0 && { borderTopWidth: 1, borderTopColor: C.line }, pressed && { backgroundColor: C.paper }]}
            >
              <View style={[styles.lessonNum, lesson.done && { backgroundColor: C.primary, borderColor: C.primary }]}>
                {lesson.done ? <Feather name="check" size={13} color={C.onAccent} /> : <Txt variant="monoSm" color={C.muted}>{String(index + 1).padStart(2, "0")}</Txt>}
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyBold" numberOfLines={2}>{lesson.title}</Txt>
                <Txt variant="monoSm" color={C.faint} style={{ marginTop: 2 }}>{lesson.estMinutes} MIN</Txt>
              </View>
              <Feather name="chevron-right" size={15} color={C.faint} />
            </Pressable>
          ))}
        </Card>

        <Card style={{ marginTop: 18, backgroundColor: C.accentSurface, borderWidth: 0 }}>
          <Txt variant="label" color={C.primary}>THE CLUB RULE</Txt>
          <Txt variant="body" color={C.ink} style={{ marginTop: 6, lineHeight: 22 }}>
            Finish a lesson, then explain it to the person next to you. If you cannot explain it simply, go back one section.
          </Txt>
        </Card>
      </ScrollView>

      <View style={styles.footer}>
        {user ? (
          <Button
            title={data.enrolled ? (next?.done ? "Review the path" : `Continue: ${next?.title ?? "lesson"}`) : "Start this path"}
            variant="primary"
            icon="arrow-right"
            loading={enroll.isPending}
            onPress={async () => {
              if (!data.enrolled) await enroll.mutateAsync({ pathId: data.id });
              if (next) router.push(`/learn/${data.slug}/${next.slug}`);
            }}
          />
        ) : (
          <Button title="Sign in to track progress" icon="log-in" onPress={() => router.push("/welcome")} />
        )}
      </View>
    </Screen>
  );
}

const createStyles = (C: ReturnType<typeof useDesignColors>) => ({
  metaBox: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 5,
    backgroundColor: C.cream,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  lessonRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 12, paddingHorizontal: 14, paddingVertical: 13 },
  lessonNum: {
    width: 32,
    height: 32,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.paper,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  footer: {
    position: "absolute" as const,
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 22,
    backgroundColor: C.cream,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
});
