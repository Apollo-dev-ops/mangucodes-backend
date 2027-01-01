import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { Button, Card, Txt } from "@/components/kit";

const KEY = "mangucodes_cookie_consent";

export function CookieConsent() {
  const C = useDesignColors();
  const router = useRouter();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    try {
      const value = (globalThis as any)?.localStorage?.getItem?.(KEY);
      if (value !== "accepted") setVisible(true);
    } catch {
      setVisible(true);
    }
  }, []);

  if (!visible) return null;

  const accept = () => {
    try {
      (globalThis as any)?.localStorage?.setItem?.(KEY, "accepted");
    } catch {}
    setVisible(false);
  };

  return (
    <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 1000, padding: 12 }}>
      <Card style={{ maxWidth: 720, alignSelf: "center", width: "100%" }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
          <Feather name="shield" size={18} color={C.primary} style={{ marginTop: 2 }} />
          <View style={{ flex: 1 }}>
            <Txt variant="bodyBold">Cookies</Txt>
            <Txt variant="caption" color={C.muted} style={{ marginTop: 2 }}>
              We use essential cookies to keep you signed in and protect your account. See the Cookie Policy for details.
            </Txt>
          </View>
        </View>
        <View style={{ flexDirection: "row", gap: 8, marginTop: 10, justifyContent: "flex-end", flexWrap: "wrap" }}>
          <Button title="Cookie policy" variant="outline" small onPress={() => router.push("/legal")} />
          <Button title="Accept" variant="primary" small onPress={accept} />
        </View>
      </Card>
    </View>
  );
}
