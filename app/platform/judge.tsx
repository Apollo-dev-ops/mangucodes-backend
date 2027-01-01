import React from "react";
import { getUserMessage } from "@/lib/userError";
import { View } from "react-native";

import { Button, Card, ErrorView, LoadingView, Txt } from "@/components/kit";
import { AdminGate, Notice, PlatformPage, Row, StatGrid, StatusPill } from "@/components/platform/bits";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useToast } from "@/components/toast-provider";
import { timeAgo } from "@/lib/format";
import { trpc } from "@/lib/trpc";

export default function PlatformJudgeScreen() {
  const C = useDesignColors();
  const toast = useToast();
  const summary = trpc.platform.judge.summary.useQuery();
  const appeals = trpc.platform.judge.appeals.useQuery();
  const utils = trpc.useUtils();
  const resolve = trpc.platform.judge.resolveAppeal.useMutation({
    onSuccess: () => {
      void utils.platform.judge.appeals.invalidate();
      void utils.platform.judge.summary.invalidate();
      toast.show("Appeal updated", "success");
    },
  });

  return (
    <AdminGate>
      <PlatformPage
        eyebrow="JUDGE"
        title="Evaluation service."
        subtitle="Test results stay authoritative. AI reasoning runs beside them and never replaces a passing or failing test."
      >
        {summary.isLoading ? <LoadingView label="Reading judge state" /> : null}
        {summary.isError ? <ErrorView message={getUserMessage(summary.error)} onRetry={() => summary.refetch()} /> : null}

        {summary.data ? (
          <>
            <StatGrid
              items={[
                { label: "Evaluations", value: summary.data.evaluations },
                { label: "Waiting review", value: summary.data.pendingReview },
                { label: "Open appeals", value: summary.data.openAppeals },
              ]}
            />
            <Card>
              <Txt variant="heading">Execution provider</Txt>
              <Row label="Provider" value={summary.data.judge0.label} />
              <Row label="Host" value={summary.data.judge0.urlHost} mono />
              <Row label="Timeout" value={`${summary.data.judge0.timeoutMs / 1000}s`} />
              <Txt variant="caption" color={C.muted} style={{ marginTop: 8 }}>
                Judge0 runs outside this server. No timed probe runs from this screen.
              </Txt>
            </Card>
            <Notice>
              Each judge run stores one sandbox execution row with its status and measured duration. Memory use is not
              reported by the judge, so it is not recorded.
            </Notice>
            <Card>
              <Txt variant="heading">Recent runs</Txt>
              {summary.data.recentRuns.length === 0 ? (
                <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>No judge run is stored yet.</Txt>
              ) : (
                summary.data.recentRuns.map((run) => (
                  <View
                    key={run.id}
                    style={{ flexDirection: "row", justifyContent: "space-between", gap: 10, paddingVertical: 7, borderTopWidth: 1, borderTopColor: C.line }}
                  >
                    <Txt variant="body" style={{ flexShrink: 1 }}>
                      Submission #{run.submissionId ?? "none"} · {run.language}
                    </Txt>
                    <Txt variant="monoSm" color={run.status === "ok" ? C.green : run.status === "error" ? C.red : C.amber}>
                      {run.status.toUpperCase()} · {run.durationMs ?? 0}ms
                    </Txt>
                  </View>
                ))
              )}
              <Txt variant="caption" color={C.muted} style={{ marginTop: 8 }}>
                The newest 10 runs, newest first.
              </Txt>
            </Card>
          </>
        ) : null}

        <Card>
          <Txt variant="heading">Appeal queue</Txt>
          {appeals.isLoading ? <Txt variant="caption" color={C.muted}>Loading appeals…</Txt> : null}
          {(appeals.data ?? []).length === 0 && !appeals.isLoading ? (
            <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>No appeal is stored.</Txt>
          ) : null}
          {(appeals.data ?? []).map((appeal) => (
            <View key={appeal.id} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, marginTop: 10, gap: 6 }}>
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <StatusPill
                  label={appeal.status.toUpperCase()}
                  tone={appeal.status === "open" ? "warn" : appeal.status === "resolved" ? "ok" : "info"}
                />
                <Txt variant="caption" color={C.muted}>Evaluation #{appeal.evaluationId} · user #{appeal.userId} · {timeAgo(appeal.createdAt)}</Txt>
              </View>
              <Txt variant="body">{appeal.reason}</Txt>
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                {appeal.status === "open" ? (
                  <Button title="Start review" small variant="ghost" loading={resolve.isPending} onPress={() => resolve.mutate({ id: appeal.id, status: "reviewing" })} />
                ) : null}
                {appeal.status !== "resolved" ? (
                  <Button title="Resolve" small loading={resolve.isPending} onPress={() => resolve.mutate({ id: appeal.id, status: "resolved" })} />
                ) : null}
                {appeal.status !== "dismissed" ? (
                  <Button title="Dismiss" small variant="destructive" loading={resolve.isPending} onPress={() => resolve.mutate({ id: appeal.id, status: "dismissed" })} />
                ) : null}
              </View>
            </View>
          ))}
        </Card>
      </PlatformPage>
    </AdminGate>
  );
}
