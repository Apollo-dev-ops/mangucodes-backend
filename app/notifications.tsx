import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Card, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";

import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/components/toast-provider";
import { timeAgo } from "@/lib/format";
import { trpc } from "@/lib/trpc";

const ICONS: Record<string, keyof typeof Feather.glyphMap> = {
  reply: "message-circle",
  project: "folder",
  event: "calendar",
  contest: "zap",
  system: "info",
};

export default function NotificationsScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const styles = createStyles(C);
  const router = useRouter();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const toast = useToast();
  const query = trpc.notifications.list.useQuery(undefined, { enabled: Boolean(user) });
  const markRead = trpc.notifications.markRead.useMutation({
    onSuccess: () => {
      utils.notifications.list.invalidate();
      utils.home.dashboard.invalidate();
      toast.show("Marked as read", "success");
    },
  });

  if (!user && typeof window === "undefined") { 
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24, alignItems: "center" }}>
          <Feather name="bell" size={24} color={C.faint} />
          <Txt variant="heading" style={{ marginTop: 10 }}>Sign in to see notifications</Txt>
          <Button title="Sign in to continue" onPress={() => router.push("/welcome")} style={{ marginTop: 16 }} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen responsive={responsive}>
      <BackBar
        right={
          query.data?.unread ? (
            <Pressable onPress={() => markRead.mutate({})}>
              <Txt variant="label" color={C.cobalt}>MARK ALL READ</Txt>
            </Pressable>
          ) : undefined
        }
      />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 30, width: "100%", maxWidth: 880, alignSelf: "center" }} showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.cobalt}>YOUR INBOX</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Notifications.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>
          Replies, contest calls, event changes and club announcements.
        </Txt>

        {query.isLoading ? (
          <LoadingView />
        ) : query.isError ? (
          <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} />
        ) : query.data?.items.length ? (
          <View style={{ gap: 14, marginTop: 20 }}>
            {(() => {
              const groups: Record<string, any[]> = {};
              for (const item of query.data.items) {
                const d = new Date(item.createdAt as never);
                const now = new Date();
                const diffDays = Math.floor((now.getTime() - d.getTime()) / 86400000);
                const label = diffDays <= 0 ? "Today" : diffDays === 1 ? "Yesterday" : diffDays < 7 ? "This week" : "Earlier";
                if (!groups[label]) groups[label] = [];
                groups[label].push(item);
              }
              const order = ["Today", "Yesterday", "This week", "Earlier"];
              return order.filter((l) => groups[l]?.length).map((label) => (
                <View key={label}>
                  <Txt variant="label" color={C.cobalt} style={{ marginBottom: 6 }}>{label}</Txt>
                  <View style={{ gap: 8 }}>
                    {groups[label].map((item) => (
                      <Pressable
                        key={item.id}
                        onPress={() => {
                          if (!item.read) markRead.mutate({ id: item.id });
                          if (item.link) router.push(item.link as never);
                        }}
                      >
                        <Card style={{ padding: 13, backgroundColor: item.read ? C.cream : C.limeSoft, borderColor: item.read ? C.line : C.lineDark }}>
                          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 11 }}>
                            <View style={[styles.icon, !item.read && { backgroundColor: C.cobalt, borderColor: C.cobalt }]}>
                              <Feather name={ICONS[item.kind] ?? "info"} size={15} color={item.read ? C.ink : C.onAccent} />
                            </View>
                            <View style={{ flex: 1 }}>
                              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                                <Txt variant="bodyBold" style={{ flex: 1 }} numberOfLines={2}>{item.title}</Txt>
                                {!item.read ? <View style={styles.dot} /> : null}
                              </View>
                              {item.body ? <Txt variant="caption" color={C.muted} style={{ marginTop: 3, lineHeight: 18 }} numberOfLines={3}>{item.body}</Txt> : null}
                              <Txt variant="monoSm" color={C.faint} style={{ marginTop: 6 }}>{timeAgo(item.createdAt).toUpperCase()}</Txt>
                            </View>
                            {item.link ? <Feather name="chevron-right" size={15} color={C.faint} /> : null}
                          </View>
                        </Card>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ));
            })()}
          </View>
        ) : (
          <View style={{ alignItems: "center", padding: 36 }}>
            <View style={styles.emptyIcon}>
              <Feather name="bell-off" size={22} color={C.cobalt} />
            </View>
            <Txt variant="heading">All quiet.</Txt>
            <Txt variant="body" color={C.muted} center style={{ marginTop: 6 }}>New replies and club updates will land here.</Txt>
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

const createStyles = (C: ReturnType<typeof useDesignColors>) => ({
  icon: { width: 34, height: 34, borderRadius: 10, backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, alignItems: "center" as const, justifyContent: "center" as const },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.cobalt },
  emptyIcon: { width: 52, height: 52, borderRadius: 26, backgroundColor: C.cobaltSoft, alignItems: "center" as const, justifyContent: "center" as const, marginBottom: 10 },
});
