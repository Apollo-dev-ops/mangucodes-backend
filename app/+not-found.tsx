import { Stack, usePathname, useRouter } from "expo-router";
import React from "react";
import { Platform, View } from "react-native";

import { BrandMark } from "@/components/brand-mark";
import { Button, Txt } from "@/components/kit";
import { useColors } from "@/hooks/use-colors";

export default function NotFoundScreen() {
  const colors = useColors();
  const router = useRouter();
  const pathname = usePathname();
  const grid =
    Platform.OS === "web"
      ? ({
          backgroundImage: `linear-gradient(to right, ${colors.subtleBorder} 1px, transparent 1px), linear-gradient(to bottom, ${colors.subtleBorder} 1px, transparent 1px)`,
          backgroundSize: "32px 32px",
        } as never)
      : null;
  return (
    <>
      <Stack.Screen options={{ title: "Not found" }} />
      <View
        role="main"
        style={[{ flex: 1, minHeight: 480, backgroundColor: colors.background, alignItems: "center", justifyContent: "center", padding: 24 }, grid]}
      >
        <View style={{ width: "100%", maxWidth: 520, alignItems: "center", gap: 8 }}>
          <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" }}>
            <BrandMark size={56} />
          </View>
          <Txt variant="label" color={colors.primary} style={{ marginTop: 14 }}>
            Off the map
          </Txt>
          <Txt variant="display" level={1} center style={{ marginTop: 2 }}>
            Nothing lives at this address.
          </Txt>
          {pathname && pathname !== "/" ? (
            <Txt variant="monoSm" color={colors.muted} center selectable style={{ marginTop: 6 }}>
              {pathname}
            </Txt>
          ) : null}
          <Txt variant="body" color={colors.secondaryText} center style={{ marginTop: 6, maxWidth: 400 }}>
            The link may have moved with the new navigation, or it may never have existed.
          </Txt>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, justifyContent: "center", marginTop: 18 }}>
            <Button title="Go to club home" iconRight="arrow-right" onPress={() => router.replace("/")} />
            <Button title="Sign in" variant="outline" onPress={() => router.replace("/welcome")} />
          </View>
        </View>
      </View>
    </>
  );
}
