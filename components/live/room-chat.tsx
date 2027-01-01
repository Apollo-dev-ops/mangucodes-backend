import { Feather } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { Avatar, Txt } from "@/components/kit";
import { RADIUS } from "@/constants/design";
import { LiveButton } from "@/components/live/live-button";
import { useLivePalette } from "@/components/live/live-theme";
import { trpc } from "@/lib/trpc";

type Participant = { userId: number; name?: string | null; role?: string; muted?: boolean; handRaised?: boolean; cameraOn?: boolean };

type PanelTab = "chat" | "people";

export function RoomChat({
  conversationId,
  participants,
  meId,
  onClose,
}: {
  conversationId: number | null;
  participants: Participant[];
  meId: number;
  onClose?: () => void;
}) {
  const L = useLivePalette();
  const [tab, setTab] = useState<PanelTab>("chat");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<any>(null);
  const messages = trpc.commons.messages.list.useQuery(
    { conversationId: conversationId ?? 0, limit: 60 },
    { enabled: Boolean(conversationId), refetchInterval: 4000 },
  );
  const send = trpc.commons.messages.send.useMutation({
    onSuccess: () => {
      setText("");
      setError(null);
      messages.refetch();
    },
    onError: (err) => setError(err.message || "Message did not send. Try again."),
  });

  const names = new Map(participants.map((p) => [p.userId, p.name ?? `Member #${p.userId}`]));
  const rows = messages.data ?? [];

  useEffect(() => {
    if (tab === "chat" && rows.length > 0) {
      requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
    }
  }, [rows.length, tab]);

  const sendMessage = () => {
    const content = text.trim();
    if (!content || send.isPending || !conversationId) return;
    send.mutate({ conversationId, content, contentFormat: "plain" });
  };

  const tabButton = (value: PanelTab, label: string, count: number) => {
    const active = tab === value;
    return (
      <Pressable
        accessibilityRole="tab"
        accessibilityLabel={`${label}, ${count}`}
        accessibilityState={{ selected: active }}
        onPress={() => setTab(value)}
        style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 10, borderBottomWidth: 2, borderBottomColor: active ? L.accent : "transparent" }}
      >
        <Txt variant="caption" color={active ? L.text : L.muted} style={{ fontWeight: "700" }}>
          {label} ({count})
        </Txt>
      </Pressable>
    );
  };

  const chatBody = !conversationId ? (
    <View style={{ flex: 1, padding: 16 }}>
      <Txt variant="bodyBold" color={L.text}>Room conversation</Txt>
      <Txt variant="caption" color={L.muted} style={{ marginTop: 6 }}>
        This room has no conversation yet. Join the room to start one.
      </Txt>
    </View>
  ) : (
    <>
      <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 14 }}>
        {messages.isLoading ? <Txt variant="caption" color={L.muted}>Loading messages…</Txt> : null}
        {messages.isError ? (
          <View style={{ gap: 6 }}>
            <Txt variant="caption" color={L.danger}>Could not load messages.</Txt>
            <LiveButton title="Retry" small onPress={() => messages.refetch()} style={{ alignSelf: "flex-start" }} />
          </View>
        ) : null}
        {!messages.isLoading && !messages.isError && rows.length === 0 ? (
          <Txt variant="caption" color={L.muted}>No messages yet. Say hello.</Txt>
        ) : null}
        {rows.map((message) => {
          const mine = message.authorId === meId;
          const name = mine ? "You" : names.get(message.authorId) ?? `Member #${message.authorId}`;
          const time = new Date(message.createdAt as never).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          return (
            <View key={message.id} style={{ flexDirection: "row", gap: 8 }}>
              <Avatar name={name} size={26} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <Txt variant="caption" color={L.text} style={{ fontWeight: "700" }} numberOfLines={1}>{name}</Txt>
                  <Txt variant="caption" color={L.muted}>{time}</Txt>
                  {message.deliveryStatus === "failed" ? <Txt variant="caption" color={L.danger}>failed</Txt> : null}
                </View>
                <Txt variant="caption" color={L.textSoft} style={{ marginTop: 3, lineHeight: 19 }}>
                  {message.deletedAt ? "Message deleted" : message.content}
                </Txt>
              </View>
            </View>
          );
        })}
      </ScrollView>

      <View style={{ padding: 10, borderTopWidth: 1, borderTopColor: L.line, gap: 6 }}>
        {error ? <Txt variant="caption" color={L.danger}>{error}</Txt> : null}
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Message everyone in the room…"
            placeholderTextColor={L.muted}
            accessibilityLabel="Write a room message"
            multiline
            maxLength={4000}
            onSubmitEditing={sendMessage}
            style={{ flex: 1, minHeight: 44, maxHeight: 120, borderRadius: RADIUS.md, borderWidth: 1, borderColor: L.line, backgroundColor: L.bg, color: L.text, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, lineHeight: 20 }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send message"
            accessibilityState={{ disabled: !text.trim() || send.isPending }}
            disabled={!text.trim() || send.isPending}
            onPress={sendMessage}
            style={({ pressed }) => [
              { width: 44, height: 44, borderRadius: RADIUS.md, alignItems: "center", justifyContent: "center", backgroundColor: L.accentFill, opacity: !text.trim() || send.isPending ? 0.5 : 1 },
              pressed && { opacity: 0.8 },
            ]}
          >
            <Feather name="send" size={17} color={L.onAccentFill} />
          </Pressable>
        </View>
      </View>
    </>
  );

  const peopleBody = (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 8 }}>
      {participants.length === 0 ? <Txt variant="caption" color={L.muted}>No one is in the room yet.</Txt> : null}
      {participants.map((participant) => (
        <View key={participant.userId} style={{ flexDirection: "row", alignItems: "center", gap: 9, minHeight: 44, paddingHorizontal: 10, borderRadius: RADIUS.md, backgroundColor: L.raised }}>
          <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: L.line, alignItems: "center", justifyContent: "center" }}>
            <Txt variant="caption" color={L.text} style={{ fontWeight: "700" }}>{(participant.name ?? "?").trim().slice(0, 2).toUpperCase()}</Txt>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt variant="caption" color={L.text} numberOfLines={1} style={{ fontWeight: "700" }}>
              {participant.userId === meId ? "You" : participant.name ?? `Member #${participant.userId}`}
            </Txt>
            <Txt variant="caption" color={L.muted} numberOfLines={1}>
              {participant.role ?? "participant"}
            </Txt>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {participant.handRaised ? <Feather name="thumbs-up" size={13} color={L.warning} /> : null}
            <Feather name={participant.muted ? "mic-off" : "mic"} size={13} color={participant.muted ? L.muted : L.success} />
          </View>
        </View>
      ))}
    </ScrollView>
  );

  return (
    <View style={{ flex: 1, minHeight: 0, backgroundColor: L.panel }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: L.line }}>
        {tabButton("chat", "Chat", rows.length)}
        {tabButton("people", "People", participants.length)}
        <View style={{ flex: 1 }} />
        {onClose ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Close panel" onPress={onClose} style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}>
            <Feather name="x" size={17} color={L.muted} />
          </Pressable>
        ) : null}
      </View>
      {tab === "chat" ? chatBody : peopleBody}
    </View>
  );
}
