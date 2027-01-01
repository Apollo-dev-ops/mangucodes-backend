import React, { useState } from "react";
import { getUserMessage } from "@/lib/userError";
import { View } from "react-native";

import { Card, ErrorView, LoadingView, Segmented, Txt } from "@/components/kit";
import { AdminGate, Notice, PlatformPage, StatusPill } from "@/components/platform/bits";
import { useDesignColors } from "@/hooks/use-design-colors";
import { timeAgo } from "@/lib/format";
import { trpc } from "@/lib/trpc";

export default function PlatformFeedbackScreen() {
  const C = useDesignColors();
  const [rating, setRating] = useState<"all" | "helpful" | "unhelpful">("all");
  const query = trpc.platform.feedback.useQuery(rating === "all" ? undefined : { rating });

  return (
    <AdminGate>
      <PlatformPage
        eyebrow="FEEDBACK"
        title="What users say."
        subtitle="Ratings and corrections that users sent on AI answers. Corrections are secret-scanned before storage."
      >
        <Segmented
          value={rating}
          onChange={(value) => setRating(value as typeof rating)}
          options={[
            { value: "all", label: "All" },
            { value: "helpful", label: "Helpful" },
            { value: "unhelpful", label: "Not helpful" },
          ]}
        />

        <Notice>
          A row links to a message or submission by id only. This screen does not open private conversations.
        </Notice>

        {query.isLoading ? <LoadingView label="Reading feedback" /> : null}
        {query.isError ? <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} /> : null}

        {(query.data ?? []).length === 0 && !query.isLoading ? (
          <Card><Txt variant="body" color={C.muted}>No feedback matches this filter.</Txt></Card>
        ) : null}

        {(query.data ?? []).map((row) => (
          <Card key={row.id}>
            <View style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <StatusPill label={row.rating.toUpperCase()} tone={row.rating === "helpful" ? "ok" : "warn"} />
              {row.category ? <StatusPill label={row.category.toUpperCase()} tone="info" /> : null}
              <Txt variant="caption" color={C.muted}>{timeAgo(row.createdAt)} · user #{row.userId}</Txt>
            </View>
            <Txt variant="caption" color={C.muted} style={{ marginTop: 6 }}>
              {row.messageId ? `Message #${row.messageId}` : row.submissionId ? `Submission #${row.submissionId}` : "No link"} · model {row.model ?? "not recorded"}
            </Txt>
            {row.correction ? (
              <Txt variant="body" color={C.ink} style={{ marginTop: 8 }}>{row.correction}</Txt>
            ) : null}
          </Card>
        ))}
      </PlatformPage>
    </AdminGate>
  );
}
