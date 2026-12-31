import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import * as Linking from "expo-linking";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, ErrorView, LoadingView, Screen, Segmented, Txt } from "@/components/kit";
import { AiCoach } from "@/components/ai-coach";
import { Markdown } from "@/components/markdown";
import { CodeEditor } from "@/components/code-editor";
import { F, RADIUS } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { timeAgo } from "@/lib/format";
import { LANGUAGES, languageLabel, starterFor } from "@/lib/starters";
import { trpc } from "@/lib/trpc";

const STATUS: Record<string, { label: string; tone: "success" | "danger" | "warning" }> = {
  reviewed: { label: "REVIEWED", tone: "success" },
  needs_revision: { label: "NEEDS REVISION", tone: "danger" },
  pending_review: { label: "PENDING", tone: "warning" },
};

export default function ProblemScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const styles = createStyles(C);
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const query = trpc.practice.problem.useQuery({ slug: slug ?? "" }, { enabled: Boolean(slug) });
  const [tab, setTab] = useState<"problem" | "code" | "history">("problem");
  const [language, setLanguage] = useState("python");
  const [codeByLanguage, setCodeByLanguage] = useState<Record<string, string>>({});
  const [showHints, setShowHints] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const submit = trpc.practice.submit.useMutation({
    onSuccess: (data) => {
      setResult(data);
      setSubmitError(null);
      if (Platform.OS !== "web") {
        Haptics.notificationAsync(
          data.result.verdict === "passed" ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning,
        ).catch(() => {});
      }
      utils.practice.problem.invalidate({ slug });
      utils.practice.submissions.invalidate();
      utils.practice.problems.invalidate();
      utils.home.dashboard.invalidate();
    },
  });

  if (query.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView label="Loading problem" />
      </Screen>
    );
  }
  if (query.isError || !query.data) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(query.error, "This problem could not be found.")} onRetry={() => query.refetch()} />
      </Screen>
    );
  }

  const { problem, submissions, solved } = query.data;
  const isExternal = problem.platform !== "mangucodes";
  const externalCategories = (() => {
    if (!problem.categories) return [];
    try { return JSON.parse(problem.categories) as string[]; } catch { return []; }
  })();
  const code = codeByLanguage[language] ?? starterFor(language);
  const setCode = (value: string) => setCodeByLanguage((current) => ({ ...current, [language]: value }));

  const run = async () => {
    if (!user && typeof window === "undefined") { 
      router.push("/welcome");
      return;
    }
    if (code.trim().length < 3) {
      setSubmitError("Write a little code first.");
      return;
    }
    setSubmitError(null);
    setResult(null);
    setTab("code");
    await submit.mutateAsync({ problemId: problem.id, language, code });
  };

  return (
    <Screen responsive={responsive}>
      <BackBar
        right={
          solved ? (
            <Chip label="SOLVED" tone="success" />
          ) : (
            <Txt variant="monoSm" color={C.faint}>{submissions.length} ATTEMPTS</Txt>
          )
        }
      />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Txt variant="label" color={C.cobalt}>{problem.topic.toUpperCase()}</Txt>
          <Txt variant="monoSm" color={C.faint}>·</Txt>
          <Txt variant="label" color={problem.difficulty === "easy" ? C.green : problem.difficulty === "medium" ? C.amber : C.red}>
            {problem.difficulty.toUpperCase()}
          </Txt>
        </View>
        <Txt variant="display" style={{ marginTop: 5, fontSize: 30, lineHeight: 34 }}>{problem.title}</Txt>

        <View style={{ marginTop: 14 }}>
          <Segmented
            options={isExternal ? [{ value: "problem", label: "Details" }] : [
              { value: "problem", label: "Problem" },
              { value: "code", label: "Code" },
              { value: "history", label: "History" },
            ]}
            value={tab}
            onChange={(value) => setTab(value as typeof tab)}
          />
        </View>

        {tab === "problem" ? (
          <View style={{ marginTop: 18, gap: 18 }}>
            {isExternal ? (
              <Card style={{ gap: 10 }}>
                <Txt variant="bodyBold">Public {problem.platform === "codeforces" ? "Codeforces" : "LeetCode"} problem</Txt>
                <Txt variant="caption" color={C.inkSoft} style={{ lineHeight: 18 }}>
                  ManguCodes stores only the problem title, categories and public link. The original statement and judge remain on the source platform.
                </Txt>
                {problem.platform === "leetcode" ? <Txt variant="monoSm" color={C.faint}>Metadata comes from a published snapshot and may not include the newest problems.</Txt> : null}
                {externalCategories.length ? <Txt variant="caption" color={C.muted}>{externalCategories.join(" · ")}</Txt> : null}
                {problem.externalUrl ? <Button title={`Open on ${problem.platform === "codeforces" ? "Codeforces" : "LeetCode"}`} icon="external-link" onPress={() => Linking.openURL(problem.externalUrl!)} /> : null}
              </Card>
            ) : <Markdown content={problem.statement} />}

            {!isExternal && problem.inputSpec ? (
              <View style={styles.spec}>
                <Txt variant="label" color={C.cobalt}>INPUT</Txt>
                <View style={{ marginTop: 7 }}>
                  <Markdown content={problem.inputSpec} />
                </View>
              </View>
            ) : null}
            {!isExternal && problem.outputSpec ? (
              <View style={styles.spec}>
                <Txt variant="label" color={C.cobalt}>OUTPUT</Txt>
                <View style={{ marginTop: 7 }}>
                  <Markdown content={problem.outputSpec} />
                </View>
              </View>
            ) : null}
            {!isExternal && problem.constraints ? (
              <View style={styles.spec}>
                <Txt variant="label" color={C.cobalt}>CONSTRAINTS</Txt>
                <View style={{ marginTop: 7 }}>
                  <Markdown content={problem.constraints} />
                </View>
              </View>
            ) : null}
            {!isExternal && problem.examples ? (
              <View>
                <Txt variant="label" color={C.cobalt} style={{ marginBottom: 8 }}>EXAMPLES</Txt>
                <Markdown content={problem.examples} />
              </View>
            ) : null}

            {!isExternal && problem.hints ? (
              <View>
                <Pressable onPress={() => setShowHints(!showHints)} style={styles.hintToggle}>
                  <Feather name="help-circle" size={15} color={C.ink} />
                  <Txt variant="bodyBold" style={{ flex: 1 }}>{showHints ? "Hide hints" : "Stuck? Reveal a hint"}</Txt>
                  <Feather name={showHints ? "chevron-up" : "chevron-down"} size={15} color={C.muted} />
                </Pressable>
                {showHints ? (
                  <Card style={{ marginTop: 8 }}>
                    <Markdown content={problem.hints} />
                  </Card>
                ) : null}
              </View>
            ) : null}

            {!isExternal ? <Button title={user ? "Open the editor" : "Sign in to solve"} icon="code" onPress={() => (user ? setTab("code") : router.push("/welcome"))} /> : null}
          </View>
        ) : null}

        {!isExternal && tab === "code" ? (
          <View style={{ marginTop: 16 }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 12, paddingRight: 20 }}>
              {LANGUAGES.map((item) => (
                <Chip key={item.value} label={item.label} active={language === item.value} onPress={() => setLanguage(item.value)} />
              ))}
            </ScrollView>

            <View style={styles.editor}>
              <View style={styles.editorBar}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <View style={styles.dot} />
                  <Txt variant="monoSm" color={C.lime}>solution.{language === "python" ? "py" : language === "javascript" ? "js" : language === "typescript" ? "ts" : language === "cpp" ? "cpp" : language === "csharp" ? "cs" : language === "java" ? "java" : language === "kotlin" ? "kt" : language === "swift" ? "swift" : language === "ruby" ? "rb" : language === "rust" ? "rs" : language === "go" ? "go" : language === "php" ? "php" : "c"}</Txt>
                </View>
                <Pressable onPress={() => setCode(starterFor(language))} hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <Feather name="rotate-ccw" size={12} color={C.muted} />
                  <Txt variant="monoSm" color={C.muted}>RESET</Txt>
                </Pressable>
              </View>
              <CodeEditor
                value={code}
                onChange={setCode}
                language={language}
                onExpand={() =>
                  router.push({
                    pathname: "/editor/[id]",
                    params: { id: `practice-${problem.slug}`, code, language },
                  })
                }
                expandLabel="Open full editor"
                showLineNumbers={false}
                minHeight={280}
                context="practice"
                selectionColor={C.lime}
                placeholder="Write your solution here"
                containerStyle={{ borderWidth: 0, backgroundColor: C.code, borderRadius: RADIUS.md }}
                inputStyle={{ color: C.codeText, fontFamily: F.mono, fontSize: 12.5, lineHeight: 20 }}
              />
            </View>

            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 10 }}>
              <Txt variant="monoSm" color={C.faint}>{code.split("\n").length} LINES · {code.length} CHARS</Txt>
              <Txt variant="monoSm" color={C.faint}>HIDDEN TESTS</Txt>
            </View>

            {submitError ? (
              <View style={{ marginTop: 12, backgroundColor: C.redSoft, borderRadius: RADIUS.md, padding: 12 }}>
                <Txt variant="caption" color={C.red}>{submitError}</Txt>
              </View>
            ) : null}

            <Button
              title={submit.isPending ? "Running hidden tests…" : "Submit to the judge"}
              variant="lime"
              icon="play"
              onPress={run}
              loading={submit.isPending}
              style={{ marginTop: 14 }}
            />

            {result ? (
              <View style={{ marginTop: 16 }}>
                <View
                  style={[
                    styles.verdict,
                    {
                      backgroundColor:
                        result.result.verdict === "passed" ? C.greenSoft : result.result.verdict === "unavailable" ? C.amberSoft : result.result.verdict === "no_tests" ? C.cobaltSoft : C.redSoft,
                    },
                  ]}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Feather
                      name={result.result.verdict === "passed" ? "check-circle" : result.result.verdict === "unavailable" ? "clock" : result.result.verdict === "no_tests" ? "eye" : "x-circle"}
                      size={19}
                      color={result.result.verdict === "passed" ? C.green : result.result.verdict === "failed" ? C.red : C.ink}
                    />
                    <Txt variant="bodyBold" style={{ flex: 1 }}>
                      {result.result.verdict === "passed"
                        ? `All ${result.result.total} tests passed`
                        : result.result.verdict === "no_tests"
                          ? "Saved for mentor review"
                          : result.result.verdict === "unavailable"
                            ? "Judge unavailable"
                            : `${result.result.passed}/${result.result.total} tests passed`}
                    </Txt>
                    {result.xp ? <Txt variant="monoSm" color={C.muted}>TOTAL {result.xp} XP</Txt> : null}
                  </View>
                  <Txt variant="caption" color={C.inkSoft} style={{ marginTop: 6, lineHeight: 18 }}>{result.result.summary}</Txt>
                </View>

                {result.result.results?.length ? (
                  <Card style={{ padding: 0, marginTop: 8 }}>
                    {result.result.results.map((test: any, index: number) => (
                      <View key={test.index} style={[styles.caseRow, index > 0 && { borderTopWidth: 1, borderTopColor: C.line }]}>
                        <View style={[styles.caseDot, { backgroundColor: test.ok ? C.green : C.red }]} />
                        <View style={{ flex: 1 }}>
                          <Txt variant="monoSm" color={test.ok ? C.green : C.red}>CASE {test.index} · {test.ok ? "PASS" : test.status?.toUpperCase() ?? "FAIL"}</Txt>
                          {!test.ok ? (
                            <Txt variant="monoSm" color={C.muted} style={{ marginTop: 3 }} numberOfLines={3}>
                              input: {test.input || "(none)"} · expected: {test.expected} · got: {test.got || "(no output)"}
                            </Txt>
                          ) : null}
                        </View>
                      </View>
                    ))}
                  </Card>
                ) : null}
              </View>
            ) : null}

            <AiCoach
              key={result?.submissionId ?? "none"}
              problemId={problem.id}
              language={language}
              code={code}
              submissionId={result?.submissionId ?? null}
              initialMode={result && result.result.verdict !== "passed" ? "debug" : "hint"}
            />

            <Card style={{ marginTop: 14, backgroundColor: C.cobaltSoft, borderColor: C.cobaltSoft }}>
              <Txt variant="caption" color={C.ink} style={{ lineHeight: 18 }}>
                The judge runs your code on a public Judge0 instance. Keep solutions your own, and do not paste secrets or personal data.
              </Txt>
            </Card>
          </View>
        ) : null}

        {!isExternal && tab === "history" ? (
          <View style={{ marginTop: 16 }}>
            {!user ? (
              <Card tone="lime" style={{ borderColor: C.ink }}>
                <Txt variant="bodyBold">Sign in to keep a submission history.</Txt>
                <Button title="Sign in to continue" onPress={() => router.push("/welcome")} style={{ marginTop: 12 }} />
              </Card>
            ) : submissions.length ? (
              <View style={{ gap: 9 }}>
                {submissions.map((submission) => {
                  const meta = STATUS[submission.status] ?? STATUS.pending_review;
                  return (
                    <Card key={submission.id} style={{ padding: 13 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                        <Chip label={meta.label} tone={meta.tone} />
                        <Txt variant="monoSm" color={C.faint}>{timeAgo(submission.createdAt)}</Txt>
                      </View>
                      <Txt variant="bodyBold" style={{ marginTop: 8 }}>{languageLabel(submission.language)}</Txt>
                      <Txt variant="caption" color={C.muted} style={{ marginTop: 3 }}>
                        {submission.passed ?? 0}/{submission.total ?? 0} tests · score {submission.score ?? 0}
                      </Txt>
                      {submission.feedback ? (
                        <Txt variant="caption" color={C.inkSoft} style={{ marginTop: 6, lineHeight: 18 }} numberOfLines={4}>{submission.feedback}</Txt>
                      ) : null}
                    </Card>
                  );
                })}
              </View>
            ) : (
              <View style={{ alignItems: "center", padding: 28 }}>
                <Feather name="terminal" size={22} color={C.faint} />
                <Txt variant="body" color={C.muted} style={{ marginTop: 8 }}>No submissions yet. Write your first solution.</Txt>
                <Button title="Open editor" variant="outline" small onPress={() => setTab("code")} style={{ marginTop: 12 }} />
              </View>
            )}
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const createStyles = (C: ReturnType<typeof useDesignColors>) => ({
  spec: { backgroundColor: C.cream, borderRadius: RADIUS.md, borderWidth: 1, borderColor: C.line, padding: 14 },
  hintToggle: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 8,
    borderWidth: 1,
    borderColor: C.lineDark,
    borderRadius: RADIUS.md,
    padding: 13,
    backgroundColor: C.cream,
  },
  editor: { backgroundColor: C.code, borderRadius: RADIUS.md, overflow: "hidden" as const },
  editorBar: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.lime },
  editorInput: {
    minHeight: 280,
    padding: 14,
    color: C.codeText,
    fontFamily: F.mono,
    fontSize: 12.5,
    lineHeight: 20,
  },
  verdict: { borderRadius: RADIUS.md, padding: 14 },
  caseRow: { flexDirection: "row" as const, alignItems: "flex-start" as const, gap: 9, padding: 12 },
  caseDot: { width: 7, height: 7, borderRadius: 4, marginTop: 5 },
});
