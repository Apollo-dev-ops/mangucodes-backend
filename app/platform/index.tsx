import React from "react";
import { getUserMessage } from "@/lib/userError";
import { View } from "react-native";

import { Card, ErrorView, LoadingView, Txt } from "@/components/kit";
import { AdminGate, Notice, PlatformNav, PlatformPage, Row, StatGrid } from "@/components/platform/bits";
import { useDesignColors } from "@/hooks/use-design-colors";
import { trpc } from "@/lib/trpc";

export default function PlatformOverviewScreen() {
  const C = useDesignColors();
  const query = trpc.platform.overview.useQuery();

  return (
    <AdminGate>
      <PlatformPage
        eyebrow="AI PLATFORM"
        title="Control plane."
        subtitle="One view of Miko, Judge and the shared AI services. Every number below comes from the database."
      >
        {query.isLoading ? <LoadingView label="Reading platform state" /> : null}
        {query.isError ? <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} /> : null}
        {query.data ? (
          <>
            <StatGrid
              items={[
                { label: "Knowledge docs", value: query.data.counts.knowledgeDocuments, hint: `${query.data.counts.knowledgeVerified} verified` },
                { label: "Miko chats", value: query.data.counts.mikoConversations },
                { label: "Open incidents", value: query.data.counts.incidents },
                { label: "Pending events", value: query.data.counts.pendingIntegrationEvents },
                { label: "Evaluations 7d", value: query.data.counts.evalRuns7d },
                { label: "Judge appeals", value: query.data.counts.judgeOpenAppeals, hint: `${query.data.counts.judgePendingReview} waiting review` },
              ]}
            />

            <Card>
              <Txt variant="heading">Providers</Txt>
              <Txt variant="caption" color={C.muted} style={{ marginBottom: 8 }}>
                A key in the environment shows &quot;configured&quot;. It does not prove that the provider answers.
              </Txt>
              {query.data.providers.map((provider) => (
                <Row
                  key={provider.provider}
                  label={provider.label}
                  value={provider.configured ? "CONFIGURED · not probed" : "NOT CONFIGURED"}
                  mono
                />
              ))}
              <Row label={query.data.judge0.label} value={`${query.data.judge0.urlHost} · external`} mono />
            </Card>

            <Card>
              <Txt variant="heading">Warnings</Txt>
              <View style={{ gap: 8, marginTop: 8 }}>
                <Notice tone="warn">
                  Usage is written to the database per user per day. Latency and provider cost are not recorded, so no cost panel is shown.
                </Notice>
                <Notice tone="warn">
                  Tool calls and judge runs write audit rows. Sandbox memory use is not recorded, so no memory panel is
                  shown.
                </Notice>
                <Notice>
                  Integration events wait for an administrator. No automatic worker consumes them. The queue below is the source of truth.
                </Notice>
              </View>
            </Card>

            <View>
              <Txt variant="label" color={C.muted} style={{ marginBottom: 8 }}>Workspaces</Txt>
              <PlatformNav current="overview" />
            </View>
          </>
        ) : null}
      </PlatformPage>
    </AdminGate>
  );
}
