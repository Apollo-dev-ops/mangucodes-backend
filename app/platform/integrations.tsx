import React, { useState } from "react";
import { getUserMessage } from "@/lib/userError";
import { View } from "react-native";

import { Button, Card, ErrorView, LoadingView, Segmented, Txt } from "@/components/kit";
import { AdminGate, Notice, PlatformPage, Row, StatusPill } from "@/components/platform/bits";
import { useDesignColors } from "@/hooks/use-design-colors";
import { timeAgo } from "@/lib/format";
import { trpc } from "@/lib/trpc";

type Filter = "all" | "pending" | "done" | "failed";

export default function PlatformIntegrationsScreen() {
  const C = useDesignColors();
  const [filter, setFilter] = useState<Filter>("pending");
  const utils = trpc.useUtils();
  const query = trpc.platform.integrations.list.useQuery(filter === "all" ? undefined : { status: filter });
  const retry = trpc.platform.integrations.retry.useMutation({ onSuccess: () => void utils.platform.integrations.list.invalidate() });
  const resolve = trpc.platform.integrations.resolve.useMutation({ onSuccess: () => void utils.platform.integrations.list.invalidate() });

  return (
    <AdminGate>
      <PlatformPage
        eyebrow="INTEGRATIONS"
        title="Event queue."
        subtitle="Events between Freebuff and the AI services. Each event carries a unique idempotency key."
      >
        <Notice tone="warn">
          No automatic worker consumes these events. An administrator handles each one outside the queue, then closes
          it here. Duplicate keys are rejected by the database.
        </Notice>

        <Segmented
          value={filter}
          onChange={(value) => setFilter(value as Filter)}
          options={[
            { value: "pending", label: "Pending" },
            { value: "failed", label: "Failed" },
            { value: "done", label: "Done" },
            { value: "all", label: "All" },
          ]}
        />

        {query.isLoading ? <LoadingView label="Reading events" /> : null}
        {query.isError ? <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} /> : null}

        {(query.data ?? []).length === 0 && !query.isLoading ? (
          <Card><Txt variant="body" color={C.muted}>No event matches this filter.</Txt></Card>
        ) : null}

        {(query.data ?? []).map((row) => (
          <Card key={row.id}>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <StatusPill
                label={row.status.toUpperCase()}
                tone={row.status === "pending" ? "warn" : row.status === "done" ? "ok" : "bad"}
              />
              <Txt variant="body">{row.kind}</Txt>
            </View>
            <Row label="Direction" value={row.direction.replace(/_/g, " → ")} mono />
            <Row label="Idempotency key" value={row.idempotencyKey} mono />
            <Row label="Created" value={timeAgo(row.createdAt)} />
            <Row label="Processed" value={row.processedAt ? timeAgo(row.processedAt) : "not processed"} />
            <Txt variant="caption" color={C.muted} style={{ marginTop: 8 }}>
              The payload is not shown here. It can hold member content.
            </Txt>
            <View style={{ flexDirection: "row", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              {row.status !== "pending" ? (
                <Button title="Re-queue" small variant="ghost" loading={retry.isPending} onPress={() => retry.mutate({ id: row.id })} />
              ) : null}
              {row.status !== "done" ? (
                <Button title="Mark done" small loading={resolve.isPending} onPress={() => resolve.mutate({ id: row.id, status: "done" })} />
              ) : null}
              {row.status !== "failed" ? (
                <Button title="Mark failed" small variant="destructive" loading={resolve.isPending} onPress={() => resolve.mutate({ id: row.id, status: "failed" })} />
              ) : null}
            </View>
          </Card>
        ))}
      </PlatformPage>
    </AdminGate>
  );
}
