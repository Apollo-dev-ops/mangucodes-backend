import { Feather } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { Avatar, BackBar, Button, Dialog, EmptyState, ErrorView, LoadingView, Screen, SearchField, Txt } from "@/components/kit";
import { Markdown } from "@/components/markdown";
import { F, RADIUS } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

function isPinned(m: any): boolean {
  try {
    const meta = m?.metadata ? JSON.parse(m.metadata) : {};
    return Boolean(meta?.pinned);
  } catch {
    return false;
  }
}

export default function ChatScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const params = useLocalSearchParams<{ id?: string }>();
  const conversationId = Number(params.id);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<number | null>(null);
  const [threadOpen, setThreadOpen] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ id: number; content: string } | null>(null);
  const [editText, setEditText] = useState("");
  const [q, setQ] = useState("");
  const [attachment, setAttachment] = useState<{ uri: string; name: string; mimeType?: string } | null>(null);
  const [preview, setPreview] = useState(false);
  const [readReceipts, setReadReceipts] = useState(false);

  const messages = trpc.commons.messages.list.useQuery({ conversationId, limit: 50, q: q.trim() || undefined }, { enabled: Boolean(user) && Number.isFinite(conversationId), refetchInterval: 4000 });
  // A direct request the other person declined is closed for both sides.
  const requestState = trpc.commons.conversations.requestState.useQuery({ conversationId }, { enabled: Boolean(user) && Number.isFinite(conversationId) });
  const declinedByOther = Boolean(requestState.data?.declinedByOther);
  const send = trpc.commons.messages.send.useMutation({ onSuccess: () => { setText(""); setReplyTo(null); setAttachment(null); AsyncStorage.removeItem(`draft:${conversationId}`).catch(() => {}); AsyncStorage.getItem("acceptedRequests").then((v) => { const arr = v ? JSON.parse(v) : []; if (!arr.includes(conversationId)) { arr.push(conversationId); AsyncStorage.setItem("acceptedRequests", JSON.stringify(arr)).catch(() => {}); } }).catch(() => {}); messages.refetch(); } });
  const edit = trpc.commons.messages.edit.useMutation({ onSuccess: () => messages.refetch() });
  const del = trpc.commons.messages.delete.useMutation({ onSuccess: () => messages.refetch() });
  const react = trpc.commons.reactions.toggle.useMutation({ onSuccess: () => messages.refetch() });
  const pinMut = trpc.commons.messages.pin.useMutation({ onSuccess: () => messages.refetch() });
  const markRead = trpc.commons.conversations.markRead.useMutation();
  const uploadAtt = trpc.attachments.upload.useMutation();
  const threadReplies = trpc.commons.threads.replies.useQuery({ parentMessageId: threadOpen ?? 0 }, { enabled: threadOpen !== null });
  const typingList = trpc.commons.typing.list.useQuery({ conversationId }, { enabled: Boolean(user) && Number.isFinite(conversationId), refetchInterval: 2000 });
  const typingStart = trpc.commons.typing.start.useMutation();
  const typingStop = trpc.commons.typing.stop.useMutation();

  // Live updates come from the authorised tRPC query (4 s poll). A direct
  // Supabase Realtime subscription would bypass server-side conversation
  // membership checks, so it must not be used for private messages.

  // Load draft + read receipts preference
  useEffect(() => {
    if (!Number.isFinite(conversationId)) return;
    AsyncStorage.getItem(`draft:${conversationId}`).then((v) => { if (v) setText(v); }).catch(() => {});
    AsyncStorage.getItem("readReceipts").then((v) => setReadReceipts(v === "true")).catch(() => {});
  }, [conversationId]);

  // Save draft on text change
  useEffect(() => {
    if (!Number.isFinite(conversationId)) return;
    const t = setTimeout(() => {
      if (text.trim()) AsyncStorage.setItem(`draft:${conversationId}`, text).catch(() => {});
      else AsyncStorage.removeItem(`draft:${conversationId}`).catch(() => {});
    }, 400);
    return () => clearTimeout(t);
  }, [text, conversationId]);

  // Typing indicator signaling
  useEffect(() => {
    if (!Number.isFinite(conversationId) || !user || declinedByOther) return;
    if (text.trim()) {
      const t = setTimeout(() => { typingStart.mutate({ conversationId }); }, 300);
      return () => clearTimeout(t);
    } else {
      typingStop.mutate({ conversationId });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, conversationId, user]);

  // Mark conversation as read for unread tracking
  useEffect(() => {
    if (!user || !Number.isFinite(conversationId)) return;
    markRead.mutate({ conversationId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, user]);

  const pickAttachment = useCallback(async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (res.canceled) return;
      const asset = res.assets?.[0];
      if (!asset) return;
      setAttachment({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType ?? undefined });
    } catch {
      // ignore
    }
  }, []);

  const handleSend = useCallback(async () => {
    if (declinedByOther) return;
    if (!text.trim() && !attachment) return;
    const content = text.trim() || (attachment ? `Attachment: ${attachment.name}` : "");
    try {
      const hasMarkdown = /[*_`#>\-\[\]]/.test(content);
      const result = await send.mutateAsync({ conversationId, content, contentFormat: hasMarkdown ? "rich" : "plain", parentMessageId: replyTo ?? undefined });
      const newId = (result as any)?.id;
      if (attachment && newId) {
        try {
          // read file as base64
          const resp = await fetch(attachment.uri);
          const blob = await resp.blob();
          const reader = new FileReader();
          const base64 = await new Promise<string>((resolve, reject) => {
            reader.onload = () => {
              const r = reader.result as string;
              resolve(r.split(",")[1] ?? "");
            };
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
          await uploadAtt.mutateAsync({
            targetType: "message",
            targetId: newId,
            fileName: attachment.name,
            contentType: attachment.mimeType || "application/octet-stream",
            dataBase64: base64,
          });
        } catch {
          // attachment upload failed; message still sent
        }
      }
    } catch {
      // send failed
    }
  }, [text, attachment, conversationId, replyTo, send, uploadAtt, declinedByOther]);

  if (!user) {
    return <Screen responsive={responsive}><BackBar /><EmptyState icon="lock" title="Sign in to chat" action="Sign in" onAction={() => router.push("/welcome")} /></Screen>;
  }
  if (!Number.isFinite(conversationId)) {
    return <Screen responsive={responsive}><BackBar /><ErrorView message="Invalid conversation." /></Screen>;
  }
  if (messages.isLoading) return <Screen responsive={responsive}><BackBar /><LoadingView label="Loading messages" /></Screen>;
  if (messages.isError) return <Screen responsive={responsive}><BackBar /><ErrorView message="Could not load messages." onRetry={() => messages.refetch()} /></Screen>;

  const rows = messages.data ?? [];
  const pinnedRows = rows.filter(isPinned);

  const messageList = (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 8, maxWidth: 820, width: "100%", alignSelf: "center" }}>
      {pinnedRows.length > 0 ? (
        <View style={{ marginBottom: 12, padding: 10, backgroundColor: C.subtle, borderRadius: RADIUS.md, borderLeftWidth: 3, borderLeftColor: C.cobalt }}>
          <Txt variant="label" color={C.cobalt}>Pinned</Txt>
          {pinnedRows.map((m) => (
            <Txt key={m.id} variant="body" color={C.inkSoft} style={{ marginTop: 4 }} numberOfLines={2}>{m.deletedAt ? "Message deleted" : m.content}</Txt>
          ))}
        </View>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState icon="message-square" title="No messages yet." body="Start the conversation below." />
      ) : (
        rows.map((m) => (
          <View key={m.id} style={{ flexDirection: "row", gap: 10, paddingVertical: 10, paddingHorizontal: 8, borderRadius: RADIUS.md, backgroundColor: threadOpen === m.id ? C.subtle : "transparent" }}>
            <Avatar name={`#${m.authorId}`} size={34} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <Txt variant="bodyBold">Member #{m.authorId}</Txt>
                <Txt variant="caption" color={C.muted}>{new Date(m.createdAt as never).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</Txt>
                {m.edited ? <Txt variant="caption" color={C.muted}>(edited)</Txt> : null}
                {m.authorId === user.id ? <Txt variant="caption" color={C.cobalt}>you</Txt> : null}
                <Txt variant="caption" color={C.muted}>{m.deliveryStatus}</Txt>
              </View>
              {m.deletedAt ? (
                <Txt variant="body" color={C.muted} style={{ marginTop: 3, fontStyle: "italic" }}>Message deleted</Txt>
              ) : (m as any).contentFormat === "rich" ? (
                <View style={{ marginTop: 3 }}><Markdown content={m.content} /></View>
              ) : (
                <Txt variant="body" color={C.foreground} style={{ marginTop: 3 }}>{m.content}</Txt>
              )}

              <View style={{ flexDirection: "row", gap: 4, marginTop: 6, alignItems: "center", flexWrap: "wrap" }}>
                <Pressable accessibilityRole="button" accessibilityLabel="React with thumbs up" onPress={() => react.mutate({ messageId: m.id, emoji: "👍" })} style={({ pressed }) => [{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: RADIUS.sm, backgroundColor: C.subtle }, pressed && { backgroundColor: C.hover }]}>
                  <Txt variant="caption" color={C.ink}>👍 React</Txt>
                </Pressable>
                <MessageAction label="Reply" onPress={() => setReplyTo(m.id)} active={replyTo === m.id} />
                <MessageAction label="Thread" onPress={() => setThreadOpen(threadOpen === m.id ? null : m.id)} active={threadOpen === m.id} />
                <MessageAction label={isPinned(m) ? "Unpin" : "Pin"} onPress={() => pinMut.mutate({ id: m.id, pinned: !isPinned(m) })} active={isPinned(m)} />
                {m.authorId === user.id ? (
                  <>
                    <MessageAction label="Edit" onPress={() => { setEditing({ id: m.id, content: m.content }); setEditText(m.content); }} />
                    <MessageAction label="Delete" danger onPress={() => del.mutate({ id: m.id })} />
                  </>
                ) : null}
              </View>
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );

  const threadPanel = threadOpen !== null ? (
    <View style={{ padding: 12, backgroundColor: C.subtle, borderRadius: RADIUS.md, borderLeftWidth: 2, borderLeftColor: C.cobalt }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Txt variant="label" color={C.cobalt}>Thread</Txt>
        <Pressable accessibilityRole="button" accessibilityLabel="Close thread" onPress={() => setThreadOpen(null)} hitSlop={8}>
          <Txt variant="caption" color={C.muted}>Close</Txt>
        </Pressable>
      </View>
      {(threadReplies.data ?? []).length === 0 ? (
        <Txt variant="caption" color={C.muted} style={{ marginTop: 8 }}>No replies yet.</Txt>
      ) : (
        (threadReplies.data ?? []).map((r) => (
          <View key={r.id} style={{ marginTop: 8 }}>
            <Txt variant="bodyBold">Member #{r.authorId}</Txt>
            <Txt variant="body" color={C.inkSoft}>{r.content}</Txt>
          </View>
        ))
      )}
    </View>
  ) : null;

  return (
    <Screen responsive={responsive}>
      <BackBar right={<Txt variant="caption" color={C.muted}>{rows.length} messages</Txt>} />
      <View style={{ flex: 1, paddingHorizontal: responsive.isMobile ? 12 : 20, paddingBottom: 12 }}>
        <View style={{ marginBottom: 8 }}>
          <SearchField value={q} onChangeText={setQ} placeholder="Search in conversation" accessibilityLabel="Search in conversation" />
        </View>
        {responsive.isDesktop ? (
          <View style={{ flex: 1, flexDirection: "row", gap: 16 }}>
            <View style={{ flex: 1, minWidth: 0 }}>{messageList}</View>
            <View style={{ width: 300 }}>{threadPanel ?? <View />}</View>
          </View>
        ) : (
          <>
            {messageList}
            {threadOpen !== null ? (
              <View style={{ marginTop: 8 }}>{threadPanel}</View>
            ) : null}
          </>
        )}

        {replyTo ? (
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", maxWidth: 820, width: "100%", alignSelf: "center", paddingHorizontal: 8, paddingVertical: 6, backgroundColor: C.subtle, borderRadius: RADIUS.sm, marginBottom: 6 }}>
            <Txt variant="caption" color={C.inkSoft}>Replying to message #{replyTo}</Txt>
            <Pressable accessibilityRole="button" accessibilityLabel="Cancel reply" onPress={() => setReplyTo(null)} hitSlop={8}>
              <Feather name="x" size={14} color={C.muted} />
            </Pressable>
          </View>
        ) : null}

        {attachment ? (
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", maxWidth: 820, width: "100%", alignSelf: "center", paddingHorizontal: 8, paddingVertical: 6, backgroundColor: C.subtle, borderRadius: RADIUS.sm, marginBottom: 6 }}>
            <Txt variant="caption" color={C.inkSoft} numberOfLines={1}>Attachment: {attachment.name}</Txt>
            <Pressable accessibilityRole="button" accessibilityLabel="Remove attachment" onPress={() => setAttachment(null)} hitSlop={8}>
              <Feather name="x" size={14} color={C.muted} />
            </Pressable>
          </View>
        ) : null}

        {(() => {
          const others = (typingList.data ?? []).filter((t: any) => t.userId !== user?.id);
          if (!others.length) return null;
          const label = others.length === 1 ? `Member #${others[0].userId} is typing…` : `${others.length} people are typing…`;
          return (
            <View style={{ maxWidth: 820, width: "100%", alignSelf: "center", paddingHorizontal: 8, marginBottom: 4 }}>
              <Txt variant="caption" color={C.muted} style={{ fontStyle: "italic" }}>{label}</Txt>
            </View>
          );
        })()}

        {declinedByOther ? (
          <View
            accessibilityRole="alert"
            accessibilityLabel="Message request declined"
            style={{ flexDirection: "row", gap: 8, alignItems: "center", maxWidth: 820, width: "100%", alignSelf: "center", paddingHorizontal: 10, paddingVertical: 10, backgroundColor: C.subtle, borderWidth: 1, borderColor: C.line, borderRadius: RADIUS.md, marginBottom: 6 }}
          >
            <Feather name="slash" size={16} color={C.red} />
            <Txt variant="caption" color={C.inkSoft} style={{ flex: 1 }}>
              This person declined your message request. You cannot send new messages in this conversation.
            </Txt>
          </View>
        ) : null}

        {declinedByOther ? null : (
          <View>
            <View style={{ flexDirection: "row", gap: 6, alignItems: "center", maxWidth: 820, width: "100%", alignSelf: "center", marginBottom: 6, flexWrap: "wrap" }}>
              {[
                { label: "B", insert: "**text**" },
                { label: "I", insert: "*text*" },
                { label: "`code`", insert: "`code`" },
                { label: "```", insert: "```\ncode\n```" },
                { label: "#", insert: "# heading" },
                { label: "- list", insert: "- item" },
                { label: "quote", insert: "> quote" },
                { label: "link", insert: "[text](url)" },
              ].map((tool) => (
                <Pressable key={tool.label} accessibilityRole="button" accessibilityLabel={`Insert ${tool.label}`} onPress={() => setText((prev) => (prev ? `${prev}\n${tool.insert}` : tool.insert))} style={({ pressed }) => [{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: C.subtle }, pressed && { backgroundColor: C.hover }]}>
                  <Txt variant="caption" color={C.ink} style={{ fontFamily: F.mono }}>{tool.label}</Txt>
                </Pressable>
              ))}
              <Pressable accessibilityRole="button" accessibilityLabel={preview ? "Hide preview" : "Show preview"} onPress={() => setPreview((v) => !v)} style={({ pressed }) => [{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: preview ? C.accentSurface : C.subtle }, pressed && { backgroundColor: C.hover }]}>
                <Txt variant="caption" color={preview ? C.cobalt : C.ink}>{preview ? "Preview on" : "Preview"}</Txt>
              </Pressable>
            </View>
            {preview ? (
              <View style={{ maxWidth: 820, width: "100%", alignSelf: "center", padding: 10, backgroundColor: C.subtle, borderRadius: 8, marginBottom: 6 }}>
                <Markdown content={text || "_Nothing to preview_"} />
              </View>
            ) : null}

            <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end", maxWidth: 820, width: "100%", alignSelf: "center" }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Attach file" onPress={pickAttachment} style={({ pressed }) => [{ width: 44, height: 44, borderRadius: RADIUS.md, backgroundColor: C.subtle, alignItems: "center", justifyContent: "center" }, pressed && { backgroundColor: C.hover }]}>
                <Feather name="paperclip" size={18} color={C.muted} />
              </Pressable>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="Write a message…"
                placeholderTextColor={C.muted}
                accessibilityLabel="Message"
                style={{
                  flex: 1,
                  minHeight: 44,
                  maxHeight: 120,
                  borderWidth: 1,
                  borderColor: C.line,
                  borderRadius: RADIUS.md,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  color: C.foreground,
                  backgroundColor: C.surface,
                  fontFamily: F.sansRegular,
                  fontSize: 14,
                  lineHeight: 22,
                }}
                multiline
              />
              <Button title="Send" small icon="send" onPress={handleSend} loading={send.isPending || uploadAtt.isPending} />
            </View>
          </View>
        )}
      </View>

      <Dialog
        visible={editing !== null}
        title="Edit message"
        onClose={() => setEditing(null)}
        footer={
          <>
            <Button title="Cancel" variant="outline" small onPress={() => setEditing(null)} />
            <Button
              title="Save"
              small
              loading={edit.isPending}
              onPress={() => {
                if (editing && editText.trim()) {
                  edit.mutate({ id: editing.id, content: editText.trim() });
                  setEditing(null);
                }
              }}
            />
          </>
        }
      >
        <TextInput
          value={editText}
          onChangeText={setEditText}
          multiline
          placeholder="Message"
          accessibilityLabel="Edit message"
          placeholderTextColor={C.muted}
          style={{
            borderWidth: 1,
            borderColor: C.line,
            borderRadius: RADIUS.md,
            paddingHorizontal: 12,
            paddingVertical: 10,
            color: C.foreground,
            backgroundColor: C.surface,
            fontFamily: F.sansRegular,
            fontSize: 14,
            lineHeight: 22,
            minHeight: 90,
            textAlignVertical: "top",
          }}
        />
      </Dialog>
    </Screen>
  );
}

function MessageAction({ label, onPress, active, danger }: { label: string; onPress: () => void; active?: boolean; danger?: boolean }) {
  const C = useDesignColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: Boolean(active) }}
      onPress={onPress}
      style={({ pressed }) => [{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: RADIUS.sm, backgroundColor: active ? C.accentSurface : "transparent" }, pressed && { backgroundColor: C.hover }]}
    >
      <Txt variant="caption" color={danger ? C.red : active ? C.cobalt : C.muted} style={{ fontFamily: F.sansMedium }}>
        {label}
      </Txt>
    </Pressable>
  );
}
