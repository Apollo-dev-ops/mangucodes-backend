import React, { useState } from "react";
import { getUserMessage } from "@/lib/userError";
import { ScrollView, TextInput, View } from "react-native";

import { BackBar, Card, EmptyState, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function AuditCentreScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const gutter = responsive.horizontalGutter;
  const [scopeType, setScopeType] = useState("community");
  const [limit, setLimit] = useState("50");

  const audit = trpc.rbac.audit.list.useQuery({ scopeType, limit: parseInt(limit, 10) || 50 }, { retry: false });

  if (!user && typeof window === "undefined") { 
    return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24 }}><Txt variant="heading">Access denied</Txt></View></Screen>;
  }

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 36 }}>
        <Txt variant="label" color={C.cobalt}>AUDIT CENTRE</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Role audit log.</Txt>
        <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
          <TextInput value={scopeType} onChangeText={setScopeType} placeholder="scope type" accessibilityLabel="Scope type" style={{ flex: 1, borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 8, color: C.foreground }} />
          <TextInput value={limit} onChangeText={setLimit} placeholder="limit" keyboardType="numeric" accessibilityLabel="Limit" style={{ width: 80, borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 8, color: C.foreground }} />
        </View>
        {audit.isLoading ? <LoadingView label="Loading" /> : audit.isError ? <ErrorView message={getUserMessage(audit.error)} onRetry={() => audit.refetch()} /> : (
          <View style={{ gap: 6, marginTop: 12 }}>
            {(audit.data ?? []).length === 0 ? <EmptyState icon="list" title="No audit events." /> : null}
            {(audit.data ?? []).map((e: any) => (
              <Card key={e.id} style={{ padding: 8 }}>
                <Txt variant="caption" color={C.muted}>{new Date(e.createdAt).toLocaleString()} · {e.action} · {e.outcome}</Txt>
                <Txt variant="caption">actor #{e.actorId} → target #{e.targetPrincipalId ?? "—"} · {e.scopeType ?? ""} {e.scopeId ?? ""}</Txt>
              </Card>
            ))}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}