import React, { useState } from "react";
import { getUserMessage } from "@/lib/userError";
import { View } from "react-native";

import { Badge, Button, Card, ErrorView, LoadingView, Segmented, Txt } from "@/components/kit";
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
  const overview = trpc.platform.integrations.overview.useQuery();
  const orgRequests = trpc.github.orgRequests.useQuery();
  const retry = trpc.platform.integrations.retry.useMutation({ onSuccess: () => void utils.platform.integrations.list.invalidate() });
  const resolve = trpc.platform.integrations.resolve.useMutation({ onSuccess: () => void utils.platform.integrations.list.invalidate() });
  const resolveOrg = trpc.github.resolveOrgRequest.useMutation({ onSuccess: () => { void utils.github.orgRequests.invalidate(); void utils.platform.integrations.overview.invalidate(); } });

  return (
    <AdminGate>
      <PlatformPage
        eyebrow="INTEGRATIONS"
        title="Event queue."
        subtitle="Events between Freebuff and the AI services. Each event carries a unique idempotency key."
      >
        {overview.isLoading ? <LoadingView label="Reading integration status" /> : null}
        {overview.isError ? <ErrorView message={getUserMessage(overview.error)} onRetry={() => overview.refetch()} /> : null}
        {overview.data ? (
          <View style={{ gap: 10 }}>
            <Txt variant="bodyBold">Connected services</Txt>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {overview.data.services.map((service) => (
                <Card key={service.id} style={{ padding: 10, gap: 4, minWidth: 220, flexGrow: 1, flexBasis: 220 }}>
                  <View style={{ flexDirection: "row", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                    <Txt variant="bodyBold">{service.name}</Txt>
                    <Badge label={service.configured ? "Configured" : "Missing keys"} tone={service.configured ? "success" : "warning"} />
                    {service.inboundConfigured ? <Badge label="Inbound ready" tone="info" /> : null}
                  </View>
                  <Txt variant="caption" color={C.muted}>{service.note}</Txt>
                  {service.missing.length > 0 ? <Txt variant="caption" color={C.muted}>Missing: {service.missing.join(", ")}</Txt> : null}
                </Card>
              ))}
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
              <Txt variant="caption" color={C.muted}>Integration events: {overview.data.queues.integrationEvents.pending} pending, {overview.data.queues.integrationEvents.failed} failed</Txt>
              <Txt variant="caption" color={C.muted}>Slack relay: {overview.data.queues.slackRelay.pending} pending, {overview.data.queues.slackRelay.failed} failed</Txt>
              <Txt variant="caption" color={C.muted}>Discord relay: {overview.data.queues.discordRelay.pending} pending, {overview.data.queues.discordRelay.failed} failed</Txt>
              <Txt variant="caption" color={C.muted}>Slack inbound events: {overview.data.queues.slackInboundDeliveries}</Txt>
            </View>
          </View>
        ) : null}

        <View style={{ gap: 8 }}>
          <Txt variant="bodyBold">GitHub organization requests</Txt>
          {orgRequests.isLoading ? <LoadingView label="Loading organization requests" /> : null}
          {orgRequests.isError ? <Txt variant="caption" color={C.muted}>Could not load GitHub organization requests.</Txt> : null}
          {(orgRequests.data ?? []).filter((item) => item.status === "pending").length === 0 && !orgRequests.isLoading ? (
            <Card><Txt variant="body" color={C.muted}>No pending organization requests.</Txt></Card>
          ) : null}
          {(orgRequests.data ?? []).filter((item) => item.status === "pending").map((item) => (
            <Card key={item.id} style={{ padding: 10, gap: 6 }}>
              <Txt variant="bodyBold">{item.requester?.name ?? item.requester?.email ?? `User #${item.userId}`}</Txt>
              <Txt variant="caption" color={C.muted}>{item.message}</Txt>
              <Txt variant="caption" color={C.faint}>{timeAgo(item.createdAt)}</Txt>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Button title="Approve" small loading={resolveOrg.isPending} onPress={() => resolveOrg.mutate({ id: item.id, status: "approved" })} />
                <Button title="Reject" small variant="destructive" loading={resolveOrg.isPending} onPress={() => resolveOrg.mutate({ id: item.id, status: "rejected" })} />
              </View>
            </Card>
          ))}
        </View>

        <Notice tone="warn">
          No automatic worker consumes these events. An administrator handles each one outside the queue, then closes
          it here. Duplicate keys are rejected by the database.
        </Notice>

        <View className="focus-within:outline-2 focus-within:outline-offset-2" style={{ borderRadius: 12 }}>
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
        </View>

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
