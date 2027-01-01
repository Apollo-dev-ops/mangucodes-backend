import { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { trpc } from "@/lib/trpc";
import { themeColors } from "@/theme.config";

const CHANNELS = [
  { id: "dm", name: "Direct messages", importance: Notifications.AndroidImportance.HIGH },
  { id: "mentions", name: "Mentions and replies", importance: Notifications.AndroidImportance.HIGH },
  { id: "community", name: "Community activity", importance: Notifications.AndroidImportance.DEFAULT },
  { id: "events", name: "Events and reminders", importance: Notifications.AndroidImportance.HIGH },
  { id: "projects", name: "Project activity", importance: Notifications.AndroidImportance.DEFAULT },
  { id: "learning", name: "Learning and practice", importance: Notifications.AndroidImportance.DEFAULT },
  { id: "system", name: "Important system notices", importance: Notifications.AndroidImportance.HIGH },
];

export function useNotificationSync(enabled: boolean) {
  const router = useRouter();
  const utils = trpc.useUtils();
  const lastHandled = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let mounted = true;

    // Android notification channels
    if (Platform.OS === "android") {
      for (const ch of CHANNELS) {
        Notifications.setNotificationChannelAsync(ch.id, {
          name: ch.name,
          importance: ch.importance,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: themeColors.accent.light,
        }).catch(() => {});
      }
    }

    // Actionable notification categories
    Notifications.setNotificationCategoryAsync("message", [
      { identifier: "mark_read", buttonTitle: "Mark as read", options: { opensAppToForeground: false } },
      { identifier: "reply", buttonTitle: "Reply", options: { opensAppToForeground: true } },
    ]).catch(() => {});
    Notifications.setNotificationCategoryAsync("mention", [
      { identifier: "mark_read", buttonTitle: "Mark as read", options: { opensAppToForeground: false } },
    ]).catch(() => {});

    const handleResponse = async (response: Notifications.NotificationResponse) => {
      const id = response.notification.request.identifier;
      if (lastHandled.current === id && response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      lastHandled.current = id;
      const data = response.notification.request.content.data as { link?: string; notificationId?: number; conversationId?: number } | undefined;

      if (response.actionIdentifier === "mark_read" && data?.notificationId) {
        try { await (utils.client as any).notifications.markRead.mutate({ id: data.notificationId }); } catch {}
        utils.notifications.list.invalidate();
        utils.notifications.unreadCount.invalidate();
        return;
      }

      if (response.actionIdentifier === "reply" && data?.conversationId && response.userText) {
        try {
          await (utils.client as any).messages.send.mutate({ conversationId: data.conversationId, content: response.userText });
        } catch {}
        utils.notifications.list.invalidate();
        utils.notifications.unreadCount.invalidate();
        return;
      }

      if (data?.link) {
        router.push(data.link as never);
      }
      if (data?.notificationId) {
        try { await (utils.client as any).notifications.markRead.mutate({ id: data.notificationId }); } catch {}
      }
      utils.notifications.list.invalidate();
      utils.notifications.unreadCount.invalidate();
    };

    const sub = Notifications.addNotificationResponseReceivedListener((r) => { void handleResponse(r); });
    // Cold launch
    Notifications.getLastNotificationResponseAsync().then((r) => {
      if (r && mounted) void handleResponse(r);
    });

    // Realtime sync: poll while app is active
    const interval = setInterval(() => {
      if (AppState.currentState === "active") {
        utils.notifications.list.invalidate();
        utils.notifications.unreadCount.invalidate();
      }
    }, 15000);

    const appStateSub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        utils.notifications.list.invalidate();
        utils.notifications.unreadCount.invalidate();
      }
    });

    return () => {
      mounted = false;
      sub.remove();
      appStateSub.remove();
      clearInterval(interval);
    };
  }, [enabled, router, utils]);
}
