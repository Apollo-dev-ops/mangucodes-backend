import { useRouter, type Href } from "expo-router";
import React from "react";
import { ScrollView, View } from "react-native";

import { BackBar, Card, ListRow, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

type Section = { label: string; items: { icon: "users" | "shield" | "sliders" | "message-square" | "check-circle" | "list" | "clock" | "key" | "cpu"; title: string; subtitle: string; route: Href }[] };

const AI_PLATFORM: Section = {
  label: "AI platform",
  items: [
    { icon: "cpu", title: "AI Platform", subtitle: "Models, knowledge, usage and audit for Miko and Judge", route: "/platform" as Href },
  ],
};

const OPERATIONAL: Section = {
  label: "Operational management",
  items: [
    { icon: "list", title: "Learning access", subtitle: "Learning paths and platform learning roles", route: "/learning-manage" },
    { icon: "list", title: "Contest access", subtitle: "Contests and their role scopes", route: "/contests-manage" },
    { icon: "list", title: "Event access", subtitle: "Events and their role scopes", route: "/events-manage" },
    { icon: "list", title: "Support access", subtitle: "Support tickets and scopes", route: "/support-manage" },
    { icon: "list", title: "Workspaces", subtitle: "Create and manage workspaces", route: "/workspaces-manage" },
  ],
};

const SECTIONS: Section[] = [
  {
    label: "Roles and access",
    items: [
      { icon: "users", title: "Community admin", subtitle: "Members, roles and expiry in your communities", route: "/community-admin" },
      { icon: "users", title: "Platform staff", subtitle: "Platform role assignments", route: "/platform-staff" },
      { icon: "sliders", title: "Role builder", subtitle: "Create a custom community role", route: "/role-builder" },
      { icon: "message-square", title: "Group admin", subtitle: "Owner, admin and member roles in group chats", route: "/group-admin" },
      { icon: "key", title: "Scope access", subtitle: "Assignments for every supported scope", route: "/scope-access" },
    ],
  },
  {
    label: "Governance",
    items: [
      { icon: "check-circle", title: "Approval queue", subtitle: "Assignments that wait for approval", route: "/approval-queue" },
      { icon: "clock", title: "Expiring assignments", subtitle: "Assignments that end in the next 30 days", route: "/expiring-assignments" },
      { icon: "list", title: "Audit centre", subtitle: "Role change history", route: "/audit-centre" },
    ],
  },
];

export default function AdminCentreScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const me = trpc.auth.me.useQuery(undefined, { enabled: Boolean(user) });
  const isAdmin = me.data?.role === "admin";
  const canUseAdmin = isAdmin;
  const router = useRouter();
  const gutter = responsive.horizontalGutter;

  if (!user && typeof window === "undefined") { 
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24 }}>
          <Txt variant="heading">Sign in required</Txt>
          <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>Admin tools need an account.</Txt>
        </View>
      </Screen>
    );
  }

  if (!me.isLoading && !canUseAdmin) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24 }}>
          <Txt variant="heading">You do not have access.</Txt>
          <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>
            Admin tools are for platform administrators and staff only. Ask a club organiser if you need access.
          </Txt>
        </View>
      </Screen>
    );
  }

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 36 }}>
        <Txt variant="label" color={C.cobalt}>ADMIN CENTRE</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Admin &amp; access.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>
          Roles, approvals, expiry and history. Each screen checks your permissions.
        </Txt>

        {([isAdmin ? AI_PLATFORM : null, isAdmin ? OPERATIONAL : null, ...(isAdmin ? SECTIONS : SECTIONS.map((section) => ({ ...section, items: section.items.filter((item) => item.route !== "/platform-staff" && item.route !== "/scope-access" && item.route !== "/audit-centre") })))].filter(Boolean) as Section[]).map((section) => (
          <View key={section.label} style={{ marginTop: 18 }}>
            <Txt variant="label" color={C.muted} style={{ marginBottom: 8 }}>{section.label}</Txt>
            <Card padded={false}>
              {section.items.map((item, index) => (
                <View key={item.title} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
                  <ListRow
                    icon={item.icon}
                    title={item.title}
                    subtitle={item.subtitle}
                    onPress={() => router.push(item.route)}
                    style={{ borderRadius: 0 }}
                  />
                </View>
              ))}
            </Card>
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}
