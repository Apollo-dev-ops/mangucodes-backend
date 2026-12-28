import { Link, Stack } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";

export default function NotFoundScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  return (
    <>
      <Stack.Screen options={{ title: "Not found" }} />
      <View style={[styles.container, { backgroundColor: C.paper }]}>
        <Text style={[styles.title, { color: C.ink }]}>Page not found</Text>
        <Text style={[styles.body, { color: C.muted }]}>
          The page you are looking for does not exist or has moved.
        </Text>
        <Link href="/" asChild>
          <Pressable style={[styles.button, { backgroundColor: C.cobalt }]}>
            <Text style={styles.buttonText}>Go home</Text>
          </Pressable>
        </Link>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 },
  title: { fontSize: 24, fontWeight: "700" },
  body: { fontSize: 15, textAlign: "center", maxWidth: 360 },
  button: { paddingHorizontal: 20, paddingVertical: 12, borderRadius: 10, marginTop: 8 },
  buttonText: { color: "#fff", fontWeight: "600", fontSize: 15 },
});