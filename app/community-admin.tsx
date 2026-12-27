import React, { useState } from "react";
import { getUserMessage } from "@/lib/userError";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { BackBar, Badge, Card, EmptyState, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { CommonsRail } from "@/components/commons-rail";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { useToast } from "@/components/toast-provider";
import { trpc } from "@/lib/trpc";

const ROLES = ["owner", "admin", "moderator", "mentor", "contributor", "member", "guest"] as const;

const ROLE_PERMISSIONS: Record<string, string[]> = {
  owner: ["communities.view", "communities.manage_settings", "communities.manage_members", "communities.assign_roles", "communities.manage_channels", "communities.manage_guidelines", "messages.send", "messages.moderate", "moderation.review_reports", "moderation.remove_content", "moderation.restrict", "moderation.suspend_member", "moderation.view_history"],
  admin: ["communities.view", "communities.manage_settings", "communities.manage_members", "communities.assign_roles", "communities.manage_channels", "communities.manage_guidelines", "messages.send", "messages.moderate", "moderation.review_reports", "moderation.remove_content", "moderation.restrict", "moderation.view_history"],
  moderator: ["communities.view", "messages.send", "messages.moderate", "moderation.review_reports", "moderation.remove_content", "moderation.restrict", "moderation.view_history"],
  mentor: ["communities.view", "messages.send", "learning.manage_resources"],
  contributor: ["communities.view", "messages.send"],
  member: ["communities.view", "messages.send"],
  guest: ["communities.view"],
};

export default function CommunityAdminScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const gutter = responsive.horizontalGutter;
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string | null>(null);
  const [expiryDraft, setExpiryDraft] = useState<Record<number, string>>({});
  const [showHistory, setShowHistory] = useState(false);

  const communities = trpc.commons.communities.managed.useQuery();
  const members = trpc.commons.communities.members.useQuery({ communityId: selectedId as number }, { enabled: Boolean(selectedId), retry: false });
  const profiles = trpc.commons.profiles.list.useQuery();
  const history = trpc.rbac.community.history.useQuery({ communityId: selectedId as number, limit: 50 }, { enabled: Boolean(selectedId && showHistory), retry: false });

  const toast = useToast();
  const updateRole = trpc.rbac.community.assignRole.useMutation({ onSuccess: () => { members.refetch(); toast.show("Role updated", "success"); } });
  const approveMember = trpc.commons.communities.approveMember.useMutation({ onSuccess: () => { members.refetch(); toast.show("Member approved", "success"); } });
  const rejectMember = trpc.commons.communities.rejectMember.useMutation({ onSuccess: () => { members.refetch(); toast.show("Member rejected", "success"); } });
  const revokeMember = trpc.rbac.community.revoke.useMutation({ onSuccess: () => { members.refetch(); toast.show("Member revoked", "success"); } });

  if (!user) return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24 }}><Txt variant="heading">Sign in required</Txt></View></Screen>;

  const profileMap = new Map<number, any>((profiles.data ?? []).map((p: any) => [p.userId, p]));

  const filteredMembers = (members.data ?? []).filter((m: any) => {
    const profile = profileMap.get(m.userId);
    const name = (profile?.displayName ?? profile?.username ?? "").toLowerCase();
    if (search.trim() && !name.includes(search.trim().toLowerCase())) return false;
    if (roleFilter && m.role !== roleFilter) return false;
    return true;
  });

  const body = (
    <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 36 }}>
      <Txt variant="label" color={C.cobalt}>COMMONS</Txt>
      <Txt variant="display" style={{ marginTop: 4 }}>Community admin.</Txt>
      <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>Manage communities, members and roles.</Txt>

      {communities.isLoading ? (
        <LoadingView label="Loading communities" />
      ) : communities.isError ? (
        <ErrorView message={getUserMessage(communities.error)} onRetry={() => communities.refetch()} />
      ) : (
        <View style={{ gap: 8, marginTop: 16 }}>
          {(communities.data ?? []).map((c: any) => (
            <Pressable key={c.id} onPress={() => setSelectedId(c.id)} accessibilityRole="button" accessibilityLabel={`Select ${c.name}`}>
              <Card style={{ padding: 12, backgroundColor: selectedId === c.id ? C.subtle : undefined }}>
                <Txt variant="bodyBold" numberOfLines={1}>{c.name}</Txt>
                <Txt variant="caption" color={C.muted} numberOfLines={1}>{c.slug}</Txt>
              </Card>
            </Pressable>
          ))}
          {(communities.data ?? []).length === 0 ? <EmptyState icon="users" title="No communities yet." /> : null}
        </View>
      )}

      {selectedId ? (
        <View style={{ marginTop: 20 }}>
          <Txt variant="label" color={C.cobalt}>MEMBERS</Txt>
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search members"
            accessibilityLabel="Search members"
            style={{ borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 8, marginTop: 8, color: C.foreground }}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
            <View style={{ flexDirection: "row", gap: 6 }}>
              <Pressable onPress={() => setRoleFilter(null)}><Badge label="all" tone={roleFilter === null ? "accent" : "default"} /></Pressable>
              {ROLES.map((r) => (
                <Pressable key={r} onPress={() => setRoleFilter(r)}><Badge label={r} tone={roleFilter === r ? "accent" : "default"} /></Pressable>
              ))}
            </View>
          </ScrollView>

          {members.isLoading ? (
            <LoadingView label="Loading members" />
          ) : members.isError ? (
            <Txt variant="caption" color={C.muted} style={{ marginTop: 6 }}>You do not have permission to view members.</Txt>
          ) : (
            <View style={{ gap: 8, marginTop: 8 }}>
              {filteredMembers.map((m: any) => {
                const profile = profileMap.get(m.userId);
                const perms = ROLE_PERMISSIONS[m.role] ?? [];
                return (
                  <Card key={m.userId} style={{ padding: 12, gap: 6 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Txt variant="bodyBold" numberOfLines={1}>{profile?.displayName ?? profile?.username ?? `Member #${m.userId}`}</Txt>
                        <View style={{ flexDirection: "row", gap: 4, marginTop: 4, flexWrap: "wrap" }}>
                          <Badge label={m.role} tone="default" />
                          <Badge label={m.status ?? "active"} tone={m.status === "pending" ? "warning" : "default"} />
                          {m.expiresAt ? <Badge label={`expires ${new Date(m.expiresAt).toLocaleDateString()}`} tone="warning" /> : null}
                        </View>
                      </View>
                      {m.status === "pending" ? (
                        <>
                          <Pressable onPress={() => approveMember.mutate({ communityId: selectedId, userId: m.userId })} accessibilityRole="button" accessibilityLabel="Approve member">
                            <Txt variant="caption" color={C.cobalt}>Approve</Txt>
                          </Pressable>
                          <Pressable onPress={() => rejectMember.mutate({ communityId: selectedId, userId: m.userId })} accessibilityRole="button" accessibilityLabel="Reject member">
                            <Txt variant="caption" color={C.red}>Reject</Txt>
                          </Pressable>
                        </>
                      ) : null}
                      <Pressable onPress={() => revokeMember.mutate({ communityId: selectedId, userId: m.userId, reason: "Revoked by admin" })} accessibilityRole="button" accessibilityLabel="Revoke member">
                        <Txt variant="caption" color={C.red}>Revoke</Txt>
                      </Pressable>
                    </View>

                    <Txt variant="caption" color={C.muted}>Permissions: {perms.join(", ") || "none"}</Txt>

                    <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                      {ROLES.map((r) => (
                        <Pressable key={r} onPress={() => updateRole.mutate({ communityId: selectedId, userId: m.userId, role: r, expiresAt: expiryDraft[m.userId] || undefined })} accessibilityRole="button" accessibilityLabel={`Set role ${r}`}>
                          <Badge label={r} tone={m.role === r ? "accent" : "default"} />
                        </Pressable>
                      ))}
                    </View>
                    <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                      <TextInput
                        value={expiryDraft[m.userId] ?? ""}
                        onChangeText={(v) => setExpiryDraft((prev) => ({ ...prev, [m.userId]: v }))}
                        placeholder="Expiry ISO (optional)"
                        accessibilityLabel="Expiry date"
                        style={{ flex: 1, borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 6, color: C.foreground, fontSize: 12 }}
                      />
                    </View>
                  </Card>
                );
              })}
              {filteredMembers.length === 0 ? <EmptyState icon="user" title="No members match." /> : null}
              {updateRole.isError ? <Txt variant="caption" color={C.error}>{getUserMessage(updateRole.error)}</Txt> : null}
              {revokeMember.isError ? <Txt variant="caption" color={C.error}>{getUserMessage(revokeMember.error)}</Txt> : null}
            </View>
          )}

          <Pressable onPress={() => setShowHistory((v) => !v)} accessibilityRole="button" accessibilityLabel="Toggle history">
            <Txt variant="label" color={C.cobalt} style={{ marginTop: 16 }}>{showHistory ? "Hide history" : "Show assignment history"}</Txt>
          </Pressable>
          {showHistory && selectedId ? (
            <View style={{ gap: 6, marginTop: 8 }}>
              {history.isLoading ? <LoadingView label="Loading history" /> : null}
              {(history.data ?? []).map((h: any) => (
                <Card key={h.id} style={{ padding: 8 }}>
                  <Txt variant="caption" color={C.muted}>{new Date(h.createdAt).toLocaleString()} · {h.action}</Txt>
                  <Txt variant="caption">{h.reason ?? ""}</Txt>
                </Card>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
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