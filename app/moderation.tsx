import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { useToast } from "@/components/toast-provider";
import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { BackBar, Badge, Button, Card, EmptyState, LoadingView, Screen, Segmented, Txt } from "@/components/kit";
import { CommonsRail } from "@/components/commons-rail";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";

type Tab = "reports" | "community" | "mine" | "appeals" | "audit";

const ACTIONS = ["warn", "remove", "restrict", "suspend", "ban"] as const;

function FieldInput({ value, onChangeText, placeholder, label }: { value: string; onChangeText: (value: string) => void; placeholder: string; label: string }) {
  const C = useDesignColors();
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={C.faint}
      accessibilityLabel={label}
      style={{ borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: C.surface }}
    />
  );
}

export default function ModerationScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const gutter = responsive.horizontalGutter;
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("reports");
  const [selectedCommunityId, setSelectedCommunityId] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [appealReasons, setAppealReasons] = useState<Record<number, string>>({});

  const managed = trpc.commons.communities.managedModeration.useQuery(undefined, { enabled: Boolean(user), retry: false });
  const communities = (managed.data ?? []) as { id: number; name: string; slug: string }[];
  const activeCommunityId = selectedCommunityId ?? communities[0]?.id ?? null;

  useEffect(() => {
    if (selectedCommunityId === null && communities.length > 0) setSelectedCommunityId(communities[0].id);
  }, [communities, selectedCommunityId]);

  const me = trpc.auth.me.useQuery(undefined, { enabled: Boolean(user), retry: false });
  const isAdmin = (me.data as any)?.role === "admin";
  const reports = trpc.commons.moderation.list.useQuery(undefined, { enabled: Boolean(user) && tab === "reports" && isAdmin, retry: false });
  const communityReports = trpc.commons.moderation.listCommunity.useQuery(
    { communityId: activeCommunityId as number },
    { enabled: Boolean(user) && tab === "community" && Boolean(activeCommunityId), retry: false },
  );
  const myReports = trpc.commons.moderation.myReports.useQuery(undefined, { enabled: Boolean(user) && tab === "mine", retry: false });
  const appeals = trpc.commons.moderation.appeals.useQuery(
    activeCommunityId ? { communityId: activeCommunityId } : undefined,
    { enabled: Boolean(user) && tab === "appeals" && (isAdmin || Boolean(activeCommunityId)), retry: false },
  );
  const audit = trpc.commons.moderation.audit.useQuery(undefined, { enabled: Boolean(user) && tab === "audit" && isAdmin, retry: false });

  const resolve = trpc.commons.moderation.resolve.useMutation({ onSuccess: () => { reports.refetch(); setReason(""); toast.show("Resolved", "success"); }, onError: (error) => toast.show(error.message || "Could not resolve report", "danger") });
  const resolveCommunity = trpc.commons.moderation.resolveCommunity.useMutation({ onSuccess: () => { communityReports.refetch(); setReason(""); toast.show("Resolved", "success"); }, onError: (error) => toast.show(error.message || "Could not resolve report", "danger") });
  const appeal = trpc.commons.moderation.appeal.useMutation({ onSuccess: () => { myReports.refetch(); toast.show("Appeal sent", "success"); }, onError: (error) => toast.show(error.message || "Could not send appeal", "danger") });
  const resolveAppeal = trpc.commons.moderation.resolveAppeal.useMutation({ onSuccess: () => { appeals.refetch(); toast.show("Appeal updated", "success"); }, onError: (error) => toast.show(error.message || "Could not update appeal", "danger") });

  if (!user && typeof window === "undefined") { 
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24, alignItems: "center" }}><Txt variant="heading">Sign in required</Txt></View>
      </Screen>
    );
  }

  const statusTone = (status: string) => (status === "resolved" || status === "overturned" ? "success" : status === "dismissed" || status === "upheld" ? "default" : "warning");

  const renderReport = (r: any, communityMode: boolean) => (
    <Card key={r.id} style={{ padding: 12, gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <Txt variant="bodyBold">{r.targetType} #{r.targetId}</Txt>
        <Badge label={r.status} tone={statusTone(r.status)} />
        {r.communityId ? <Badge label={`Community #${r.communityId}`} tone="info" /> : null}
      </View>
      <Txt variant="caption" color={C.muted}>{r.reason}</Txt>
      <Txt variant="caption" color={C.faint}>{new Date(r.createdAt).toLocaleString()}</Txt>
      {r.status !== "resolved" ? (
        <View style={{ marginTop: 4, gap: 6 }}>
          <FieldInput value={reason} onChangeText={setReason} placeholder="Resolution reason" label="Resolution reason" />
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            {ACTIONS.map((action) => (
              <Button
                key={action}
                title={action}
                small
                variant="outline"
                disabled={!reason.trim() || resolve.isPending || resolveCommunity.isPending}
                loading={communityMode ? resolveCommunity.isPending : resolve.isPending}
                accessibilityLabel={`${action} for report ${r.id}`}
                onPress={() => {
                  if (!reason.trim()) return;
                  if (communityMode) resolveCommunity.mutate({ reportId: r.id, action, scope: "message", reason: reason.trim() });
                  else resolve.mutate({ reportId: r.id, action, scope: "message", reason: reason.trim() });
                }}
              />
            ))}
          </View>
        </View>
      ) : null}
    </Card>
  );

  const tabs: { value: Tab; label: string }[] = [
    ...(isAdmin ? [{ value: "reports" as Tab, label: "Reports" }] : []),
    ...(communities.length > 0 ? [{ value: "community" as Tab, label: "Community" }] : []),
    { value: "mine", label: "My reports" },
    ...(isAdmin || communities.length > 0 ? [{ value: "appeals" as Tab, label: "Appeals" }] : []),
    ...(isAdmin ? [{ value: "audit" as Tab, label: "Audit" }] : []),
  ];

  const body = (
    <ScrollView contentContainerStyle={{ paddingHorizontal: responsive.isDesktop ? 0 : gutter, paddingBottom: 36 }}>
      <Txt variant="caption" color={C.cobalt}>Commons</Txt>
      <Txt variant="display" style={{ marginTop: 4 }}>Moderation.</Txt>
      <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>Reports, community decisions, appeals and the audit trail.</Txt>

      <View style={{ marginTop: 12 }}>
        <Segmented value={tab} onChange={(value) => setTab(value as Tab)} options={tabs} />
      </View>

      {communities.length > 0 && (tab === "community" || tab === "appeals") ? (
        <View style={{ gap: 6, marginTop: 12 }}>
          <Txt variant="caption" color={C.muted}>Community</Txt>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            {communities.map((community) => (
              <Pressable
                key={community.id}
                accessibilityRole="button"
                accessibilityState={{ selected: activeCommunityId === community.id }}
                accessibilityLabel={`Select community ${community.name}`}
                onPress={() => setSelectedCommunityId(community.id)}
              >
                <Badge label={community.name} tone={activeCommunityId === community.id ? "accent" : "default"} />
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      <View style={{ gap: 10, marginTop: 16 }}>
        {tab === "reports" ? (
          reports.isLoading ? <LoadingView label="Loading reports" /> : reports.isError ? (
            <Card><Txt variant="bodyBold">Administrator access is required for all platform reports.</Txt></Card>
          ) : (reports.data ?? []).length === 0 ? (
            <Card><Txt variant="bodyBold">No reports.</Txt></Card>
          ) : (
            (reports.data ?? []).map((r: any) => renderReport(r, false))
          )
        ) : null}

        {tab === "community" ? (
          !activeCommunityId ? (
            <Card><Txt variant="bodyBold">You do not moderate a community.</Txt></Card>
          ) : communityReports.isLoading ? <LoadingView label="Loading community reports" /> : communityReports.isError ? (
            <Card><Txt variant="bodyBold">Could not load community reports. You may not have moderator access.</Txt></Card>
          ) : (communityReports.data ?? []).length === 0 ? (
            <Card><Txt variant="bodyBold">No reports in this community.</Txt></Card>
          ) : (
            (communityReports.data ?? []).map((r: any) => renderReport(r, true))
          )
        ) : null}

        {tab === "appeals" ? (
          appeals.isLoading ? <LoadingView label="Loading appeals" /> : appeals.isError ? (
            <Card><Txt variant="bodyBold">Only an administrator or community moderator can view appeals.</Txt></Card>
          ) : (appeals.data ?? []).length === 0 ? (
            <Card><Txt variant="bodyBold">No appeals.</Txt></Card>
          ) : (
            (appeals.data ?? []).map((item: any) => (
              <Card key={item.id} style={{ padding: 12, gap: 6 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Txt variant="bodyBold">Appeal #{item.id}</Txt>
                  <Badge label={item.status} tone={statusTone(item.status)} />
                  <Txt variant="caption" color={C.muted}>Report #{item.reportId}</Txt>
                </View>
                <Txt variant="body" color={C.ink}>{item.reason}</Txt>
                <Txt variant="caption" color={C.faint}>Member #{item.userId} / {new Date(item.createdAt).toLocaleString()}</Txt>
                {item.resolutionNote ? <Txt variant="caption" color={C.muted}>Note: {item.resolutionNote}</Txt> : null}
                {item.status === "open" ? (
                  <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                    {(["upheld", "overturned", "dismissed"] as const).map((status) => (
                      <Button
                        key={status}
                        title={status}
                        small
                        variant="outline"
                        loading={resolveAppeal.isPending}
                        onPress={() => resolveAppeal.mutate({ appealId: item.id, status })}
                        accessibilityLabel={`Mark appeal ${item.id} as ${status}`}
                      />
                    ))}
                  </View>
                ) : null}
              </Card>
            ))
          )
        ) : null}

        {tab === "mine" ? (
          myReports.isLoading ? <LoadingView label="Loading your reports" /> : myReports.isError ? (
            <Card><Txt variant="bodyBold">Could not load your reports.</Txt></Card>
          ) : (myReports.data ?? []).length === 0 ? (
            <EmptyState icon="flag" title="You have not filed a report." />
          ) : (
            (myReports.data ?? []).map((r: any) => (
              <Card key={r.id} style={{ padding: 12, gap: 6 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Txt variant="bodyBold">{r.targetType} #{r.targetId}</Txt>
                  <Badge label={r.status} tone={statusTone(r.status)} />
                </View>
                <Txt variant="caption" color={C.muted}>{r.reason}</Txt>
                <Txt variant="caption" color={C.faint}>{new Date(r.createdAt).toLocaleString()}</Txt>
                {r.appeal ? (
                  <Txt variant="caption" color={C.muted}>Appeal: {r.appeal.status}</Txt>
                ) : r.status === "resolved" ? (
                  <View style={{ gap: 6 }}>
                    <FieldInput
                      value={appealReasons[r.id] ?? ""}
                      onChangeText={(value) => setAppealReasons((prev) => ({ ...prev, [r.id]: value }))}
                      placeholder="Why should this report get a second look?"
                      label={`Appeal reason for report ${r.id}`}
                    />
                    <Button
                      title="Appeal"
                      small
                      variant="outline"
                      disabled={!(appealReasons[r.id] ?? "").trim() || appeal.isPending}
                      loading={appeal.isPending}
                      onPress={() => {
                        const text = (appealReasons[r.id] ?? "").trim();
                        if (text) appeal.mutate({ reportId: r.id, reason: text });
                      }}
                    />
                  </View>
                ) : (
                  <Txt variant="caption" color={C.faint}>You can appeal after the report is closed.</Txt>
                )}
              </Card>
            ))
          )
        ) : null}

        {tab === "audit" ? (
          audit.isLoading ? <LoadingView label="Loading audit log" /> : audit.isError ? (
            <Card><Txt variant="bodyBold">Administrator access is required for the audit log.</Txt></Card>
          ) : (audit.data ?? []).length === 0 ? (
            <Card><Txt variant="bodyBold">No audit entries.</Txt></Card>
          ) : (
            (audit.data ?? []).map((a: any) => (
              <Card key={a.id} style={{ padding: 12 }}>
                <Txt variant="bodyBold">{a.action} / {a.scope}</Txt>
                <Txt variant="caption" color={C.muted} style={{ marginTop: 4 }}>{a.reason}</Txt>
                <Txt variant="caption" color={C.faint} style={{ marginTop: 4 }}>Report #{a.reportId ?? "-"} / {new Date(a.createdAt).toLocaleString()}</Txt>
              </Card>
            ))
          )
        ) : null}
      </View>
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
