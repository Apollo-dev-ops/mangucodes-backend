import { Feather } from "@expo/vector-icons";
import React from "react";
import { Pressable, View } from "react-native";

import { Avatar, Badge, Txt, type BadgeTone } from "@/components/kit";
import { RADIUS } from "@/constants/design";
import { useDesignColors } from "@/hooks/use-design-colors";
import { timeAgo } from "@/lib/format";

export type FeedPost = {
  id: number;
  title: string;
  body: string;
  kind: string;
  code?: string | null;
  language?: string | null;
  tags?: string | null;
  pinned: boolean;
  acceptedCommentId?: number | null;
  createdAt: Date | string;
  author: {
    displayName: string;
    username: string;
    avatar: string;
    staffRole: string;
  };
  community: { name: string; slug: string; icon: string } | null;
  voteCount: number;
  commentCount: number;
  myVote: number;
};

const KIND: Record<string, { label: string; tone: BadgeTone }> = {
  question: { label: "Question", tone: "accent" },
  code: { label: "Code", tone: "success" },
  project: { label: "Project", tone: "info" },
  announcement: { label: "Announcement", tone: "warning" },
  text: { label: "Discussion", tone: "default" },
};

/**
 * Flat, Slack-inspired post row. The parent supplies the surface and dividers,
 * so posts do not stack inside repeated cards.
 */
export function PostCard({
  post,
  onPress,
  onVote,
  onAuthor,
}: {
  post: FeedPost;
  onPress: () => void;
  onVote?: (value: number) => void;
  onAuthor?: () => void;
}) {
  const C = useDesignColors();
  const kind = KIND[post.kind] ?? KIND.text;
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${post.title}, by ${post.author.displayName}`}
        onPress={onPress}
        style={({ pressed }) => [{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10 }, pressed && { backgroundColor: C.hover }]}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Pressable onPress={onAuthor} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Open ${post.author.displayName}'s profile`}>
            <Avatar avatar={post.author.avatar} size={32} />
          </Pressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <Txt variant="bodyBold" numberOfLines={1} style={{ flexShrink: 1 }}>{post.author.displayName}</Txt>
              {post.author.staffRole !== "none" ? <Feather name="check-circle" size={12} color={C.primary} /> : null}
              {post.pinned ? <Feather name="bookmark" size={12} color={C.primary} /> : null}
            </View>
            <Txt variant="caption" color={C.muted} numberOfLines={1}>
              {post.community ? `#${post.community.name} · ` : ""}{timeAgo(post.createdAt)}
            </Txt>
          </View>
          <Badge label={kind.label} tone={kind.tone} />
        </View>

        <Txt variant="h4" style={{ marginTop: 8 }} numberOfLines={3}>
          {post.title}
        </Txt>
        <Txt variant="body" color={C.inkSoft} numberOfLines={3} style={{ marginTop: 4 }}>
          {post.body.replace(/[#*`>]/g, "").slice(0, 260)}
        </Txt>

        {post.code ? (
          <View style={{ backgroundColor: C.code, borderRadius: RADIUS.md, padding: 10, marginTop: 10 }}>
            <Txt variant="monoSm" color={C.muted} style={{ marginBottom: 4 }}>{post.language ?? "code"}</Txt>
            <Txt variant="code" color={C.codeText} numberOfLines={3}>{post.code}</Txt>
          </View>
        ) : null}

        {post.tags ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
            {post.tags.split(",").slice(0, 3).map((tag) => (
              <Txt key={tag} variant="caption" color={C.primary}>#{tag.trim()}</Txt>
            ))}
          </View>
        ) : null}
      </Pressable>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingBottom: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={post.myVote === 1 ? "Remove upvote" : "Upvote"}
            accessibilityState={{ selected: post.myVote === 1 }}
            onPress={() => onVote?.(post.myVote === 1 ? 0 : 1)}
            hitSlop={6}
            style={{ width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: post.myVote === 1 ? C.primary : "transparent" }}
          >
            <Feather name="arrow-up" size={14} color={post.myVote === 1 ? C.white : C.muted} />
          </Pressable>
          <Txt variant="monoSm" color={post.myVote !== 0 ? C.ink : C.muted} style={{ minWidth: 22, textAlign: "center" }}>
            {post.voteCount}
          </Txt>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={post.myVote === -1 ? "Remove downvote" : "Downvote"}
            accessibilityState={{ selected: post.myVote === -1 }}
            onPress={() => onVote?.(post.myVote === -1 ? 0 : -1)}
            hitSlop={6}
            style={{ width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: post.myVote === -1 ? C.redSoft : "transparent" }}
          >
            <Feather name="arrow-down" size={14} color={post.myVote === -1 ? C.red : C.muted} />
          </Pressable>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${post.commentCount} replies`}
          onPress={onPress}
          style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 5, minHeight: 44, paddingHorizontal: 8 }, pressed && { opacity: 0.7 }]}
        >
          <Feather name="message-circle" size={14} color={C.muted} />
          <Txt variant="caption" color={C.muted}>{post.commentCount} {post.commentCount === 1 ? "reply" : "replies"}</Txt>
          {post.acceptedCommentId ? <Feather name="check-circle" size={13} color={C.green} /> : null}
        </Pressable>
        <View style={{ flex: 1 }} />
        <Pressable accessibilityRole="button" accessibilityLabel="Open post" onPress={onPress} hitSlop={8} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
          <Feather name="arrow-up-right" size={15} color={C.muted} />
        </Pressable>
      </View>
    </View>
  );
}
