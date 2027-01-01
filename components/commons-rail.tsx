import { Feather } from "@expo/vector-icons";
import React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Card, ListRow, Txt } from "@/components/kit";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { useRouter, type Href } from "expo-router";

const DESTINATIONS = [
  { value: "conversations", label: "Conversations", icon: "message-square" as const, route: "/channels" },
  { value: "communities", label: "Communities", icon: "users" as const, route: "/channels" },
  { value: "overview", label: "Overview", icon: "grid" as const, route: "/community" },
  { value: "messages", label: "Messages", icon: "inbox" as const, route: "/messages" },
  { value: "live", label: "Live Rooms", icon: "radio" as const, route: "/live" },
  { value: "saved", label: "Saved", icon: "bookmark" as const, route: "/saved" },
  { value: "members", label: "Members", icon: "users" as const, route: "/members" },
  { value: "discussions", label: "Discussions", icon: "message-circle" as const, route: "/discussions" },
];

const QUICK_LINKS = [
  { icon: "hash" as const, title: "Channels", route: "/channels" as Href },
  { icon: "inbox" as const, title: "Messages", route: "/messages" as Href },
  { icon: "bookmark" as const, title: "Saved", route: "/saved" as Href },
  { icon: "shield" as const, title: "Moderation", route: "/moderation" as Href },
  { icon: "bell" as const, title: "Notifications", route: "/notification-settings" as Href },
  { icon: "user" as const, title: "Profile", route: "/commons-profile" as Href },
];

export function CommonsRail() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();

  if (responsive.isMobile) {
    const items = [...DESTINATIONS.map((d) => ({ key: d.value, label: d.label, icon: d.icon, route: d.route })), ...QUICK_LINKS.map((q) => ({ key: q.title, label: q.title, icon: q.icon, route: q.route }))];
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 8, gap: 8, paddingVertical: 6 }}>
        {items.map((item) => (
          <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={item.label} onPress={() => router.push(item.route as Href)} style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: C.subtle }, pressed && { backgroundColor: C.hover }]}>
            <Feather name={item.icon as any} size={14} color={C.primary} />
            <Txt variant="caption" color={C.ink}>{item.label}</Txt>
          </Pressable>
        ))}
      </ScrollView>
    );
  }

  return (
    <Card padded={false}>
      <View style={{ padding: 8 }}>
        <Txt variant="label" color={C.muted} style={{ paddingHorizontal: 8, paddingTop: 6, paddingBottom: 4 }}>Browse</Txt>
        {DESTINATIONS.map((item) => (
          <ListRow
            key={item.value}
            icon={item.icon}
            title={item.label}
            showChevron={false}
            onPress={() => router.push(item.route as Href)}
            style={{ minHeight: 42, paddingVertical: 8 }}
          />
        ))}
        <Txt variant="label" color={C.muted} style={{ paddingHorizontal: 8, paddingTop: 12, paddingBottom: 4 }}>Manage</Txt>
        {QUICK_LINKS.map((item) => (
          <ListRow
            key={item.title}
            icon={item.icon}
            title={item.title}
            showChevron={false}
            onPress={() => router.push(item.route as Href)}
            style={{ minHeight: 42, paddingVertical: 8 }}
          />
        ))}
      </View>
    </Card>
  );
}
