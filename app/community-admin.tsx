import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Badge, Card, EmptyState, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { CommonsRail } from "@/components/commons-rail";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

const ROLES = ["owner", "admin", "moderator", "mentor", "contributor", "member", "guest"] as const;

export default function CommunityAdminScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user, loading } = useAuth();
  const gutter = responsive.horizontalGutter;
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const communities = trpc.commons.communities.list.useQuery();
  const members = trpc.commons.communities.members.useQuery({ communityId: selectedId as number }, { enabled: Boolean(selectedId), retry: false });
  const profiles = trpc.commons.profiles.list.useQuery();
  const updateRole = trpc.commons.communities.updateMemberRole.useMutation({ onSuccess: () => members.refetch() });
  const removeMember = trpc.commons.communities.removeMember.useMutation({ onSuccess: () => members.refetch() });
  const approveMember = trpc.commons.communities.approveMember.useMutation({ onSuccess: () => members.refetch() });
  const rejectMember = trpc.commons.communities.rejectMember.useMutation({ onSuccess: () => members.refetch() });

  // Hold the sign-in gate until the session check settles, without dropping the heading.
  if (!user && loading) return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24 }}><Txt variant="display" level={1}>Community admin.</Txt></View><LoadingView label="Checking your session" /></Screen>;
  if (!user) return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24 }}><Txt variant="heading" level={1}>Sign in required</Txt></View></Screen>;

  const profileMap = new Map<number, any>((profiles.data ?? []).map((p: any) => [p.userId, p]));

  const body = (
    <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 36 }}>
      <Txt variant="label" color={C.cobalt}>COMMONS</Txt>
      <Txt variant="display" level={1} style={{ marginTop: 4 }}>Community admin.</Txt>
      <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>Manage communities and members.</Txt>

      {communities.isLoading ? (
        <LoadingView label="Loading communities" />
      ) : communities.isError ? (
        <ErrorView message={communities.error?.message} onRetry={() => communities.refetch()} />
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
          {members.isLoading ? (
            <LoadingView label="Loading members" />
          ) : members.isError ? (
            <Txt variant="caption" color={C.muted} style={{ marginTop: 6 }}>You do not have permission to view members.</Txt>
          ) : (
            <View style={{ gap: 8, marginTop: 8 }}>
              {(members.data ?? []).map((m: any) => {
                const profile = profileMap.get(m.userId);
                return (
                  <Card key={m.userId} style={{ padding: 12, gap: 6 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Txt variant="bodyBold" numberOfLines={1}>{profile?.displayName ?? profile?.username ?? `Member #${m.userId}`}</Txt>
                        <Badge label={m.role} tone="default" />
                        <Badge label={m.status ?? "active"} tone={m.status === "pending" ? "warning" : "default"} />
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
                      <Pressable onPress={() => removeMember.mutate({ communityId: selectedId, userId: m.userId })} accessibilityRole="button" accessibilityLabel="Remove member">
                        <Txt variant="caption" color={C.red}>Remove</Txt>
                      </Pressable>
                    </View>
                    <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                      {ROLES.map((r) => (
                        <Pressable key={r} onPress={() => updateRole.mutate({ communityId: selectedId, userId: m.userId, role: r })} accessibilityRole="button" accessibilityLabel={`Set role ${r}`}>
                          <Badge label={r} tone={m.role === r ? "accent" : "default"} />
                        </Pressable>
                      ))}
                    </View>
                  </Card>
                );
              })}
              {(members.data ?? []).length === 0 ? <EmptyState icon="user" title="No members." /> : null}
              {updateRole.isError ? <Txt variant="caption" color={C.error}>{updateRole.error?.message}</Txt> : null}
              {removeMember.isError ? <Txt variant="caption" color={C.error}>{removeMember.error?.message}</Txt> : null}
            </View>
          )}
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
