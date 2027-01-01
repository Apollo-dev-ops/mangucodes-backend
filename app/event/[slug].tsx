import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useNow } from "@/hooks/use-now";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { Markdown } from "@/components/markdown";
import { EVENT_KIND, RADIUS } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/components/toast-provider";
import { formatDate, formatTime } from "@/lib/format";
import { trpc } from "@/lib/trpc";

export default function EventScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const now = useNow();
  const styles = createStyles(C);
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const toast = useToast();
  const query = trpc.events.detail.useQuery({ slug: slug ?? "" }, { enabled: Boolean(slug) });
  const register = trpc.events.register.useMutation({
    onSuccess: () => {
      utils.events.detail.invalidate({ slug });
      utils.events.list.invalidate();
      toast.show("Registered for event", "success");
    },
  });
  const cancel = trpc.events.cancel.useMutation({
    onSuccess: () => {
      utils.events.detail.invalidate({ slug });
      utils.events.list.invalidate();
      toast.show("Registration cancelled", "success");
    },
  });

  if (query.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView label="Loading event" />
      </Screen>
    );
  }
  if (query.isError || !query.data) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(query.error, "This event could not be found.")} onRetry={() => query.refetch()} />
      </Screen>
    );
  }

  const event = query.data;
  const past = event.startsAt.getTime() < now;
  const full = event.capacity !== null && event.registeredCount >= event.capacity;

  return (
    <Screen responsive={responsive}>
      <BackBar right={<Chip label={EVENT_KIND[event.kind]?.toUpperCase() ?? event.kind.toUpperCase()} tone="primary" />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 }}>
          <View style={styles.dateBox}>
            <Txt variant="title" style={{ fontSize: 26, lineHeight: 29 }}>{new Date(event.startsAt).getDate()}</Txt>
            <Txt variant="label" color={C.primary}>{new Date(event.startsAt).toLocaleDateString(undefined, { month: "short" })}</Txt>
          </View>
          <View style={{ flex: 1 }}>
            <Txt variant="label" color={C.primary}>{formatDate(event.startsAt).toUpperCase()}</Txt>
            <Txt variant="bodyBold" style={{ marginTop: 3 }}>{formatTime(event.startsAt)} – {event.endsAt ? formatTime(event.endsAt) : "late"}</Txt>
            <Txt variant="monoSm" color={C.muted} style={{ marginTop: 2 }}>{event.location ?? "Venue TBA"}</Txt>
          </View>
        </View>

        {event.community?.slug ? <Txt variant="monoSm" color={C.primary} style={{ marginTop: 6 }}>{event.community.icon} {event.community.name}</Txt> : null}
        <Txt variant="display" style={{ marginTop: 16 }}>{event.title}</Txt>

        <View style={{ flexDirection: "row", gap: 9, marginTop: 14 }}>
          <View style={styles.stat}>
            <Txt variant="title" style={{ fontSize: 22 }}>{event.registeredCount}</Txt>
            <Txt variant="label" color={C.faint}>REGISTERED</Txt>
          </View>
          <View style={styles.stat}>
            <Txt variant="title" style={{ fontSize: 22 }}>{event.capacity ?? "∞"}</Txt>
            <Txt variant="label" color={C.faint}>CAPACITY</Txt>
          </View>
          <View style={styles.stat}>
            <Txt variant="title" style={{ fontSize: 22 }}>{past ? "DONE" : full ? "FULL" : "OPEN"}</Txt>
            <Txt variant="label" color={C.faint}>STATUS</Txt>
          </View>
        </View>

        {event.description ? (
          <View style={{ marginTop: 22 }}>
            <Markdown content={event.description} />
          </View>
        ) : null}

        <Card style={{ marginTop: 20, backgroundColor: C.cream }}>
          <Txt variant="label" color={C.primary}>BRING</Txt>
          <View style={{ gap: 6, marginTop: 7 }}>
            {["Your laptop if you have one (lab machines are reserved)", "A notebook for ideas and bugs", "A friend who has never coded"].map((item) => (
              <View key={item} style={{ flexDirection: "row", gap: 8 }}>
                <Txt variant="monoSm" color={C.primary}>—</Txt>
                <Txt variant="body" style={{ flex: 1, lineHeight: 21 }}>{item}</Txt>
              </View>
            ))}
          </View>
        </Card>

        {!past ? (
          event.registered ? (
            <View style={{ marginTop: 18 }}>
              <Card tone="accent" style={{ borderColor: C.ink, flexDirection: "row", alignItems: "center", gap: 10 }}>
                <Feather name="check-circle" size={20} color={C.ink} />
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyBold">You are on the list.</Txt>
                  <Txt variant="caption" color={C.inkSoft}>See you at {event.location ?? "the lab"}.</Txt>
                </View>
              </Card>
              <Pressable onPress={() => cancel.mutate({ eventId: event.id })} style={{ marginTop: 10 }}>
                <Txt variant="monoSm" color={C.faint} center>CANCEL MY REGISTRATION</Txt>
              </Pressable>
            </View>
          ) : (
            <Button
              title={full ? "Event full" : user ? "Save my seat" : "Sign in to register"}
              icon={full ? "x" : "arrow-right"}
              disabled={full}
              loading={register.isPending}
              onPress={() => (user ? register.mutate({ eventId: event.id }) : router.push("/welcome"))}
              style={{ marginTop: 18 }}
            />
          )
        ) : (
          <Card style={{ marginTop: 18, backgroundColor: C.paper }}>
            <Txt variant="bodyBold">This event has ended.</Txt>
            <Txt variant="caption" color={C.muted} style={{ marginTop: 4 }}>Photos and notes are usually posted in The Lab within a week.</Txt>
          </Card>
        )}
      </ScrollView>
    </Screen>
  );
}

const createStyles = (C: ReturnType<typeof useDesignColors>) => ({
  dateBox: { width: 64, height: 64, borderRadius: 14, backgroundColor: C.accentSurface, alignItems: "center" as const, justifyContent: "center" as const },
  stat: { flex: 1, backgroundColor: C.cream, borderWidth: 1, borderColor: C.line, borderRadius: RADIUS.md, padding: 11 },
});
