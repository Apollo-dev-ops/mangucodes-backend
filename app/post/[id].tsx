import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from "react-native";

import { Avatar, BackBar, Card, Chip, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { Markdown } from "@/components/markdown";
import { CodeEditor } from "@/components/code-editor";
import { F, RADIUS } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/components/toast-provider";
import { timeAgo } from "@/lib/format";
import { trpc } from "@/lib/trpc";

const KIND_LABEL: Record<string, string> = {
  question: "QUESTION",
  code: "CODE",
  project: "PROJECT",
  announcement: "ANNOUNCEMENT",
  text: "DISCUSSION",
};

export default function PostScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const styles = createStyles(C);
  const { id } = useLocalSearchParams<{ id: string }>();
  const postId = Number(id);
  const router = useRouter();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const toast = useToast();
  const [comment, setComment] = useState("");
  const query = trpc.community.post.useQuery({ id: postId }, { enabled: Number.isFinite(postId) });
  const vote = trpc.community.vote.useMutation({
    onSuccess: () => {
      utils.community.post.invalidate({ id: postId });
      utils.community.feed.invalidate();
    },
  });
  const addComment = trpc.community.comment.useMutation({
    onSuccess: () => {
      setComment("");
      utils.community.post.invalidate({ id: postId });
      utils.community.feed.invalidate();
      toast.show("Reply posted", "success");
    },
  });
  const accept = trpc.community.acceptAnswer.useMutation({
    onSuccess: () => { utils.community.post.invalidate({ id: postId }); toast.show("Answer marked", "success"); },
  });

  if (query.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView label="Opening post" />
      </Screen>
    );
  }
  if (query.isError || !query.data) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(query.error, "This post could not be found.")} onRetry={() => query.refetch()} />
      </Screen>
    );
  }

  const { post, author, community, comments, voteCount, myVote, isAuthor } = query.data;

  return (
    <Screen responsive={responsive}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <BackBar right={<Chip label={KIND_LABEL[post.kind] ?? "DISCUSSION"} tone={post.kind === "question" ? "cobalt" : "default"} />} />
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 120 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 4 }}>
            <Pressable onPress={() => router.push(`/member/${author.username}`)}>
              <Avatar avatar={author.avatar} size={38} />
            </Pressable>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyBold">{author.displayName}</Txt>
              <Txt variant="monoSm" color={C.faint}>
                @{author.username}{community ? ` · ${community.name}` : ""} · {timeAgo(post.createdAt)}
              </Txt>
            </View>
            {post.pinned ? <Feather name="bookmark" size={15} color={C.cobalt} /> : null}
          </View>

          <Txt variant="title" style={{ marginTop: 16, lineHeight: 34 }}>{post.title}</Txt>
          <View style={{ marginTop: 14 }}>
            <Markdown content={post.body} />
          </View>

          {post.code ? (
            <View style={{ marginTop: 14, gap: 8 }}>
              <Txt variant="monoSm" color={C.lime}>{post.language ?? "code"}</Txt>
              <CodeEditor
                value={post.code}
                readOnly
                language={post.language ?? "javascript"}
                context="commons"
                showLineNumbers={false}
                minHeight={120}
                containerStyle={{ borderWidth: 0, backgroundColor: C.code, borderRadius: RADIUS.md }}
                inputStyle={{ color: C.codeText, fontFamily: F.mono, fontSize: 12.5, lineHeight: 20 }}
              />
              <Pressable
                onPress={() => router.push({ pathname: "/editor/[id]", params: { id: "new", code: post.code, language: post.language ?? "javascript" } })}
                style={{ alignSelf: "flex-start", paddingHorizontal: 12, paddingVertical: 8, backgroundColor: C.cream, borderRadius: 8, borderWidth: 1, borderColor: C.line }}
              >
                <Txt variant="caption" color={C.ink} style={{ fontWeight: "600" }}>Open in editor</Txt>
              </Pressable>
            </View>
          ) : null}

          {post.tags ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 12 }}>
              {post.tags.split(",").map((tag) => (
                <View key={tag} style={styles.tag}>
                  <Txt variant="monoSm" color={C.cobalt}>#{tag.trim()}</Txt>
                </View>
              ))}
            </View>
          ) : null}

          <View style={styles.voteBar}>
            <Pressable
              onPress={() => (user ? vote.mutate({ postId, value: myVote === 1 ? 0 : 1 }) : router.push("/welcome"))}
              style={({ pressed }) => [styles.voteButton, myVote === 1 && { backgroundColor: C.lime, borderColor: C.lime }, pressed && { opacity: 0.7 }]}
            >
              <Feather name="arrow-up" size={16} color={myVote === 1 ? C.onAccent : C.ink} />
              <Txt variant="monoSm" color={myVote === 1 ? C.onAccent : C.ink}>{voteCount}</Txt>
            </Pressable>
            <Pressable
              onPress={() => (user ? vote.mutate({ postId, value: myVote === -1 ? 0 : -1 }) : router.push("/welcome"))}
              style={({ pressed }) => [styles.voteButton, myVote === -1 && { backgroundColor: C.redSoft, borderColor: C.red }, pressed && { opacity: 0.7 }]}
            >
              <Feather name="arrow-down" size={16} color={C.ink} />
            </Pressable>
            <View style={{ flex: 1 }} />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <Feather name="message-circle" size={14} color={C.muted} />
              <Txt variant="monoSm" color={C.muted}>{comments.length} replies</Txt>
            </View>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 26, marginBottom: 12 }}>
            <Txt variant="heading">Replies</Txt>
            {post.acceptedCommentId ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Feather name="check-circle" size={13} color={C.green} />
                <Txt variant="monoSm" color={C.green}>ANSWER ACCEPTED</Txt>
              </View>
            ) : null}
          </View>

          <View style={{ gap: 10 }}>
            {comments.map((item) => (
              <Card key={item.id} style={{ padding: 13, backgroundColor: item.accepted ? C.greenSoft : C.cream, borderColor: item.accepted ? C.green : C.line }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Avatar avatar={item.author.avatar} size={26} />
                  <Txt variant="monoSm" color={C.ink}>{item.author.displayName}</Txt>
                  {item.author.staffRole !== "none" ? <Txt variant="monoSm" color={C.cobalt}>✦ {item.author.staffRole.toUpperCase()}</Txt> : null}
                  <Txt variant="monoSm" color={C.faint}>· {timeAgo(item.createdAt)}</Txt>
                  {item.accepted ? <Feather name="check-circle" size={13} color={C.green} style={{ marginLeft: "auto" }} /> : null}
                </View>
                <Txt variant="body" style={{ marginTop: 8, lineHeight: 22 }}>{item.body}</Txt>
                {isAuthor && !item.accepted && post.kind === "question" ? (
                  <Pressable onPress={() => accept.mutate({ postId, commentId: item.id })} style={{ marginTop: 8, alignSelf: "flex-start" }}>
                    <Txt variant="monoSm" color={C.cobalt}>MARK AS ANSWER</Txt>
                  </Pressable>
                ) : null}
                {isAuthor && item.accepted ? (
                  <Pressable onPress={() => accept.mutate({ postId, commentId: item.id })} style={{ marginTop: 8, alignSelf: "flex-start" }}>
                    <Txt variant="monoSm" color={C.muted}>REMOVE ACCEPTED MARK</Txt>
                  </Pressable>
                ) : null}
              </Card>
            ))}
            {!comments.length ? (
              <View style={{ alignItems: "center", padding: 22 }}>
                <Txt variant="caption" color={C.faint}>No replies yet. Be useful.</Txt>
              </View>
            ) : null}
          </View>
        </ScrollView>

        <View style={styles.composer}>
          <TextInput
            value={comment}
            onChangeText={setComment}
            placeholder={user ? "Write a reply…" : "Sign in to reply"}
            placeholderTextColor={C.faint}
            editable={Boolean(user)}
            multiline
            style={styles.input}
            onFocus={() => {
              if (!user) router.push("/welcome");
            }}
          />
          <Pressable
            accessibilityLabel="Send reply"
            onPress={() => {
              if (!user) return router.push("/welcome");
              if (comment.trim().length) addComment.mutate({ postId, body: comment.trim() });
            }}
            style={({ pressed }) => [styles.send, (!comment.trim() || addComment.isPending) && { opacity: 0.4 }, pressed && { opacity: 0.7 }]}
          >
            <Feather name="arrow-up" size={19} color={C.onAccent} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const createStyles = (C: ReturnType<typeof useDesignColors>) => ({
  code: { backgroundColor: C.code, borderRadius: RADIUS.md, padding: 13, marginTop: 14 },
  tag: { backgroundColor: C.cobaltSoft, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3 },
  voteBar: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8, marginTop: 18, paddingTop: 14, borderTopWidth: 1, borderTopColor: C.line },
  voteButton: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 5,
    borderWidth: 1,
    borderColor: C.lineDark,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
    backgroundColor: C.cream,
  },
  composer: {
    position: "absolute" as const,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row" as const,
    alignItems: "flex-end" as const,
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 22,
    backgroundColor: C.cream,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 110,
    backgroundColor: C.paper,
    borderWidth: 1,
    borderColor: C.lineDark,
    borderRadius: RADIUS.md,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontFamily: F.sansRegular,
    fontSize: 14,
    color: C.ink,
  },
  send: { width: 44, height: 44, borderRadius: RADIUS.md, backgroundColor: C.lime, borderWidth: 1, borderColor: C.ink, alignItems: "center" as const, justifyContent: "center" as const },
});
