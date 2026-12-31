import React from "react";
import { getUserMessage } from "@/lib/userError";
import { ScrollView, View } from "react-native";

import { BackBar, Card, EmptyState, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function ExpiringAssignmentsScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const gutter = responsive.horizontalGutter;

  const expiring = trpc.rbac.governance.expiringSoon.useQuery({ withinDays: 30 }, { retry: false });

  if (!user && typeof window === "undefined") { 
    return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24 }}><Txt variant="heading">Access denied</Txt></View></Screen>;
  }

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 36 }}>
        <Txt variant="label" color={C.cobalt}>GOVERNANCE</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Expiring assignments.</Txt>
        {expiring.isLoading ? <LoadingView label="Loading" /> : expiring.isError ? <ErrorView message={getUserMessage(expiring.error)} onRetry={() => expiring.refetch()} /> : (
          <View style={{ gap: 6, marginTop: 12 }}>
            {(expiring.data ?? []).length === 0 ? <EmptyState icon="clock" title="No assignments expiring soon." /> : null}
            {(expiring.data ?? []).map((a: any) => (
              <Card key={a.id} style={{ padding: 10 }}>
                <Txt variant="bodyBold">Principal #{a.principalId} · role #{a.roleId}</Txt>
                <Txt variant="caption" color={C.muted}>{a.scopeType} {a.scopeId ?? ""} · expires {a.expiresAt ? new Date(a.expiresAt).toLocaleDateString() : ""}</Txt>
              </Card>
            ))}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}