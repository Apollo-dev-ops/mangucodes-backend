import React from "react";
import { getUserMessage } from "@/lib/userError";
import { View } from "react-native";

import { Card, ErrorView, LoadingView, Txt } from "@/components/kit";
import { AdminGate, Notice, PlatformPage, StatGrid } from "@/components/platform/bits";
import { useDesignColors } from "@/hooks/use-design-colors";
import { trpc } from "@/lib/trpc";

export default function PlatformUsageScreen() {
  const C = useDesignColors();
  const query = trpc.platform.usage.useQuery();

  return (
    <AdminGate>
      <PlatformPage
        eyebrow="USAGE AND LIMITS"
        title="Measured use."
        subtitle="Token counts come from the provider response of each request and are stored per user per day."
      >
        {query.isLoading ? <LoadingView label="Reading usage" /> : null}
        {query.isError ? <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} /> : null}

        {query.data ? (
          <>
            <StatGrid
              items={[
                { label: "Tokens (14d)", value: query.data.totals.tokens },
                { label: "Requests (14d)", value: query.data.totals.requests },
                { label: "Days with use", value: query.data.days.length },
              ]}
            />

            <Notice tone="warn">
              Cost is not instrumented: the system stores no provider price list and no billing records. Latency is not
              recorded per request. This screen shows tokens and requests only.
            </Notice>

            <Card>
              <Txt variant="heading">Daily totals</Txt>
              {query.data.days.length === 0 ? (
                <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>
                  No usage row exists yet. Rows appear after a successful AI request.
                </Txt>
              ) : (
                <View style={{ marginTop: 8 }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", paddingBottom: 6 }}>
                    <Txt variant="label" color={C.muted}>Day</Txt>
                    <Txt variant="label" color={C.muted}>Requests</Txt>
                    <Txt variant="label" color={C.muted}>Tokens</Txt>
                    <Txt variant="label" color={C.muted}>Users</Txt>
                  </View>
                  {query.data.days.map((day) => (
                    <View
                      key={day.day}
                      style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 7, borderTopWidth: 1, borderTopColor: C.line }}
                    >
                      <Txt variant="monoSm">{day.day}</Txt>
                      <Txt variant="monoSm">{day.requests.toLocaleString()}</Txt>
                      <Txt variant="monoSm">{day.tokens.toLocaleString()}</Txt>
                      <Txt variant="monoSm">{day.users.toLocaleString()}</Txt>
                    </View>
                  ))}
                </View>
              )}
            </Card>

            <Card>
              <Txt variant="heading">Top users today</Txt>
              {query.data.today.length === 0 ? (
                <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>No request is recorded for today.</Txt>
              ) : (
                query.data.today.map((row) => (
                  <View
                    key={row.userId}
                    style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 7, borderTopWidth: 1, borderTopColor: C.line }}
                  >
                    <Txt variant="monoSm">user #{row.userId}</Txt>
                    <Txt variant="monoSm">{row.requests} req · {row.tokens.toLocaleString()} tok</Txt>
                  </View>
                ))
              )}
            </Card>
          </>
        ) : null}
      </PlatformPage>
    </AdminGate>
  );
}
