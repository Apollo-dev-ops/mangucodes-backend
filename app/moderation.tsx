import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import React, { useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { BackBar, Button, Card, LoadingView, Screen, Txt } from "@/components/kit";
import { CommonsRail } from "@/components/commons-rail";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";

export default function ModerationScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user, loading } = useAuth();
  const gutter = responsive.horizontalGutter;
  const [showAudit, setShowAudit] = useState(false);
  const [reason, setReason] = useState("");

  const reports = trpc.commons.moderation.list.useQuery(undefined, { enabled: Boolean(user), retry: false });
  const audit = trpc.commons.moderation.audit.useQuery(undefined, { enabled: Boolean(user) && showAudit, retry: false });
  const resolve = trpc.commons.moderation.resolve.useMutation({ onSuccess: () => reports.refetch() });

  // The heading stays in place while the session check runs, so a signed-in
  // person sees neither the sign-in gate nor a missing heading.
  if (!user && loading) return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24 }}><Txt variant="display" level={1}>Moderation.</Txt></View><LoadingView label="Checking your session" /></Screen>;
  if (!user) return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24, alignItems: "center" }}><Txt variant="heading" level={1}>Sign in required</Txt></View></Screen>;
  if (reports.isError) return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24, alignItems: "center" }}><Txt variant="heading">Admin access required</Txt><Txt variant="body" color={C.muted} style={{ marginTop: 6, textAlign: "center" }}>Only an administrator can view moderation reports.</Txt></View></Screen>;
  if (reports.isLoading) return <Screen responsive={responsive}><BackBar /><LoadingView label="Loading reports" /></Screen>;

  const body = (
    <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 36 }}>
      <Txt variant="label" color={C.cobalt}>COMMONS</Txt>
      <Txt variant="display" level={1} style={{ marginTop: 4 }}>Moderation.</Txt>
      <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>Report queue and enforcement.</Txt>

      <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
        <Button title="Reports" small variant={showAudit ? "outline" : "primary"} onPress={() => setShowAudit(false)} />
        <Button title="Audit log" small variant={showAudit ? "primary" : "outline"} onPress={() => setShowAudit(true)} />
      </View>

      {showAudit ? (
        <View style={{ gap: 10, marginTop: 16 }}>
          {audit.isLoading ? (
            <LoadingView label="Loading audit log" />
          ) : audit.isError ? (
            <Txt variant="caption" color={C.muted}>Could not load audit log.</Txt>
          ) : (audit.data ?? []).length === 0 ? (
            <Card><Txt variant="bodyBold">No audit entries.</Txt></Card>
          ) : (
            (audit.data ?? []).map((a: any) => (
              <Card key={a.id} style={{ padding: 12 }}>
                <Txt variant="bodyBold">{a.action} · {a.scope}</Txt>
                <Txt variant="caption" color={C.muted} style={{ marginTop: 4 }}>{a.reason}</Txt>
                <Txt variant="monoSm" color={C.faint} style={{ marginTop: 4 }}>Report #{a.reportId ?? "-"} · {new Date(a.createdAt).toLocaleString()}</Txt>
              </Card>
            ))
          )}
        </View>
      ) : (
        <View style={{ gap: 10, marginTop: 16 }}>
          {(reports.data ?? []).length === 0 ? <Card><Txt variant="bodyBold">No reports.</Txt></Card> : (reports.data ?? []).map((r) => (
            <Card key={r.id} style={{ padding: 12 }}>
              <Txt variant="bodyBold">{r.targetType} #{r.targetId}</Txt>
              <Txt variant="caption" color={C.muted} style={{ marginTop: 4 }}>{r.reason}</Txt>
              <Txt variant="monoSm" color={C.faint} style={{ marginTop: 4 }}>Status: {r.status}</Txt>
              {r.status !== "resolved" ? (
                <View style={{ marginTop: 10, gap: 6 }}>
                  <TextInput value={reason} onChangeText={setReason} placeholder="Resolution reason" placeholderTextColor={C.faint} accessibilityLabel="Resolution reason" style={{ borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: C.surface }} />
                  <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                    {(["warn", "remove", "restrict", "suspend", "ban"] as const).map((action) => (
                      <Button key={action} title={action} small variant="outline" disabled={!reason.trim()} onPress={() => { if (reason.trim()) resolve.mutate({ reportId: r.id, action, scope: "message", reason: reason.trim() }); }} loading={resolve.isPending} />
                    ))}
                  </View>
                  {resolve.isError ? <Txt variant="caption" color={C.error}>{resolve.error?.message}</Txt> : null}
                </View>
              ) : null}
            </Card>
          ))}
        </View>
      )}
    </ScrollView>
  );

  return (
    <Screen responsive={responsive}>
      <BackBar />
      {responsive.isDesktop ? (
        <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start", paddingHorizontal: 20, paddingTop: 8 }}>
          <View style={{ width: 240 }}><CommonsRail /></View>
          <View style={{ flex: 1, minWidth: 0 }}>{body}</View>
        </View>
      ) : (
        <>
          <View style={{ paddingHorizontal: gutter, paddingTop: 8 }}><CommonsRail /></View>
          {body}
        </>
      )}
    </Screen>
  );
}
