import { useDesignColors } from "@/hooks/use-design-colors";
import { getUserMessage } from "@/lib/userError";
import { useResponsive } from "@/hooks/use-responsive";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Card, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/components/toast-provider";
import { trpc } from "@/lib/trpc";

export default function RemindersScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const toast = useToast();
  const query = trpc.reminders.upcoming.useQuery(undefined, { enabled: Boolean(user) });
  const cancel = trpc.reminders.cancel.useMutation({ onSuccess: () => { utils.reminders.upcoming.invalidate(); toast.show("Reminder cancelled", "success"); } });

  if (!user && typeof window === "undefined") { 
    return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24, alignItems: "center" }}><Txt variant="heading">Sign in to see reminders</Txt><Button title="Sign in" onPress={() => router.push("/welcome")} style={{ marginTop: 16 }} /></View></Screen>;
  }
  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 30, width: "100%", maxWidth: 880, alignSelf: "center" }}>
        <Txt variant="label" color={C.cobalt}>UPCOMING</Txt>
        <Txt variant="display" level={1} style={{ marginTop: 4 }}>Reminders.</Txt>
        {query.isLoading ? <LoadingView /> : query.isError ? <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} /> : query.data?.items.length ? (
          <View style={{ gap: 8, marginTop: 20 }}>
            {query.data.items.map((r) => (
              <Card key={r.id} style={{ padding: 13 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 11 }}>
                  <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center" }}>
                    <Feather name="clock" size={15} color={C.ink} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyBold">{r.title}</Txt>
                    {r.body ? <Txt variant="caption" color={C.muted} style={{ marginTop: 3 }}>{r.body}</Txt> : null}
                    <Txt variant="monoSm" color={C.faint} style={{ marginTop: 6 }}>{new Date(r.dueAt as never).toLocaleString()}</Txt>
                  </View>
                  <Pressable onPress={() => cancel.mutate({ idempotencyKey: r.idempotencyKey })}>
                    <Feather name="x" size={14} color={C.faint} />
                  </Pressable>
                </View>
              </Card>
            ))}
          </View>
        ) : (
          <View style={{ alignItems: "center", padding: 36 }}>
            <Txt variant="heading">No upcoming reminders.</Txt>
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}
