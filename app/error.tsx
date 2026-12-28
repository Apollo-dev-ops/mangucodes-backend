import { Link, Stack, useLocalSearchParams } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { useDesignColors } from "@/hooks/use-design-colors";

export default function ErrorScreen({ error, retry }: { error: Error; retry: () => void }) {
  const C = useDesignColors();
  return (
    <>
      <Stack.Screen options={{ title: "Something went wrong" }} />
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 }}>
        <Text style={{ fontSize: 20, fontWeight: "700", color: C.ink }}>Something went wrong</Text>
        <Text style={{ color: C.muted, textAlign: "center", maxWidth: 360 }}>
          {error?.message ?? "An unexpected error occurred."}
        </Text>
        <View style={{ flexDirection: "row", gap: 12 }}>
          <Pressable onPress={retry} style={{ paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.cobalt, borderRadius: 8 }}>
            <Text style={{ color: "#fff", fontWeight: "600" }}>Try again</Text>
          </Pressable>
          <Link href="/" asChild>
            <Pressable style={{ paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.cream, borderRadius: 8, borderWidth: 1, borderColor: C.line }}>
              <Text style={{ color: C.ink, fontWeight: "600" }}>Go home</Text>
            </Pressable>
          </Link>
        </View>
      </View>
    </>
  );
}