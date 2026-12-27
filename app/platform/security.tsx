import React from "react";
import { getUserMessage } from "@/lib/userError";
import { View } from "react-native";

import { Card, ErrorView, LoadingView, Txt } from "@/components/kit";
import { AdminGate, Notice, PlatformPage, StatusPill } from "@/components/platform/bits";
import { useDesignColors } from "@/hooks/use-design-colors";
import { timeAgo } from "@/lib/format";
import { trpc } from "@/lib/trpc";

export default function PlatformSecurityScreen() {
  const C = useDesignColors();
  const query = trpc.platform.security.useQuery();

  return (
    <AdminGate>
      <PlatformPage
        eyebrow="AI SECURITY"
        title="Incidents."
        subtitle="Stored security incidents for AI features. Severity and kind come from the stored row."
      >
        <Notice>
          When the chat path blocks a request, it stores one incident here. The row records the reason, the actor and the
          size of the message, not the message text. Incidents an administrator adds by hand also appear here.
        </Notice>

        {query.isLoading ? <LoadingView label="Reading incidents" /> : null}
        {query.isError ? <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} /> : null}

        {(query.data ?? []).length === 0 && !query.isLoading ? (
          <Card>
            <Txt variant="body" color={C.muted}>No incident is stored. This does not prove that none occurred.</Txt>
          </Card>
        ) : null}

        {(query.data ?? []).map((row) => (
          <Card key={row.id}>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <StatusPill
                label={row.severity.toUpperCase()}
                tone={row.severity === "critical" || row.severity === "high" ? "bad" : row.severity === "medium" ? "warn" : "info"}
              />
              <StatusPill label={row.kind.replace(/_/g, " ").toUpperCase()} tone="info" />
              <StatusPill label={row.blocked ? "BLOCKED" : "NOT BLOCKED"} tone={row.blocked ? "ok" : "bad"} />
            </View>
            <Txt variant="body" style={{ marginTop: 8 }}>{row.detail}</Txt>
            <Txt variant="caption" color={C.muted} style={{ marginTop: 6 }}>
              {timeAgo(row.createdAt)} · actor {row.actorId ?? "none"} · bot {row.botId ?? "none"}
            </Txt>
          </Card>
        ))}
      </PlatformPage>
    </AdminGate>
  );
}
