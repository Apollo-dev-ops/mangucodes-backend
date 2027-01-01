import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import { useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Badge, Button, Card, EmptyState, ErrorView, LoadingView, Screen, Txt, useFocusState } from "@/components/kit";
import { CommonsRail } from "@/components/commons-rail";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

function ChannelRow({ name, meta, onOpen }: { name: string; meta: string; onOpen: () => void }) {
  const C = useDesignColors();
  const { focused, focusProps } = useFocusState();
  return (
    <View className="focus-within:outline-2 focus-within:outline-offset-2" style={{ borderRadius: 12 }}>
      <Pressable {...focusProps} onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Open channel ${name}`} style={{ borderRadius: 12, borderWidth: focused ? 2 : 0, borderColor: focused ? C.primary : "transparent" }}>
        <Card style={{ padding: 10 }}>
          <Txt variant="bodyBold" numberOfLines={1}>{name}</Txt>
          <Txt variant="caption" color={C.muted}>{meta}</Txt>
        </Card>
      </Pressable>
    </View>
  );
}

export default function CommunityHomeScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const gutter = responsive.horizontalGutter;
  const params = useLocalSearchParams<{ id?: string }>();
  const id = Number(params.id);
  const valid = Boolean(id) && !Number.isNaN(id);

  const home = trpc.commons.communities.home.useQuery({ communityId: id }, { enabled: valid, retry: false });

  if (!valid) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <EmptyState icon="users" title="Invalid community." />
      </Screen>
    );
  }

  const data = home.data;
  const community = data?.community;
  const announcements = (community?.announcements ?? []) as { title: string; body: string; createdAt?: string }[];
  const guidelines = (community?.guidelines ?? "") as string;

  const main = (
    <ScrollView contentContainerStyle={{ paddingHorizontal: responsive.isDesktop ? 0 : gutter, paddingBottom: 36, gap: 16 }}>
      {home.isLoading ? (
        <LoadingView label="Loading community" />
      ) : home.isError ? (
        <ErrorView message={getUserMessage(home.error)} onRetry={() => home.refetch()} />
      ) : !data || !community ? (
        <EmptyState icon="users" title="Community not found." body="It may have been removed." />
      ) : (
        <>
          <View>
            <Txt variant="caption" color={C.primary}>Community</Txt>
            <Txt variant="display" style={{ marginTop: 4 }}>{community.name}</Txt>
            {community.description ? <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>{community.description}</Txt> : null}
            <View style={{ flexDirection: "row", gap: 8, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
              <Badge label={community.visibility === "public" ? "Public" : community.visibility === "private" ? "Private" : "Invite only"} tone={community.visibility === "public" ? "success" : "default"} />
              <Txt variant="caption" color={C.muted}>/{community.slug} / {data.memberCount} member{data.memberCount === 1 ? "" : "s"}</Txt>
              {data.canManage ? (
                <Button title="Manage community" small variant="outline" onPress={() => router.push("/community-admin" as any)} accessibilityLabel="Open community admin" />
              ) : null}
            </View>
          </View>

          <View>
            <Txt variant="bodyBold">Channels</Txt>
            {data.channels.length === 0 ? (
              <View style={{ marginTop: 6 }}><EmptyState icon="hash" title="No channels yet." /></View>
            ) : (
              <View style={{ gap: 6, marginTop: 6 }}>
                {data.channels.map((ch: any) => (
                  <ChannelRow key={ch.id} name={ch.name} meta={`${ch.type} / ${ch.visibility}`} onOpen={() => router.push("/channels" as any)} />
                ))}
              </View>
            )}
          </View>

          <View>
            <Txt variant="bodyBold">Projects</Txt>
            {data.projects.length === 0 ? (
              <Txt variant="caption" color={C.muted} style={{ marginTop: 6 }}>No community projects yet.</Txt>
            ) : (
              <View style={{ gap: 6, marginTop: 6 }}>
                {data.projects.map((project: any) => (
                  <Card key={project.id} style={{ padding: 10 }}>
                    <Txt variant="bodyBold" numberOfLines={1}>{project.title}</Txt>
                    {project.summary ? <Txt variant="caption" color={C.muted} numberOfLines={2}>{project.summary}</Txt> : null}
                    <Txt variant="caption" color={C.faint}>{project.status}</Txt>
                  </Card>
                ))}
              </View>
            )}
          </View>

          <View>
            <Txt variant="bodyBold">Upcoming events</Txt>
            {data.events.length === 0 ? (
              <Txt variant="caption" color={C.muted} style={{ marginTop: 6 }}>No upcoming community events.</Txt>
            ) : (
              <View style={{ gap: 6, marginTop: 6 }}>
                {data.events.map((e: any) => (
                  <Card key={e.id} style={{ padding: 10 }}>
                    <Txt variant="bodyBold" numberOfLines={1}>{e.title}</Txt>
                    <Txt variant="caption" color={C.muted}>{new Date(e.startsAt).toLocaleString()} / {e.location ?? "TBA"}</Txt>
                  </Card>
                ))}
              </View>
            )}
          </View>

          <View>
            <Txt variant="bodyBold">Active members</Txt>
            {data.members.length === 0 ? (
              <Txt variant="caption" color={C.muted} style={{ marginTop: 6 }}>Member names are visible to community managers.</Txt>
            ) : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                {data.members.map((m: any) => (
                  <Badge key={m.userId} label={`Member #${m.userId}`} tone="default" />
                ))}
              </View>
            )}
          </View>
        </>
      )}
    </ScrollView>
  );

  const aside = data && community ? (
    <ScrollView contentContainerStyle={{ paddingBottom: 36, gap: 12 }}>
      <Card style={{ padding: 12, gap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Feather name="book-open" size={15} color={C.primary} />
          <Txt variant="bodyBold">Guidelines</Txt>
        </View>
        {guidelines.trim() ? (
          <Txt variant="body" color={C.ink}>{guidelines}</Txt>
        ) : (
          <Txt variant="caption" color={C.muted}>No guidelines have been published.</Txt>
        )}
      </Card>

      <Card style={{ padding: 12, gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Feather name="radio" size={15} color={C.primary} />
          <Txt variant="bodyBold">Announcements</Txt>
        </View>
        {announcements.length === 0 ? (
          <Txt variant="caption" color={C.muted}>No announcements.</Txt>
        ) : (
          announcements.map((item, index) => (
            <View key={`${item.title}-${index}`} style={{ gap: 2 }}>
              <Txt variant="bodyBold">{item.title}</Txt>
              <Txt variant="caption" color={C.muted}>{item.body}</Txt>
              {item.createdAt ? <Txt variant="caption" color={C.faint}>{new Date(item.createdAt).toLocaleDateString()}</Txt> : null}
            </View>
          ))
        )}
      </Card>

      <Card style={{ padding: 12, gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Feather name="folder" size={15} color={C.primary} />
          <Txt variant="bodyBold">Resources</Txt>
        </View>
        {data.resources.length === 0 ? (
          <Txt variant="caption" color={C.muted}>No resources yet.</Txt>
        ) : (
          data.resources.map((resource: any) => (
            <View key={resource.id} style={{ gap: 2 }}>
              <Txt variant="body" numberOfLines={1}>{resource.title}</Txt>
              {resource.description ? <Txt variant="caption" color={C.muted} numberOfLines={2}>{resource.description}</Txt> : null}
              {resource.url ? <Txt variant="caption" color={C.primary} numberOfLines={1}>{resource.url}</Txt> : null}
            </View>
          ))
        )}
      </Card>
    </ScrollView>
  ) : null;

  return (
    <Screen responsive={responsive}>
      <BackBar />
      {responsive.isDesktop ? (
        <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start", paddingHorizontal: 20, paddingTop: 8, flex: 1, minHeight: 0 }}>
          <View style={{ width: 220 }}><CommonsRail /></View>
          <View style={{ flex: 1, minWidth: 0 }}>{main}</View>
          <View style={{ width: 280 }}>{aside}</View>
        </View>
      ) : responsive.isTablet ? (
        <View style={{ flexDirection: "row", gap: 18, alignItems: "flex-start", paddingHorizontal: gutter, paddingTop: 8, flex: 1, minHeight: 0 }}>
          <View style={{ flex: 1.4, minWidth: 0 }}>{main}</View>
          <View style={{ flex: 1, minWidth: 0 }}>{aside}</View>
        </View>
      ) : (
        <>
          <View style={{ paddingHorizontal: gutter, paddingTop: 8 }}><CommonsRail /></View>
          {main}
          {aside ? <View style={{ paddingHorizontal: gutter }}>{aside}</View> : null}
        </>
      )}
    </Screen>
  );
}
