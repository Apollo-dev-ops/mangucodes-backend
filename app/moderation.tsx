import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import React, { useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { BackBar, Button, Card, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";

export default function ModerationScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const reports = trpc.commons.moderation.list.useQuery(undefined, { enabled: Boolean(user) });
  const resolve = trpc.commons.moderation.resolve.useMutation({ onSuccess: () => reports.refetch() });
  const [reason, setReason] = useState("");

  if (!user) return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24, alignItems: "center" }}><Txt variant="heading">Sign in required</Txt></View></Screen>;
  if (reports.error) return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24, alignItems: "center" }}><Txt variant="heading">Admin access required</Txt><Txt variant="body" color={C.muted} style={{ marginTop: 6, textAlign: "center" }}>Only an administrator can view moderation reports.</Txt></View></Screen>;
  if (reports.isLoading) return <Screen responsive={responsive}><BackBar /><LoadingView label="Loading reports" /></Screen>;

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 36 }}>
        <Txt variant="label" color={C.cobalt}>COMMONS</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Moderation.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>Report queue and enforcement.</Txt>
        <View style={{ gap: 10, marginTop: 16 }}>
          {(reports.data ?? []).length === 0 ? <Card><Txt variant="bodyBold">No reports.</Txt></Card> : (reports.data ?? []).map((r) => (
            <Card key={r.id} style={{ padding: 12 }}>
              <Txt variant="bodyBold">{r.targetType} #{r.targetId}</Txt>
              <Txt variant="caption" color={C.muted} style={{ marginTop: 4 }}>{r.reason}</Txt>
              <Txt variant="monoSm" color={C.faint} style={{ marginTop: 4 }}>Status: {r.status}</Txt>
              {r.status !== "resolved" ? (
                <View style={{ marginTop: 10, gap: 6 }}>
                  <TextInput value={reason} onChangeText={setReason} placeholder="Resolution reason" placeholderTextColor={C.faint} style={{ borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: C.white }} />
                  <Button title="Resolve (warn)" small onPress={() => { if (reason.trim()) resolve.mutate({ reportId: r.id, action: "warn", scope: "message", reason: reason.trim() }); }} loading={resolve.isPending} />
                </View>
              ) : null}
            </Card>
          ))}
        </View>
      </ScrollView>
    </Screen>
  );
}
