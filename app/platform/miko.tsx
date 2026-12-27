import React from "react";
import { getUserMessage } from "@/lib/userError";

import { Card, ErrorView, LoadingView, Txt } from "@/components/kit";
import { AdminGate, Notice, PlatformPage, Row, StatGrid } from "@/components/platform/bits";
import { useDesignColors } from "@/hooks/use-design-colors";
import { trpc } from "@/lib/trpc";

export default function PlatformMikoScreen() {
  const C = useDesignColors();
  const query = trpc.platform.miko.useQuery();

  return (
    <AdminGate>
      <PlatformPage
        eyebrow="MIKO"
        title="Companion service."
        subtitle="Miko answers from the configured provider. Conversations are stored per user and never listed here."
      >
        {query.isLoading ? <LoadingView label="Reading Miko state" /> : null}
        {query.isError ? <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} /> : null}

        {query.data ? (
          <>
            <StatGrid
              items={[
                { label: "Chats stored", value: query.data.conversations },
                { label: "Messages (7d)", value: query.data.messages7d },
                { label: "Users with chats", value: query.data.users },
                { label: "Unhelpful (7d)", value: query.data.unhelpful7d },
              ]}
            />

            <Card>
              <Txt variant="heading">Configuration</Txt>
              <Row label="Provider key" value={query.data.providerConfigured ? "configured" : "not configured"} />
              <Row label="Companion model" value={query.data.model?.id ?? "not registered"} mono />
              <Row label="Role" value={query.data.model?.role ?? "none"} />
              <Row label="Max output tokens" value={String(query.data.model?.limits.maxTokens ?? 0)} />
              <Txt variant="caption" color={C.muted} style={{ marginTop: 8 }}>
                Provider key presence is not a health check. A failed provider call returns a friendly error and stores no usage.
              </Txt>
            </Card>

            <Notice>
              Private conversations are not readable from this workspace. Only counts and user feedback are shown.
            </Notice>

            <Card>
              <Txt variant="heading">Tool policy</Txt>
              <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>
                Miko may call only tools in the server allowlist. Tool audit rows are not written on the live path yet; the
                audit workspace shows the stored rows and the allowlist state.
              </Txt>
              <Txt variant="caption" color={C.muted} style={{ marginTop: 6 }}>
                Fine-tuning: not implemented. It stays a separate controlled process.
              </Txt>
            </Card>
          </>
        ) : null}
      </PlatformPage>
    </AdminGate>
  );
}
