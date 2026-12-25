import AsyncStorage from "@react-native-async-storage/async-storage";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { BackBar, Card, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";

export default function NotificationSettingsScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user, loading } = useAuth();
  const prefs = trpc.commons.notificationPrefs.get.useQuery(undefined, { enabled: Boolean(user) });
  const update = trpc.commons.notificationPrefs.update.useMutation({ onSuccess: () => prefs.refetch() });
  const [readReceipts, setReadReceipts] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem("readReceipts").then((v) => setReadReceipts(v === "true")).catch(() => {});
  }, []);
  const toggleReadReceipts = async () => {
    const next = !readReceipts;
    setReadReceipts(next);
    await AsyncStorage.setItem("readReceipts", String(next)).catch(() => {});
  };

  const mentionVal = prefs.data ? prefs.data.mentions : true;
  const replyVal = prefs.data ? prefs.data.replies : true;
  const dmVal = prefs.data ? prefs.data.dms : true;

  // Hold the sign-in gate until the session check settles, without dropping the heading.
  if (!user && loading) return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24 }}><Txt variant="display" level={1}>Notifications.</Txt></View><LoadingView label="Checking your session" /></Screen>;
  if (!user) return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24 }}><Txt variant="heading" level={1}>Sign in required</Txt></View></Screen>;
  if (prefs.isLoading) return <Screen responsive={responsive}><BackBar /><LoadingView label="Loading preferences" /></Screen>;

  const toggle = (val: boolean, key: "mentions" | "replies" | "dms") => {
    const next = !val;
    update.mutate({ [key]: next });
  };

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 36 }}>
        <Txt variant="label" color={C.cobalt}>COMMONS</Txt>
        <Txt variant="display" level={1} style={{ marginTop: 4 }}>Notifications.</Txt>
        <View style={{ gap: 10, marginTop: 16 }}>
          {[
            { label: "Mentions", value: mentionVal, key: "mentions" as const },
            { label: "Replies", value: replyVal, key: "replies" as const },
            { label: "Direct messages", value: dmVal, key: "dms" as const },
            { label: "Read receipts", value: readReceipts, key: "readReceipts" as const },
          ].map((item) => (
            <Pressable key={item.key} onPress={() => (item.key === "readReceipts" ? toggleReadReceipts() : toggle(item.value, item.key as "mentions" | "replies" | "dms"))}>
              <Card style={{ padding: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Txt variant="bodyBold">{item.label}</Txt>
                <Txt variant="caption" color={item.value ? C.green : C.muted}>{item.value ? "On" : "Off"}</Txt>
              </Card>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </Screen>
  );
}
