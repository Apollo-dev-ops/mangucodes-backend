import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import * as WebBrowser from "expo-web-browser";
import React, { useState } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, EmptyState, ErrorView, Field, Screen, SectionHeader, Skeleton, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { useToast } from "@/components/toast-provider";
import { trpc } from "@/lib/trpc";

function openLink(url: string) {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  WebBrowser.openBrowserAsync(url).catch(() => {});
}

function formatStart(value: Date | string) {
  const date = new Date(value);
  return date.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export default function KahootScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const sessions = trpc.kahoot.sessions.useQuery();
  const quizzes = trpc.kahoot.quizzes.useQuery();
  const mine = trpc.kahoot.mySessions.useQuery(undefined, { enabled: Boolean(user) });
  const createQuiz = trpc.kahoot.createQuiz.useMutation();
  const schedule = trpc.kahoot.schedule.useMutation();
  const toast = useToast();
  const register = trpc.kahoot.register.useMutation({ onSuccess: () => { void utils.kahoot.sessions.invalidate(); toast.show("Registered for session", "success"); } });
  const unregister = trpc.kahoot.unregister.useMutation({ onSuccess: () => { void utils.kahoot.sessions.invalidate(); toast.show("Left the session", "success"); } });

  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [url, setUrl] = useState("");
  const [level, setLevel] = useState<"beginner" | "intermediate" | "advanced">("beginner");
  const [format, setFormat] = useState<"live" | "self_paced">("live");
  const [quizId, setQuizId] = useState<number | null>(null);
  const [startsAt, setStartsAt] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refreshQuizzes = () => {
    void utils.kahoot.quizzes.invalidate();
    void utils.kahoot.mySessions.invalidate();
  };

  const submitQuiz = async () => {
    setError(null);
    setNotice(null);
    if (title.trim().length < 3) return setError("Give the quiz a title of at least 3 characters.");
    if (!/^https:\/\//.test(url.trim())) return setError("Paste the https link to the quiz on Kahoot.");
    try {
      const result = await createQuiz.mutateAsync({
        title: title.trim(),
        topic: topic.trim() || "general",
        url: url.trim(),
        level,
        format,
      });
      setQuizId(result.id);
      setTitle("");
      setTopic("");
      setUrl("");
      setNotice("Quiz added. Pick a start time to schedule a session.");
      refreshQuizzes();
    } catch {
      // Mutation errors are surfaced by the global toast.
    }
  };

  const submitSession = async () => {
    setError(null);
    setNotice(null);
    const quiz = quizId ?? quizzes.data?.[0]?.id;
    if (!quiz) return setError("Add a quiz first.");
    const date = new Date(startsAt);
    if (Number.isNaN(date.getTime()) || date.getTime() < Date.now() - 60_000) return setError("Choose a future date and time, for example 2026-12-20 18:00.");
    try {
      await schedule.mutateAsync({ quizId: quiz, startsAt: date, joinCode: joinCode.trim() || undefined });
      setNotice("Session scheduled.");
      setStartsAt("");
      setJoinCode("");
      refreshQuizzes();
      void utils.kahoot.sessions.invalidate();
    } catch {
      // Mutation errors are surfaced by the global toast.
    }
  };

  return (
    <Screen responsive={responsive}>
      <BackBar right={<Chip label="PLAY" tone="primary" />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 44 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.primary} style={{ marginTop: 8 }}>LIVE QUIZ DISCOVERY</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Kahoot sessions.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6, maxWidth: 380 }}>
          Club quizzes hosted on Kahoot. Join a session here, then play on Kahoot with the PIN. ManguCodes keeps the schedule and the list.
        </Txt>

        <SectionHeader label="UPCOMING" title="Sessions" />
        {sessions.isLoading ? (
          <View style={{ gap: 10 }}>
            <Skeleton height={90} />
            <Skeleton height={90} />
          </View>
        ) : sessions.isError ? (
          <ErrorView message={getUserMessage(sessions.error)} onRetry={() => sessions.refetch()} />
        ) : !sessions.data?.length ? (
          <EmptyState icon="zap" title="No sessions scheduled" body="A host can add a quiz and set a start time." action={user ? "Add a quiz" : undefined} onAction={user ? () => setShowForm(true) : undefined} />
        ) : (
          <View style={{ gap: 9 }}>
            {sessions.data.map((session) => (
              <Card key={session.id} style={{ padding: 14 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Txt variant="label" color={C.primary}>{session.quiz.topic.toUpperCase()}</Txt>
                  <View style={{ flex: 1 }} />
                  <Chip label={session.quiz.format === "live" ? "LIVE" : "SELF-PACED"} tone={session.quiz.format === "live" ? "primary" : "default"} />
                </View>
                <Txt variant="heading" style={{ marginTop: 6 }}>{session.quiz.title}</Txt>
                <Txt variant="caption" color={C.muted} style={{ marginTop: 3 }}>
                  {formatStart(session.startsAt)} · host @{session.host.username} · {session.registeredCount} going
                </Txt>
                {session.notes ? <Txt variant="caption" color={C.muted} style={{ marginTop: 4 }}>{session.notes}</Txt> : null}
                <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginTop: 10, flexWrap: "wrap" }}>
                  {session.joinCode ? <Chip label={`PIN ${session.joinCode}`} tone="warning" /> : null}
                  <Pressable accessibilityRole="link" accessibilityLabel="Open quiz on Kahoot" onPress={() => openLink(session.quiz.url)} hitSlop={6} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 5 }}>
                    <Feather name="external-link" size={14} color={C.primary} />
                    <Txt variant="caption" color={C.primary}>Open on Kahoot</Txt>
                  </Pressable>
                  <View style={{ flex: 1 }} />
                  {session.isHost ? (
                    <Chip label="YOU HOST" />
                  ) : user ? (
                    <Button
                      title={session.registered ? "Leave" : "Join"}
                      variant={session.registered ? "outline" : "primary"}
                      small
                      loading={register.isPending || unregister.isPending}
                      onPress={() =>
                        session.registered
                          ? unregister.mutate({ sessionId: session.id })
                          : register.mutate({ sessionId: session.id })
                      }
                    />
                  ) : (
                    <Chip label="SIGN IN TO JOIN" />
                  )}
                </View>
              </Card>
            ))}
          </View>
        )}

        {user ? (
          <>
            <SectionHeader label="HOST TOOLS" title="Add a quiz or a session" />
            {error ? <Txt variant="caption" color={C.red} style={{ marginBottom: 8 }}>{error}</Txt> : null}
            {notice ? <Txt variant="caption" color={C.green} style={{ marginBottom: 8 }}>{notice}</Txt> : null}
            <Button title={showForm ? "Hide quiz form" : "Add a Kahoot quiz"} variant="outline" icon="plus" onPress={() => setShowForm((value) => !value)} />
            {showForm ? (
              <Card style={{ marginTop: 10, gap: 9 }}>
                <Field label="Quiz title" value={title} onChangeText={setTitle} placeholder="Python basics" />
                <Field label="Topic" value={topic} onChangeText={setTopic} placeholder="python" />
                <Field label="Kahoot link" value={url} onChangeText={setUrl} placeholder="https://create.kahoot.it/details/..." autoCapitalize="none" />
                <View style={{ flexDirection: "row", gap: 7, flexWrap: "wrap" }}>
                  {(["beginner", "intermediate", "advanced"] as const).map((item) => (
                    <Chip key={item} label={item} active={level === item} onPress={() => setLevel(item)} />
                  ))}
                </View>
                <View style={{ flexDirection: "row", gap: 7 }}>
                  <Chip label="Live" active={format === "live"} onPress={() => setFormat("live")} />
                  <Chip label="Self-paced" active={format === "self_paced"} onPress={() => setFormat("self_paced")} />
                </View>
                <Button title="Add quiz" onPress={submitQuiz} loading={createQuiz.isPending} />
              </Card>
            ) : null}

            <Card style={{ marginTop: 10, gap: 9 }}>
              <Txt variant="label" color={C.primary}>SCHEDULE A SESSION</Txt>
              <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                {(quizzes.data ?? []).map((quiz) => (
                  <Chip key={quiz.id} label={quiz.title} active={(quizId ?? quizzes.data?.[0]?.id) === quiz.id} onPress={() => setQuizId(quiz.id)} />
                ))}
              </View>
              <Field label="Start" value={startsAt} onChangeText={setStartsAt} placeholder="2026-12-20 18:00" />
              <Field label="Kahoot PIN (optional)" value={joinCode} onChangeText={setJoinCode} placeholder="123456" keyboardType="number-pad" />
              <Button title="Schedule session" variant="primary" onPress={submitSession} loading={schedule.isPending} disabled={!quizzes.data?.length} />
            </Card>

            {mine.data?.length ? (
              <>
                <Txt variant="label" color={C.muted} style={{ marginTop: 20, marginBottom: 8 }}>YOUR SESSIONS</Txt>
                {mine.data.map((session) => (
                  <Card key={session.id} style={{ padding: 12, marginBottom: 7 }}>
                    <Txt variant="bodyBold" numberOfLines={1}>{session.quiz.title}</Txt>
                    <Txt variant="monoSm" color={C.faint} style={{ marginTop: 3 }}>{formatStart(session.startsAt)}</Txt>
                  </Card>
                ))}
              </>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
