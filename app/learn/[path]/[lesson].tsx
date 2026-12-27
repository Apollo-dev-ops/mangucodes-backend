import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import React, { useState } from "react";
import { Linking, Platform, Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Card, ErrorView, Field, LoadingView, Screen, Txt } from "@/components/kit";
import { Markdown } from "@/components/markdown";
import { RADIUS } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { stripLeadingH1 } from "@/lib/format";
import { trpc } from "@/lib/trpc";

export default function LessonScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const styles = createStyles(C);
  const { path: pathSlug, lesson: lessonSlug } = useLocalSearchParams<{ path: string; lesson: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const [justDone, setJustDone] = useState(false);
  const query = trpc.learn.lesson.useQuery(
    { pathSlug: pathSlug ?? "", lessonSlug: lessonSlug ?? "" },
    { enabled: Boolean(pathSlug && lessonSlug) },
  );
  const me = trpc.profile.me.useQuery(undefined, { enabled: Boolean(user) });
  const [videoDraft, setVideoDraft] = useState("");
  const setVideo = trpc.learn.setVideo.useMutation({
    onSuccess: () => void utils.learn.lesson.invalidate({ pathSlug, lessonSlug }),
  });
  const complete = trpc.learn.completeLesson.useMutation({
    onSuccess: (result) => {
      if (!result.alreadyDone) {
        setJustDone(true);
        if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      utils.learn.lesson.invalidate({ pathSlug, lessonSlug });
      utils.learn.path.invalidate({ slug: pathSlug });
      utils.learn.myLearning.invalidate();
      utils.home.dashboard.invalidate();
    },
  });

  if (query.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView label="Opening lesson" />
      </Screen>
    );
  }
  if (query.isError || !query.data) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(query.error, "This lesson could not be found.")} onRetry={() => query.refetch()} />
      </Screen>
    );
  }

  const { lesson, path, prev, next, done } = query.data;

  const markDone = async () => {
    if (!user) {
      router.push("/welcome");
      return;
    }
    if (!done) await complete.mutateAsync({ pathId: path.id, lessonId: lesson.id });
  };

  return (
    <Screen responsive={responsive}>
      <BackBar
        right={
          <Txt variant="monoSm" color={C.muted}>
            {lesson.estMinutes} MIN READ
          </Txt>
        }
      />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 130 }} showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.cobalt}>{path.title.toUpperCase()}</Txt>
        <Txt variant="display" style={{ marginTop: 7 }}>{lesson.title}</Txt>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 10 }}>
          <View style={{ width: 20, height: 1, backgroundColor: C.lineDark }} />
          <Txt variant="monoSm" color={C.faint}>LESSON · {lesson.estMinutes} MINUTES</Txt>
        </View>

        {lesson.videoUrl ? (
          <View style={{ marginTop: 18 }}>
            <LessonVideo url={lesson.videoUrl} provider={lesson.videoProvider} />
          </View>
        ) : null}

        <View style={{ marginTop: 24 }}>
          <Markdown content={stripLeadingH1(lesson.content)} />
        </View>

        {me.data?.profile.staffRole === "mentor" ? (
          <Card style={{ marginTop: 20, gap: 8 }}>
            <Txt variant="label" color={C.cobalt}>MENTOR TOOL</Txt>
            <Txt variant="caption" color={C.muted}>
              Attach one video to this lesson. Use a YouTube link, a Vimeo link, or a direct MP4 or WebM file.
            </Txt>
            <Field label="Video link" value={videoDraft} onChangeText={setVideoDraft} placeholder={lesson.videoUrl ?? "https://"} autoCapitalize="none" />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button
                title="Save video"
                small
                loading={setVideo.isPending}
                onPress={() => setVideo.mutate({ lessonId: lesson.id, videoUrl: videoDraft.trim() })}
                style={{ flex: 1 }}
              />
              {lesson.videoUrl ? (
                <Button title="Remove" variant="outline" small onPress={() => setVideo.mutate({ lessonId: lesson.id, videoUrl: "" })} loading={setVideo.isPending} />
              ) : null}
            </View>
            {setVideo.isError ? <Txt variant="caption" color={C.red}>{getUserMessage(setVideo.error)}</Txt> : null}
          </Card>
        ) : null}

        {justDone || done ? (
          <Card tone="lime" style={{ marginTop: 24, borderColor: C.ink }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: C.cobalt, alignItems: "center", justifyContent: "center" }}>
                <Feather name="check" size={17} color={C.white} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyBold">{justDone ? "Lesson complete. +25 XP" : "You have completed this lesson."}</Txt>
                <Txt variant="caption" color={C.inkSoft} style={{ marginTop: 2 }}>Keep the streak alive. One small step counts.</Txt>
              </View>
            </View>
          </Card>
        ) : null}

        <View style={{ flexDirection: "row", gap: 8, marginTop: 26 }}>
          {prev ? (
            <Pressable onPress={() => router.replace(`/learn/${path.slug}/${prev.slug}`)} style={({ pressed }) => [styles.sideButton, pressed && { opacity: 0.7 }]}>
              <Feather name="arrow-left" size={16} color={C.ink} />
              <View style={{ flex: 1 }}>
                <Txt variant="label" color={C.faint}>PREVIOUS</Txt>
                <Txt variant="caption" numberOfLines={1}>{prev.title}</Txt>
              </View>
            </Pressable>
          ) : null}
          {next ? (
            <Pressable onPress={() => router.replace(`/learn/${path.slug}/${next.slug}`)} style={({ pressed }) => [styles.sideButton, { alignItems: "flex-end" }, pressed && { opacity: 0.7 }]}>
              <View style={{ flex: 1, alignItems: "flex-end" }}>
                <Txt variant="label" color={C.faint}>NEXT</Txt>
                <Txt variant="caption" numberOfLines={1}>{next.title}</Txt>
              </View>
              <Feather name="arrow-right" size={16} color={C.ink} />
            </Pressable>
          ) : null}
        </View>

        <View style={{ marginTop: 20, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 14 }}>
          <Txt variant="monoSm" color={C.faint} center>WRITTEN BY MANGUCODES MENTORS · EDITED IN THE LAB</Txt>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Button
            title={done ? "Completed" : user ? "Mark complete" : "Sign in to track"}
            variant={done ? "outline" : "lime"}
            icon={done ? "check" : user ? "check-circle" : "log-in"}
            onPress={markDone}
            loading={complete.isPending}
            disabled={Boolean(done)}
            style={{ flex: 1 }}
          />
          {next ? (
            <Pressable onPress={() => router.replace(`/learn/${path.slug}/${next.slug}`)} style={styles.nextButton}>
              <Feather name="arrow-right" size={20} color={C.onAccent} />
            </Pressable>
          ) : null}
        </View>
      </View>
    </Screen>
  );
}

function LessonVideo({ url, provider }: { url: string; provider: string | null }) {
  const C = useDesignColors();
  const embedded = provider === "file";
  const player = useVideoPlayer(embedded ? url : null, (instance) => {
    instance.loop = false;
  });
  if (embedded) {
    return (
      <View style={{ borderRadius: RADIUS.md, overflow: "hidden", backgroundColor: C.code }}>
        <VideoView player={player} style={{ width: "100%", aspectRatio: 16 / 9 }} nativeControls contentFit="contain" />
      </View>
    );
  }
  return (
    <Card style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: C.cobaltSoft, alignItems: "center", justifyContent: "center" }}>
        <Feather name="play" size={18} color={C.cobalt} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt variant="bodyBold">Lesson video</Txt>
        <Txt variant="monoSm" color={C.faint}>{(provider ?? "external").toUpperCase()} · OPENS IN A NEW TAB</Txt>
      </View>
      <Button title="Watch" variant="outline" small onPress={() => { void Linking.openURL(url); }} />
    </Card>
  );
}

const createStyles = (C: ReturnType<typeof useDesignColors>) => ({
  sideButton: {
    flex: 1,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 8,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: RADIUS.md,
    padding: 12,
    backgroundColor: C.cream,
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
  nextButton: {
    width: 52,
    height: 52,
    borderRadius: RADIUS.md,
    backgroundColor: C.lime,
    borderWidth: 1,
    borderColor: C.ink,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
});
