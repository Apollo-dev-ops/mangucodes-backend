import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import { ScrollView, TextInput, View } from "react-native";

import { BackBar, Button, Card, Chip, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { RADIUS } from "@/constants/design";
import { useResponsive } from "@/hooks/use-responsive";
import { useDesignColors } from "@/hooks/use-design-colors";
import { timeAgo } from "@/lib/format";
import { languageLabel } from "@/lib/starters";
import { trpc } from "@/lib/trpc";

type JudgeCase = { index: number; ok: boolean; input?: string; expected?: string; got?: string; status?: string };

const STATUS: Record<string, { label: string; tone: "success" | "danger" | "warning" }> = {
  reviewed: { label: "REVIEWED", tone: "success" },
  needs_revision: { label: "NEEDS REVISION", tone: "danger" },
  pending_review: { label: "PENDING", tone: "warning" },
};

const APPEAL_STATUS: Record<string, string> = {
  open: "Waiting for a mentor.",
  reviewing: "A mentor is reading it.",
  resolved: "The appeal is closed with a decision.",
  dismissed: "The appeal was dismissed.",
};

export default function EvaluationReportScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const params = useLocalSearchParams<{ submissionId?: string }>();
  const submissionId = Number(params.submissionId);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const query = trpc.judge.forSubmission.useQuery(
    { submissionId },
    { enabled: Number.isFinite(submissionId) && submissionId > 0, retry: false },
  );
  const utils = trpc.useUtils();
  const appeal = trpc.judge.appeal.useMutation({
    onSuccess: () => {
      setReason("");
      setError(null);
      void utils.judge.forSubmission.invalidate({ submissionId });
    },
    onError: (mutationError) => setError(getUserMessage(mutationError)),
  });

  if (!Number.isFinite(submissionId) || submissionId <= 0) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView title="No result to show" message="This link does not name a submission." />
      </Screen>
    );
  }

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: responsive.isDesktop ? 36 : 20, paddingBottom: 40, gap: 14 }}
        showsVerticalScrollIndicator={false}
      >
        <View>
          <Txt variant="label" color={C.cobalt}>JUDGE RESULT</Txt>
          <Txt variant="display" level={1} style={{ marginTop: 4 }}>Your result.</Txt>
          <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>
            Tests decide the score. An appeal goes to a person, not to the model.
          </Txt>
        </View>

        {query.isLoading ? <LoadingView label="Reading your result" /> : null}
        {query.isError ? <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} /> : null}

        {query.data ? (
          <>
            <Card>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <Chip
                  label={(STATUS[query.data.submission.status] ?? STATUS.pending_review).label}
                  tone={(STATUS[query.data.submission.status] ?? STATUS.pending_review).tone}
                />
                <Txt variant="monoSm" color={C.faint}>{timeAgo(query.data.submission.createdAt).toUpperCase()}</Txt>
              </View>
              <Txt variant="heading" style={{ marginTop: 8 }}>{query.data.submission.problemTitle}</Txt>
              <Txt variant="caption" color={C.muted} style={{ marginTop: 4 }}>
                {languageLabel(query.data.submission.language)} · score {query.data.submission.score ?? 0} ·{" "}
                {query.data.submission.passed ?? 0}/{query.data.submission.total ?? 0} tests
              </Txt>
              {query.data.submission.feedback ? (
                <Txt variant="body" style={{ marginTop: 10, lineHeight: 21 }}>{query.data.submission.feedback}</Txt>
              ) : null}
            </Card>

            {query.data.evaluation ? (
              <Card>
                <Txt variant="heading">How the score was made</Txt>
                <Txt variant="caption" color={C.muted} style={{ marginTop: 4 }}>
                  Evaluated by {query.data.evaluation.modelIdentifier} · question type{" "}
                  {query.data.evaluation.questionType} · route {query.data.evaluation.route}
                </Txt>
                <Txt variant="body" style={{ marginTop: 8 }}>
                  {query.data.evaluation.totalScore} of {query.data.evaluation.maxScore} points.
                </Txt>
                {Array.isArray(query.data.evaluation.deterministicResults) &&
                (query.data.evaluation.deterministicResults as JudgeCase[]).length > 0 ? (
                  <View style={{ marginTop: 10, gap: 8 }}>
                    {(query.data.evaluation.deterministicResults as JudgeCase[]).map((testCase) => (
                      <View
                        key={testCase.index}
                        style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 8, gap: 3 }}
                      >
                        <Txt variant="bodyBold" color={testCase.ok ? C.green : C.red}>
                          Case {testCase.index}: {testCase.ok ? "passed" : "failed"}
                        </Txt>
                        {testCase.status ? <Txt variant="monoSm" color={C.muted}>{testCase.status}</Txt> : null}
                        {testCase.expected !== undefined ? (
                          <Txt variant="caption" color={C.muted} numberOfLines={3}>Expected: {testCase.expected || "(no output)"}</Txt>
                        ) : null}
                        {testCase.got !== undefined ? (
                          <Txt variant="caption" color={C.muted} numberOfLines={3}>Your output: {testCase.got || "(no output)"}</Txt>
                        ) : null}
                      </View>
                    ))}
                  </View>
                ) : (
                  <Txt variant="caption" color={C.muted} style={{ marginTop: 8 }}>
                    No test case detail is stored for this run.
                  </Txt>
                )}
              </Card>
            ) : (
              <Card>
                <Txt variant="body" color={C.muted}>
                  No stored evaluation is linked to this submission yet. An appeal needs an evaluation.
                </Txt>
              </Card>
            )}

            <Card>
              <Txt variant="heading">Appeal this result</Txt>
              {query.data.appeal ? (
                <>
                  <Txt variant="body" color={C.ink} style={{ marginTop: 6 }}>
                    {APPEAL_STATUS[query.data.appeal.status] ?? query.data.appeal.status}
                  </Txt>
                  <Txt variant="caption" color={C.muted} style={{ marginTop: 6 }}>
                    Sent {timeAgo(query.data.appeal.createdAt)}. You can send a new appeal when this one is closed.
                  </Txt>
                  <Txt variant="body" style={{ marginTop: 10, lineHeight: 20 }}>{query.data.appeal.reason}</Txt>
                </>
              ) : query.data.evaluation ? (
                <>
                  <Txt variant="caption" color={C.muted} style={{ marginTop: 4 }}>
                    Say what the result missed. Give the case number or the expected output.
                  </Txt>
                  <TextInput
                    value={reason}
                    onChangeText={setReason}
                    placeholder="Why should a mentor look at this result?"
                    placeholderTextColor={C.faint}
                    accessibilityLabel="Appeal reason"
                    multiline
                    maxLength={2000}
                    style={{
                      marginTop: 10,
                      minHeight: 96,
                      borderWidth: 1,
                      borderColor: C.line,
                      borderRadius: RADIUS.md,
                      padding: 12,
                      color: C.ink,
                      backgroundColor: C.white,
                      textAlignVertical: "top",
                    }}
                  />
                  {error ? <Txt variant="caption" color={C.red} style={{ marginTop: 6 }}>{error}</Txt> : null}
                  <View style={{ flexDirection: "row", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                    <Button
                      title="Send appeal"
                      small
                      loading={appeal.isPending}
                      disabled={reason.trim().length === 0}
                      onPress={() => appeal.mutate({ evaluationId: query.data.evaluation!.id, reason: reason.trim() })}
                    />
                    <Button title="Back to submissions" small variant="ghost" onPress={() => router.push("/submissions")} />
                  </View>
                </>
              ) : (
                <Txt variant="caption" color={C.muted} style={{ marginTop: 6 }}>
                  There is nothing to appeal until an evaluation is stored.
                </Txt>
              )}
            </Card>

            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Feather name="info" size={13} color={C.faint} />
              <Txt variant="caption" color={C.faint} style={{ flexShrink: 1 }}>
                One open appeal is allowed for each evaluation.
              </Txt>
            </View>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
