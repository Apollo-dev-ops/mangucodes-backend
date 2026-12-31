import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { ScrollView, View } from "react-native";

import { BackBar, Button, Card, EmptyState, ListRow, Screen, Txt } from "@/components/kit";
import { RADIUS } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

/** Gate for every AI Platform page. The server also rejects non-admins. */
export function AdminGate({ children }: { children: React.ReactNode }) {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user, loading } = useAuth();
  const me = trpc.auth.me.useQuery(undefined, { enabled: Boolean(user) });

  if (loading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <Txt variant="body" color={C.muted} style={{ padding: 24 }}>Checking your account…</Txt>
      </Screen>
    );
  }

  if (!user) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24, alignItems: "center" }}>
          <Feather name="lock" size={24} color={C.faint} />
          <Txt variant="heading" style={{ marginTop: 10 }}>Sign in required</Txt>
          <Txt variant="body" color={C.muted} style={{ marginTop: 6, textAlign: "center" }}>
            The AI Platform is for platform administrators.
          </Txt>
          <Button title="Sign in" onPress={() => router.push("/welcome")} style={{ marginTop: 16 }} />
        </View>
      </Screen>
    );
  }

  if (me.data?.role !== "admin") {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <EmptyState
          icon="shield-off"
          title="Administrators only"
          body="Your account does not hold the platform administrator role."
          action="Back to settings"
          onAction={() => router.push("/settings")}
        />
      </Screen>
    );
  }

  return <>{children}</>;
}

export function PlatformPage({
  eyebrow,
  title,
  subtitle,
  children,
  right,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  right?: React.ReactNode;
}) {
  const C = useDesignColors();
  const responsive = useResponsive();
  return (
    <Screen responsive={responsive}>
      <BackBar right={right} />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: responsive.isDesktop ? 36 : 20, paddingBottom: 40, gap: 16 }}
        showsVerticalScrollIndicator={false}
      >
        <View>
          <Txt variant="label" color={C.cobalt}>{eyebrow}</Txt>
          <Txt variant="display" level={1} style={{ marginTop: 4 }}>{title}</Txt>
          {subtitle ? <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>{subtitle}</Txt> : null}
        </View>
        {children}
      </ScrollView>
    </Screen>
  );
}

export function StatGrid({ items }: { items: { label: string; value: string | number; hint?: string }[] }) {
  const C = useDesignColors();
  const responsive = useResponsive();
  const columns = responsive.isMobile ? 2 : items.length > 4 ? 4 : items.length;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
      {items.map((item) => (
        <Card key={item.label} style={{ flexGrow: 1, flexBasis: `${Math.max(20, Math.floor(100 / columns) - 4)}%`, minWidth: 140 }}>
          <Txt variant="label" color={C.muted}>{item.label}</Txt>
          <Txt variant="h2" style={{ marginTop: 4 }}>{typeof item.value === "number" ? item.value.toLocaleString() : item.value}</Txt>
          {item.hint ? <Txt variant="caption" color={C.muted} style={{ marginTop: 2 }}>{item.hint}</Txt> : null}
        </Card>
      ))}
    </View>
  );
}

export function StatusPill({ label, tone }: { label: string; tone: "ok" | "warn" | "bad" | "info" }) {
  const C = useDesignColors();
  const map = {
    ok: { bg: C.successSurface, fg: C.success },
    warn: { bg: C.warningSurface, fg: C.warning },
    bad: { bg: C.errorSurface, fg: C.error },
    info: { bg: C.infoSurface, fg: C.info },
  } as const;
  const { bg, fg } = map[tone];
  return (
    <View style={{ backgroundColor: bg, borderRadius: RADIUS.pill, paddingHorizontal: 9, paddingVertical: 4, alignSelf: "flex-start" }}>
      <Txt variant="monoSm" color={fg}>{label}</Txt>
    </View>
  );
}

export function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const C = useDesignColors();
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.line }}>
      <Txt variant="body" color={C.muted}>{label}</Txt>
      <Txt variant={mono ? "monoSm" : "body"} style={{ flexShrink: 1, textAlign: "right" }}>{value}</Txt>
    </View>
  );
}

export function Notice({ children, tone = "info" }: { children: React.ReactNode; tone?: "info" | "warn" }) {
  const C = useDesignColors();
  return (
    <View
      style={{
        borderLeftWidth: 3,
        borderLeftColor: tone === "warn" ? C.warning : C.cobalt,
        backgroundColor: tone === "warn" ? C.warningSurface : C.accentSurface,
        padding: 10,
        borderRadius: RADIUS.sm,
      }}
    >
      <Txt variant="caption" color={C.ink}>{children}</Txt>
    </View>
  );
}

export function PlatformNav({ current }: { current: string }) {
  const C = useDesignColors();
  const router = useRouter();
  const items: { key: string; title: string; subtitle: string; route: string; icon: keyof typeof Feather.glyphMap }[] = [
    { key: "overview", title: "Overview", subtitle: "Health, counts and warnings", route: "/platform", icon: "grid" },
    { key: "analytics", title: "Analytics", subtitle: "Users, learning and practice metrics", route: "/platform/analytics", icon: "trending-up" },
    { key: "models", title: "Models and providers", subtitle: "Registry, versions, provider setup", route: "/platform/models", icon: "cpu" },
    { key: "knowledge", title: "Knowledge", subtitle: "Documents, verification, embeddings", route: "/platform/knowledge", icon: "book-open" },
    { key: "feedback", title: "Feedback", subtitle: "User ratings on AI answers", route: "/platform/feedback", icon: "message-square" },
    { key: "security", title: "AI security", subtitle: "Incidents and blocking records", route: "/platform/security", icon: "shield" },
    { key: "integrations", title: "Integrations", subtitle: "Freebuff and AI event queue", route: "/platform/integrations", icon: "repeat" },
    { key: "usage", title: "Usage and limits", subtitle: "Tokens, requests, per-user use", route: "/platform/usage", icon: "bar-chart-2" },
    { key: "judge", title: "Judge", subtitle: "Evaluations, appeals, Judge0", route: "/platform/judge", icon: "award" },
    { key: "miko", title: "Miko", subtitle: "Service health and quality", route: "/platform/miko", icon: "message-circle" },
    { key: "audit", title: "Audit and tools", subtitle: "Admin history and tool policy", route: "/platform/audit", icon: "list" },
  ];
  return (
    <Card padded={false}>
      {items
        .filter((item) => item.key !== current)
        .slice(0, 5)
        .map((item, index) => (
          <View key={item.key} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
            <ListRow icon={item.icon} title={item.title} subtitle={item.subtitle} onPress={() => router.push(item.route as never)} style={{ borderRadius: 0 }} />
          </View>
        ))}
    </Card>
  );
}
