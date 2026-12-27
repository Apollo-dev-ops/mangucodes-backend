import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { startTransition, useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, Field, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

type Level = "beginner" | "intermediate" | "advanced";

export default function CourseBuilderScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug?: string }>();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const existing = trpc.courses.detail.useQuery({ slug: slug ?? "" }, { enabled: Boolean(slug) });
  const paths = trpc.learn.paths.useQuery();
  const [courseId, setCourseId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [level, setLevel] = useState<Level>("beginner");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const course = existing.data?.course;
    if (!course) return;
    startTransition(() => {
      setCourseId(course.id);
      setTitle(course.title);
      setSummary(course.summary);
      setDescription(course.description ?? "");
      setLevel(course.level);
    });
  }, [existing.data?.course]);

  const create = trpc.courses.create.useMutation();
  const update = trpc.courses.update.useMutation();
  const attach = trpc.courses.attachPath.useMutation();
  const detach = trpc.courses.detachPath.useMutation();
  const publish = trpc.courses.publish.useMutation();
  const submitReview = trpc.courses.submitForReview.useMutation();
  const approve = trpc.courses.approve.useMutation();

  const refresh = () => {
    void utils.courses.mine.invalidate();
    if (slug) void utils.courses.detail.invalidate({ slug });
  };

  if (!user) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24, alignItems: "center" }}>
          <Txt variant="heading">Sign in to build a course</Txt>
          <Button title="Sign in to continue" onPress={() => router.push("/welcome")} style={{ marginTop: 16 }} />
        </View>
      </Screen>
    );
  }

  if (slug && existing.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView />
      </Screen>
    );
  }

  const attached = new Set((existing.data?.paths ?? []).map((path) => path.id));
  const status = existing.data?.course.status ?? "draft";
  const isPublished = status === "published";
  const inReview = status === "review";
  const canApprove = Boolean(existing.data?.canApprove);

  const save = async () => {
    setError(null);
    setNotice(null);
    if (title.trim().length < 3) return setError("The title is too short.");
    if (summary.trim().length < 10) return setError("Write a summary of at least 10 characters.");
    try {
      if (courseId) {
        await update.mutateAsync({ id: courseId, title: title.trim(), summary: summary.trim(), description: description.trim(), level });
        setNotice("Course details saved.");
        refresh();
      } else {
        const result = await create.mutateAsync({ title: title.trim(), summary: summary.trim(), description: description.trim(), level });
        setCourseId(result.id);
        refresh();
        setNotice("Draft created. Add learning paths, then publish.");
        router.setParams({ slug: result.slug });
      }
    } catch (mutationError) {
      setError(getUserMessage(mutationError, "Could not save the course."));
    }
  };

  return (
    <Screen responsive={responsive}>
      <BackBar right={<Chip label={isPublished ? "PUBLISHED" : inReview ? "IN REVIEW" : "DRAFT"} tone={isPublished ? "success" : "warning"} />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 48 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.cobalt} style={{ marginTop: 8 }}>COURSE BUILDER</Txt>
        <Txt variant="title" style={{ marginTop: 4 }}>{courseId ? "Edit course" : "New course"}</Txt>

        <View style={{ gap: 12, marginTop: 18 }}>
          <Field label="Title" value={title} onChangeText={setTitle} placeholder="Backend engineering, start to finish" />
          <Field label="Summary" value={summary} onChangeText={setSummary} placeholder="One sentence that says what the learner can do" />
          <Field label="Description" value={description} onChangeText={setDescription} placeholder="Who it is for, what it covers, how long it takes" multiline style={{ height: 110 }} />
          <Txt variant="label" color={C.muted}>LEVEL</Txt>
          <View style={{ flexDirection: "row", gap: 7, flexWrap: "wrap" }}>
            {(["beginner", "intermediate", "advanced"] as Level[]).map((item) => (
              <Chip key={item} label={item} active={level === item} onPress={() => setLevel(item)} />
            ))}
          </View>
        </View>

        {error ? <Txt variant="caption" color={C.red} style={{ marginTop: 12 }}>{error}</Txt> : null}
        {notice ? <Txt variant="caption" color={C.green} style={{ marginTop: 12 }}>{notice}</Txt> : null}
        <Button title={courseId ? "Save details" : "Create draft"} variant="lime" icon="check" onPress={save} loading={create.isPending || update.isPending} style={{ marginTop: 16 }} />

        <Card style={{ marginTop: 22 }}>
          <Txt variant="label" color={C.cobalt}>LEARNING PATHS</Txt>
          <Txt variant="caption" color={C.muted} style={{ marginTop: 4 }}>
            {courseId ? "Tap a path to add it or remove it. The order follows the taps." : "Create the draft first. Then add learning paths."}
          </Txt>
          <View style={{ marginTop: 12, gap: 6 }}>
            {(paths.data ?? []).map((path) => {
              const on = attached.has(path.id);
              return (
                <Pressable
                  key={path.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  disabled={!courseId}
                  onPress={() => {
                    if (!courseId) return;
                    const action = on ? detach : attach;
                    action.mutate({ courseId, pathId: path.id }, {
                      onSuccess: () => {
                        refresh();
                        if (slug) void utils.courses.detail.invalidate({ slug });
                      },
                      onError: (mutationError) => setError(getUserMessage(mutationError)),
                    });
                  }}
                  style={{ flexDirection: "row", alignItems: "center", gap: 9, paddingVertical: 10, opacity: courseId ? 1 : 0.5 }}
                >
                  <Feather name={on ? "check-square" : "square"} size={17} color={on ? C.cobalt : C.line} />
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyBold" numberOfLines={1}>{path.title}</Txt>
                    <Txt variant="monoSm" color={C.faint}>{path.lessonsCount} LESSONS · {path.subject.toUpperCase()}</Txt>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </Card>

        {courseId && !isPublished && !inReview ? (
          <Button
            title="Submit for review"
            variant="outline"
            icon="send"
            onPress={() => {
              submitReview.mutate(
                { id: courseId },
                {
                  onSuccess: () => {
                    setNotice("Course sent for review. A mentor or administrator can approve it.");
                    refresh();
                    if (slug) void utils.courses.detail.invalidate({ slug });
                  },
                  onError: (mutationError) => setError(getUserMessage(mutationError)),
                },
              );
            }}
            loading={submitReview.isPending}
            style={{ marginTop: 10 }}
          />
        ) : null}

        {courseId && inReview && canApprove ? (
          <Button
            title="Approve and publish"
            variant="lime"
            icon="check-circle"
            style={{ marginTop: 18 }}
            onPress={() => {
              approve.mutate(
                { id: courseId },
                {
                  onSuccess: () => {
                    setNotice("Course approved and published.");
                    refresh();
                    if (slug) void utils.courses.detail.invalidate({ slug });
                  },
                  onError: (mutationError) => setError(getUserMessage(mutationError)),
                },
              );
            }}
            loading={approve.isPending}
          />
        ) : null}

        {courseId ? (
          <Button
            title={isPublished ? "Unpublish course" : "Publish course"}
            variant={isPublished ? "outline" : "primary"}
            icon={isPublished ? "eye-off" : "send"}
            onPress={() => {
              publish.mutate(
                { id: courseId, published: !isPublished },
                {
                  onSuccess: (result) => {
                    setNotice(result.status === "published" ? "Course published." : "Course moved back to draft.");
                    refresh();
                    if (slug) void utils.courses.detail.invalidate({ slug });
                  },
                  onError: (mutationError) => setError(getUserMessage(mutationError)),
                },
              );
            }}
            loading={publish.isPending}
            style={{ marginTop: 18 }}
          />
        ) : null}

        {slug ? (
          <Button title="Open the course page" variant="outline" icon="arrow-up-right" onPress={() => router.push(`/course/${slug}`)} style={{ marginTop: 10 }} />
        ) : null}
      </ScrollView>
    </Screen>
  );
}
