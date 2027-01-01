import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { BackBar, Card, EmptyState, LoadingView, Screen, Txt } from "@/components/kit";
import { CommonsRail } from "@/components/commons-rail";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

const CATEGORIES = ["all", "communities", "channels", "members", "discussions"] as const;

export default function DiscoverScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("all");
  const [q, setQ] = useState("");
  const [offset, setOffset] = useState(0);
  const discover = trpc.commons.discover.useQuery({ category, q: q.trim() || undefined, limit: 20, offset });

  const body = (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 36 }}>
      <Txt variant="label" color={C.primary}>COMMONS</Txt>
      <Txt variant="display" style={{ marginTop: 4 }}>Discover.</Txt>
      <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>Communities, channels, members and discussions.</Txt>

      <View style={{ marginTop: 12 }}>
        <TextInput value={q} onChangeText={(v) => { setQ(v); setOffset(0); }} placeholder="Search discover" placeholderTextColor={C.faint} style={{ borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: C.surface }} />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 12 }}>
        {CATEGORIES.map((c) => (
          <Pressable key={c} onPress={() => { setCategory(c); setOffset(0); }} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: category === c ? C.primary : C.subtle }}>
            <Txt variant="caption" color={category === c ? C.white : C.ink}>{c}</Txt>
          </Pressable>
        ))}
      </ScrollView>

      {discover.isLoading ? <LoadingView label="Loading discover" /> : discover.isError ? <EmptyState icon="alert-circle" title="Could not load." /> : (
        <View style={{ gap: 16 }}>
          {(discover.data?.communities ?? []).length > 0 ? (
            <View>
              <Txt variant="label" color={C.primary}>COMMUNITIES</Txt>
              <View style={{ gap: 8, marginTop: 6 }}>
                {(discover.data!.communities as any[]).map((c: any) => (
                  <Pressable key={c.id} onPress={() => router.push(("/community-home?id=" + c.id) as any)}>
                    <Card style={{ padding: 12 }}>
                      <Txt variant="bodyBold">{c.name}</Txt>
                      {c.description ? <Txt variant="caption" color={C.muted} style={{ marginTop: 2 }}>{c.description}</Txt> : null}
                      {c.reason ? <Txt variant="caption" color={C.primary} style={{ marginTop: 2 }}>{c.reason}</Txt> : null}
                    </Card>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
          {(discover.data?.channels ?? []).length > 0 ? (
            <View>
              <Txt variant="label" color={C.primary}>CHANNELS</Txt>
              <View style={{ gap: 8, marginTop: 6 }}>
                {(discover.data!.channels as any[]).map((c: any) => (
                  <Card key={c.id} style={{ padding: 12 }}>
                    <Txt variant="bodyBold">{c.name}</Txt>
                    <Txt variant="caption" color={C.muted}>{c.visibility} · {c.type}</Txt>
                  </Card>
                ))}
              </View>
            </View>
          ) : null}
          {(discover.data?.members ?? []).length > 0 ? (
            <View>
              <Txt variant="label" color={C.primary}>MEMBERS</Txt>
              <View style={{ gap: 8, marginTop: 6 }}>
                {(discover.data!.members as any[]).map((m: any) => (
                  <Pressable key={m.userId ?? m.id} onPress={() => router.push(("/commons-profile?id=" + (m.userId ?? m.id)) as any)}>
                    <Card style={{ padding: 12, flexDirection: "row", alignItems: "center", gap: 10 }}>
                      <View style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: C.accentSurface, alignItems: "center", justifyContent: "center" }}>
                        <Feather name="user" size={14} color={C.primary} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Txt variant="bodyBold">{m.username ?? m.displayName ?? ("Member #" + (m.userId ?? m.id))}</Txt>
                        <Txt variant="caption" color={C.muted}>{m.presence ?? ""}</Txt>
                      </View>
                      <Feather name="chevron-right" size={14} color={C.muted} />
                    </Card>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
          {(discover.data?.discussions ?? []).length > 0 ? (
            <View>
              <Txt variant="label" color={C.primary}>DISCUSSIONS</Txt>
              <View style={{ gap: 8, marginTop: 6 }}>
                {(discover.data!.discussions as any[]).map((d: any) => (
                  <Card key={d.id} style={{ padding: 12 }}>
                    <Txt variant="bodyBold">{d.title}</Txt>
                    <Txt variant="caption" color={C.muted} numberOfLines={2} style={{ marginTop: 2 }}>{d.body}</Txt>
                  </Card>
                ))}
              </View>
            </View>
          ) : null}
          {(discover.data?.communities?.length || discover.data?.channels?.length || discover.data?.members?.length || discover.data?.discussions?.length) ? (
            <View style={{ alignItems: "center", marginTop: 8 }}>
              <Pressable onPress={() => setOffset((o) => o + 20)} style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8, backgroundColor: C.subtle }}>
                <Txt variant="caption" color={C.primary}>Load more</Txt>
              </Pressable>
            </View>
          ) : null}
          {!discover.data?.communities?.length && !discover.data?.channels?.length && !discover.data?.members?.length && !discover.data?.discussions?.length ? (
            <EmptyState icon="search" title="Nothing found." body="Try another category or search term." />
          ) : null}
        </View>
      )}
    </ScrollView>
  );

  return (
    <Screen responsive={responsive}>
      <BackBar />
      {responsive.isDesktop ? (
        <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start", paddingHorizontal: 20, paddingTop: 8 }}>
          <View style={{ width: 240 }}><CommonsRail /></View>
          <View style={{ flex: 1, minWidth: 0 }}>{body}</View>
        </View>
      ) : body}
    </Screen>
  );
}
