import React, { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { Avatar, Txt } from "@/components/kit";
import { RADIUS } from "@/constants/design";
import { useDesignColors } from "@/hooks/use-design-colors";
import { trpc } from "@/lib/trpc";

type Participant = { userId: number; name?: string | null };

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
  const C = useDesignColors();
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

  useEffect(() => {
    if ((messages.data ?? []).length > 0) {
      requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
    }
  }, [messages.data?.length]);

  if (!conversationId) {
    return (
      <View style={{ flex: 1, padding: 16 }}>
        <Txt variant="bodyBold">Room conversation</Txt>
        <Txt variant="caption" color={C.muted} style={{ marginTop: 6 }}>
          This room has no conversation yet. Join the room to start one.
        </Txt>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, minHeight: 0, backgroundColor: C.surface }}>
      <View style={{ paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Txt variant="bodyBold">Room conversation</Txt>
          <Txt variant="caption" color={C.muted}>Messages stay with this room</Txt>
        </View>
        {onClose ? <Pressable accessibilityRole="button" accessibilityLabel="Close chat" onPress={onClose} hitSlop={8}><Txt variant="caption" color={C.muted}>Close</Txt></Pressable> : null}
      </View>

      <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 14 }}>
        {messages.isLoading ? <Txt variant="caption" color={C.muted}>Loading messages…</Txt> : null}
        {messages.isError ? (
          <View style={{ gap: 6 }}>
            <Txt variant="caption" color={C.red}>Could not load messages.</Txt>
            <Pressable accessibilityRole="button" onPress={() => messages.refetch()}><Txt variant="caption" color={C.cobalt}>Retry</Txt></Pressable>
          </View>
        ) : null}
        {!messages.isLoading && !messages.isError && (messages.data ?? []).length === 0 ? (
          <Txt variant="caption" color={C.muted}>No messages yet. Say hello.</Txt>
        ) : null}
        {(messages.data ?? []).map((message) => {
          const mine = message.authorId === meId;
          const name = mine ? "You" : names.get(message.authorId) ?? `Member #${message.authorId}`;
          const time = new Date(message.createdAt as never).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          return (
            <View key={message.id} style={{ flexDirection: "row", gap: 8 }}>
              <Avatar name={name} size={26} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <Txt variant="caption" style={{ fontWeight: "700" }} numberOfLines={1}>{name}</Txt>
                  <Txt variant="caption" color={C.faint}>{time}</Txt>
                  {message.deliveryStatus === "failed" ? <Txt variant="caption" color={C.red}>failed</Txt> : null}
                </View>
                <Txt variant="caption" color={C.inkSoft} style={{ marginTop: 3, lineHeight: 19 }}>
                  {message.deletedAt ? "Message deleted" : message.content}
                </Txt>
              </View>
            </View>
          );
        })}
      </ScrollView>

      <View style={{ padding: 10, borderTopWidth: 1, borderTopColor: C.line }}>
        {error ? <Txt variant="caption" color={C.red} style={{ marginBottom: 6 }}>{error}</Txt> : null}
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Message everyone in the room…"
          placeholderTextColor={C.faint}
          accessibilityLabel="Write a room message"
          multiline
          onSubmitEditing={() => {
            const content = text.trim();
            if (!content || send.isPending) return;
            send.mutate({ conversationId, content, contentFormat: "plain" });
          }}
          style={{ minHeight: 44, maxHeight: 120, borderWidth: 1, borderColor: C.line, borderRadius: RADIUS.md, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: C.subtle }}
        />
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 7 }}>
          <Txt variant="caption" color={C.faint}>Enter sends · Shift + Enter adds a line</Txt>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send message"
            disabled={send.isPending || !text.trim()}
            onPress={() => {
              const content = text.trim();
              if (!content || send.isPending) return;
              send.mutate({ conversationId, content, contentFormat: "plain" });
            }}
            style={{ paddingHorizontal: 13, paddingVertical: 7, borderRadius: RADIUS.sm, backgroundColor: text.trim() ? C.cobalt : C.line }}
          >
            <Txt variant="caption" color={text.trim() ? C.onAccent : C.muted}>{send.isPending ? "Sending…" : "Send"}</Txt>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
