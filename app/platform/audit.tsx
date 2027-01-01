import React from "react";
import { getUserMessage } from "@/lib/userError";
import { View } from "react-native";

import { Card, ErrorView, LoadingView, Txt } from "@/components/kit";
import { AdminGate, Notice, PlatformPage, StatusPill } from "@/components/platform/bits";
import { useDesignColors } from "@/hooks/use-design-colors";
import { timeAgo } from "@/lib/format";
import { trpc } from "@/lib/trpc";

export default function PlatformAuditScreen() {
  const C = useDesignColors();
  const audit = trpc.platform.audit.useQuery();
  const tools = trpc.platform.tools.useQuery();

  return (
    <AdminGate>
      <PlatformPage
        eyebrow="AUDIT AND TOOLS"
        title="Admin history."
        subtitle="Tool calls, role changes, judge reviews and model registrations, newest first."
      >
        {audit.isLoading || tools.isLoading ? <LoadingView label="Reading audit records" /> : null}
        {audit.isError ? <ErrorView message={getUserMessage(audit.error)} onRetry={() => audit.refetch()} /> : null}
        {tools.isError ? <ErrorView message={getUserMessage(tools.error)} onRetry={() => tools.refetch()} /> : null}

        {audit.data ? (
          <>
            <Card>
              <Txt variant="heading">Tool records</Txt>
              <Txt variant="caption" color={C.muted} style={{ marginBottom: 8 }}>
                Every tool call writes one row with the caller, the result and a hash of the input. Input text is never
                stored.
              </Txt>
              {audit.data.tools.length === 0 ? (
                <Txt variant="body" color={C.muted}>No tool call is stored yet.</Txt>
              ) : (
                audit.data.tools.map((row) => (
                  <View key={row.id} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingVertical: 7, gap: 3 }}>
                    <View style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <Txt variant="monoSm" style={{ flexShrink: 1 }}>{row.toolId}</Txt>
                      <StatusPill
                        label={row.result.toUpperCase()}
                        tone={row.result === "ok" ? "ok" : row.result === "denied" ? "warn" : "bad"}
                      />
                    </View>
                    <Txt variant="caption" color={C.muted}>
                      actor {row.actorId ?? "none"} · {timeAgo(row.createdAt)}{row.detail ? ` · ${row.detail}` : ""}
                    </Txt>
                  </View>
                ))
              )}
            </Card>

            <Card>
              <Txt variant="heading">Role changes</Txt>
              {audit.data.roles.length === 0 ? (
                <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>No role change is stored.</Txt>
              ) : (
                audit.data.roles.map((row) => (
                  <View key={row.id} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 7, borderTopWidth: 1, borderTopColor: C.line }}>
                    <Txt variant="body">{row.action}</Txt>
                    <Txt variant="caption" color={C.muted}>actor {row.actorId} · {timeAgo(row.createdAt)}</Txt>
                  </View>
                ))
              )}
            </Card>

            <Card>
              <Txt variant="heading">Judge review decisions</Txt>
              {audit.data.reviews.length === 0 ? (
                <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>No review decision is stored.</Txt>
              ) : (
                audit.data.reviews.map((row) => (
                  <View key={row.id} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 7, borderTopWidth: 1, borderTopColor: C.line }}>
                    <Txt variant="body">Evaluation #{row.evaluationId} · {row.decision}</Txt>
                    <Txt variant="caption" color={C.muted}>reviewer {row.reviewerId} · {timeAgo(row.createdAt)}</Txt>
                  </View>
                ))
              )}
            </Card>

            <Card>
              <Txt variant="heading">Model registrations</Txt>
              {audit.data.models.length === 0 ? (
                <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>No model version is stored.</Txt>
              ) : (
                audit.data.models.map((row) => (
                  <View key={row.id} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 7, borderTopWidth: 1, borderTopColor: C.line }}>
                    <Txt variant="body">{row.name} · {row.provider}</Txt>
                    <Txt variant="caption" color={C.muted}>{row.active ? "active · " : ""}{timeAgo(row.createdAt)}</Txt>
                  </View>
                ))
              )}
            </Card>
          </>
        ) : null}

        {tools.data ? (
          <Card>
            <Txt variant="heading">Tool allowlist</Txt>
            <Txt variant="caption" color={C.muted} style={{ marginBottom: 8 }}>
              Every call checks the allowlist and the tool permission class on the server.
            </Txt>
            {tools.data.tools.map((tool) => (
              <View key={tool.id} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingVertical: 8, gap: 4 }}>
                <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <Txt variant="monoSm">{tool.id}</Txt>
                  <StatusPill label={tool.allowlisted ? "ALLOWED" : "BLOCKED"} tone={tool.allowlisted ? "ok" : "bad"} />
                  <StatusPill label={tool.permissionClass.toUpperCase()} tone="info" />
                  {tool.requiresConfirmation ? <StatusPill label="CONFIRM" tone="warn" /> : null}
                  {tool.adminOnly ? <StatusPill label="ADMIN" tone="warn" /> : null}
                </View>
                <Txt variant="caption" color={C.muted}>{tool.description}</Txt>
              </View>
            ))}
            <Notice>
              A row is written when a tool runs, is refused or fails. The audit list above shows the newest rows first.
            </Notice>
          </Card>
        ) : null}
      </PlatformPage>
    </AdminGate>
  );
}
