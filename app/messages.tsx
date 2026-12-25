import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Badge, Button, Card, EmptyState, ErrorView, ListRow, LoadingView, Screen, SearchField, Segmented, Txt } from "@/components/kit";
import { CommonsRail } from "@/components/commons-rail";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function MessagesScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const [q, setQ] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [filter, setFilter] = useState<"all" | "archived" | "muted" | "requests">("all");
  const list = trpc.commons.conversations.list.useQuery(undefined, { enabled: Boolean(user) });
  const utils = trpc.useUtils();
  const setMutedMut = trpc.commons.conversations.setMuted.useMutation({ onSuccess: () => utils.commons.conversations.list.invalidate() });
  const setArchivedMut = trpc.commons.conversations.setArchived.useMutation({ onSuccess: () => utils.commons.conversations.list.invalidate() });
  const acceptReqMut = trpc.commons.conversations.acceptRequest.useMutation({ onSuccess: () => utils.commons.conversations.list.invalidate() });
  const declineReqMut = trpc.commons.conversations.declineRequest.useMutation({ onSuccess: () => utils.commons.conversations.list.invalidate() });

  const toggleMute = (id: number, current: boolean) => setMutedMut.mutate({ conversationId: id, muted: !current });
  const toggleArchive = (id: number, current: boolean) => setArchivedMut.mutate({ conversationId: id, archived: !current });
  // A pending request is not readable until it is accepted, so open the chat only after the accept succeeds.
  const acceptRequest = (id: number, open?: () => void) => acceptReqMut.mutate({ conversationId: id }, { onSuccess: () => { utils.commons.conversations.list.invalidate(); open?.(); } });
  const declineRequest = (id: number) => declineReqMut.mutate({ conversationId: id });
  const gutter = responsive.isMobile ? 16 : 24;

  const isRequestConv = (conv: any) => Boolean(conv?.isRequest) && (conv?.requestStatus ?? "accepted") === "pending";
  const conversations = useMemo(() => {
    const isReq = (conv: any) => Boolean(conv?.isRequest) && (conv?.requestStatus ?? "accepted") === "pending";
    let rows = list.data ?? [];
    if (filter === "requests") rows = rows.filter((c: any) => isReq(c));
    else if (filter === "archived") rows = rows.filter((c: any) => Boolean(c?.archived));
    else if (filter === "muted") rows = rows.filter((c: any) => Boolean(c?.muted));
    else rows = rows.filter((c: any) => !c?.archived && !isReq(c));
    const needle = q.trim().toLowerCase();
    if (needle) rows = rows.filter((conv: any) => `${conv.title ?? ""} ${conv.kind}`.toLowerCase().includes(needle));
    return rows;
  }, [list.data, q, filter]);

  if (!user) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <EmptyState icon="lock" level={1} title="Sign in to view messages" body="Direct and group conversations from the Commons live here." action="Sign in" onAction={() => router.push("/welcome")} />
      </Screen>
    );
  }
  if (list.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView label="Loading conversations" />
      </Screen>
    );
  }
  if (list.isError) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message="Could not load conversations." onRetry={() => list.refetch()} />
      </Screen>
    );
  }

  const listPane = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: responsive.isDesktop || responsive.isTablet ? 0 : gutter, paddingBottom: 40, width: "100%", maxWidth: responsive.isDesktop || responsive.isTablet ? undefined : 880, alignSelf: responsive.isDesktop || responsive.isTablet ? undefined : "center" }} keyboardShouldPersistTaps="handled">
        <Txt variant="label" color={C.cobalt}>Commons</Txt>
        <Txt variant="display" level={1} style={{ marginTop: 4 }}>Messages.</Txt>
        <Txt variant="bodyLarge" color={C.inkSoft} style={{ marginTop: 6 }}>
          Direct and group conversations.
        </Txt>

        <View style={{ marginTop: 16 }}>
          <SearchField value={q} onChangeText={setQ} placeholder="Search conversations" accessibilityLabel="Search conversations" />
        </View>
        <View style={{ marginTop: 12 }}>
          <Segmented
            options={[
              { value: "all", label: "All" },
              { value: "requests", label: `Requests${(list.data ?? []).filter((c: any) => Boolean(c?.isRequest) && (c?.requestStatus ?? "accepted") === "pending").length ? ` (${(list.data ?? []).filter((c: any) => Boolean(c?.isRequest) && (c?.requestStatus ?? "accepted") === "pending").length})` : ""}` },
              { value: "muted", label: "Muted" },
              { value: "archived", label: "Archived" },
            ]}
            value={filter}
            onChange={(v) => setFilter(v as "all" | "muted" | "archived" | "requests")}
          />
        </View>

        <View style={{ marginTop: 16 }}>
          {conversations.length === 0 ? (
            <EmptyState
              icon="message-square"
              title={q ? "No matching conversations." : "No conversations yet."}
              body={q ? "Try another name or clear the search." : "Start a direct message from a member profile."}
              action={q ? "Clear search" : undefined}
              onAction={q ? () => setQ("") : undefined}
            />
          ) : (
            <Card padded={false}>
              {conversations.map((conv, index) => (
                <View key={conv.id} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
                  <ListRow
                    leading={
                      <View style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: C.cobaltSoft, alignItems: "center", justifyContent: "center" }}>
                        <Feather name={conv.kind === "group" ? "users" : "message-square"} size={16} color={C.cobalt} />
                      </View>
                    }
                    title={conv.title ?? `${conv.kind} conversation`}
                    subtitle={conv.kind === "group" ? "Group conversation" : "Direct message"}
                    right={
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        {(conv as any).unreadCount > 0 ? <Badge label={String((conv as any).unreadCount)} tone="info" /> : null}
                        {isRequestConv(conv) ? (
                          <>
                            <Pressable accessibilityRole="button" accessibilityLabel="Accept request" onPress={() => acceptRequest(conv.id, () => { if (responsive.isTablet || responsive.isDesktop) setSelectedId(conv.id); else router.push(`/chat?id=${conv.id}`); })} hitSlop={6}>
                              <Feather name="check" size={14} color={C.green ?? C.cobalt} />
                            </Pressable>
                            <Pressable accessibilityRole="button" accessibilityLabel="Decline request" onPress={() => declineRequest(conv.id)} hitSlop={6}>
                              <Feather name="x" size={14} color={C.muted} />
                            </Pressable>
                          </>
                        ) : null}
                        <Pressable accessibilityRole="button" accessibilityLabel={conv.muted ? "Unmute" : "Mute"} onPress={() => toggleMute(conv.id, Boolean(conv.muted))} hitSlop={6}>
                          <Feather name={conv.muted ? "volume-x" : "volume-2"} size={14} color={C.muted} />
                        </Pressable>
                        <Pressable accessibilityRole="button" accessibilityLabel={conv.archived ? "Unarchive" : "Archive"} onPress={() => toggleArchive(conv.id, Boolean(conv.archived))} hitSlop={6}>
                          <Feather name="archive" size={14} color={conv.archived ? C.cobalt : C.muted} />
                        </Pressable>
                        <Badge label={conv.kind} tone={conv.kind === "group" ? "info" : "default"} />
                      </View>
                    }
                    selected={selectedId === conv.id}
                    onPress={() => {
                      if (responsive.isTablet || responsive.isDesktop) setSelectedId(conv.id);
                      else router.push(`/chat?id=${conv.id}`);
                    }}
                    style={{ borderRadius: 0, minHeight: 64 }}
                  />
                </View>
              ))}
            </Card>
          )}
        </View>

        <Button title="Browse channels" variant="outline" icon="hash" onPress={() => router.push("/channels")} style={{ marginTop: 16, alignSelf: "flex-start" }} />
      </ScrollView>
    </View>
  );

  const detailPane = (
    <View style={{ flex: 1, minWidth: 0 }}>
      {selectedId ? (
        <Card style={{ padding: 16 }}>
          <Txt variant="h4">Conversation #{selectedId}</Txt>
          <Txt variant="body" color={C.inkSoft} style={{ marginTop: 8 }}>Open the conversation to read and reply.</Txt>
          <Button title="Open chat" icon="message-square" style={{ marginTop: 12, alignSelf: "flex-start" }} onPress={() => router.push(`/chat?id=${selectedId}`)} />
        </Card>
      ) : (
        <Card style={{ padding: 16 }}>
          <Txt variant="h4">Select a conversation</Txt>
          <Txt variant="body" color={C.inkSoft} style={{ marginTop: 8 }}>Choose a conversation on the left to preview it here.</Txt>
        </Card>
      )}
    </View>
  );

  return (
    <Screen responsive={responsive}>
      <BackBar />
      {responsive.isDesktop ? (
        <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start", paddingHorizontal: gutter, paddingTop: 8 }}>
          <View style={{ width: 240 }}><CommonsRail /></View>
          <View style={{ flex: 2, minWidth: 0 }}>{listPane}</View>
          <View style={{ flex: 1, minWidth: 0 }}>{detailPane}</View>
        </View>
      ) : responsive.isTablet ? (
        <View style={{ flexDirection: "row", gap: 16, alignItems: "flex-start", paddingHorizontal: gutter, paddingTop: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>{listPane}</View>
          <View style={{ flex: 1, minWidth: 0 }}>{detailPane}</View>
        </View>
      ) : (
        listPane
      )}
    </Screen>
  );
}
