import { Link, Stack } from "expo-router";
import { View } from "react-native";

import { Button, Screen, Txt } from "@/components/kit";
import { SPACE } from "@/constants/design";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";

export default function ErrorScreen({ error, retry }: { error?: Error; retry?: () => void }) {
  const C = useDesignColors();
  const responsive = useResponsive();
  return (
    <>
      <Stack.Screen options={{ title: "Something went wrong" }} />
      <Screen responsive={responsive}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: SPACE.lg, gap: SPACE.sm }}>
          <Txt variant="heading" level={1} center>Something went wrong</Txt>
          <Txt variant="body" color={C.muted} center style={{ maxWidth: 360 }}>
            {error?.message ?? "An unexpected error occurred."}
          </Txt>
          <View style={{ flexDirection: "row", gap: SPACE.sm, flexWrap: "wrap", justifyContent: "center" }}>
            <Button title="Try again" onPress={() => retry?.()} />
            <Link href="/" asChild>
              <Button title="Go home" variant="outline" />
            </Link>
          </View>
        </View>
      </Screen>
    </>
  );
}
