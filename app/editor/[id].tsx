import { Stack, useLocalSearchParams } from "expo-router";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";

export default function EditorScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { id } = useLocalSearchParams<{ id: string }>();

  return (
    <>
      <Stack.Screen options={{ title: `Snippet ${id ?? ""}` }} />
      <ScrollView contentContainerStyle={{ padding: 24, gap: 12 }}>
        <Text style={{ fontSize: 22, fontWeight: "700", color: C.ink }}>Snippet editor</Text>
        <Text style={{ color: C.muted }}>Editing snippet {id}.</Text>
        <View style={{ minHeight: 200, borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 12, backgroundColor: C.cream }}>
          <Text style={{ fontFamily: "monospace", color: C.ink }}>// code goes here</Text>
        </View>
        <Pressable style={{ padding: 12, backgroundColor: C.cobalt, borderRadius: 8, alignSelf: "flex-start" }}>
          <Text style={{ color: "#fff", fontWeight: "600" }}>Save</Text>
        </Pressable>
      </ScrollView>
    </>
  );
}