import { Stack, useLocalSearchParams } from "expo-router";
import { ActivityIndicator, Keyboard, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";

const LANGUAGES = ["javascript", "typescript", "python", "cpp", "markdown"] as const;
type Language = (typeof LANGUAGES)[number];

interface Snippet {
  code: string;
  language: Language;
  updatedAt: string;
}

function storageKey(id: string) {
  return `snippet:${id}`;
}

export default function EditorScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { id } = useLocalSearchParams<{ id: string }>();
  const snippetId = (id ?? "").toString();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [language, setLanguage] = useState<Language>("javascript");
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const codeRef = useRef(code);
  codeRef.current = code;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const raw = await AsyncStorage.getItem(storageKey(snippetId));
      if (raw) {
        const parsed = JSON.parse(raw) as Snippet;
        setCode(parsed.code ?? "");
        setLanguage((LANGUAGES as readonly string[]).includes(parsed.language) ? (parsed.language as Language) : "javascript");
        setSavedAt(parsed.updatedAt ?? null);
      } else {
        setCode("");
        setSavedAt(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load snippet.");
    } finally {
      setLoading(false);
    }
  }, [snippetId]);

  useEffect(() => {
    if (!snippetId) {
      setError("Missing snippet id.");
      setLoading(false);
      return;
    }
    void load();
  }, [snippetId, load]);

  const format = useCallback(() => {
    setCode((prev) =>
      prev
        .split("\n")
        .map((line) => (line.trim() === "" ? "" : "  " + line.trimStart()))
        .join("\n"),
    );
  }, []);

  const save = useCallback(async () => {
    if (!snippetId) return;
    setSaving(true);
    setError(null);
    try {
      const payload: Snippet = { code: codeRef.current, language, updatedAt: new Date().toISOString() };
      await AsyncStorage.setItem(storageKey(snippetId), JSON.stringify(payload));
      setSavedAt(payload.updatedAt);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save snippet.");
    } finally {
      setSaving(false);
    }
  }, [snippetId, language]);

  // Keyboard shortcut: Ctrl/Cmd+S to save (web).
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        void save();
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === "Enter")) {
        e.preventDefault();
        format();
      }
    };
    (globalThis as any).document?.addEventListener("keydown", handler);
    return () => (globalThis as any).document?.removeEventListener("keydown", handler);
  }, [save, format]);

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ title: `Snippet ${snippetId}` }} />
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator color={C.cobalt} />
          <Text style={{ marginTop: 8, color: C.muted }}>Loading snippet…</Text>
        </View>
      </>
    );
  }

  if (error) {
    return (
      <>
        <Stack.Screen options={{ title: `Snippet ${snippetId}` }} />
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 }}>
          <Text style={{ color: C.red, textAlign: "center" }}>{error}</Text>
          <Pressable onPress={() => void load()} style={{ paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.cobalt, borderRadius: 8 }}>
            <Text style={{ color: "#fff", fontWeight: "600" }}>Retry</Text>
          </Pressable>
        </View>
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: `Snippet ${snippetId}` }} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <Text style={{ fontWeight: "700", color: C.ink, fontSize: 18 }}>Snippet {snippetId}</Text>
          {LANGUAGES.map((lang) => (
            <Pressable
              key={lang}
              onPress={() => setLanguage(lang)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 6,
                backgroundColor: language === lang ? C.cobalt : C.cream,
                borderWidth: 1,
                borderColor: C.line,
              }}
            >
              <Text style={{ color: language === lang ? "#fff" : C.ink, fontSize: 12, fontWeight: "600" }}>{lang}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput
          value={code}
          onChangeText={setCode}
          multiline
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          placeholder="// write your code here"
          style={{
            minHeight: 240,
            borderWidth: 1,
            borderColor: C.line,
            borderRadius: 10,
            padding: 12,
            fontFamily: Platform.OS === "web" ? "monospace" : undefined,
            fontSize: 14,
            color: C.ink,
            backgroundColor: C.cream,
            textAlignVertical: "top",
          }}
        />
        <View style={{ flexDirection: "row", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <Pressable
            onPress={() => void save()}
            disabled={saving}
            style={{ paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.cobalt, borderRadius: 8, opacity: saving ? 0.6 : 1 }}
          >
            <Text style={{ color: "#fff", fontWeight: "600" }}>{saving ? "Saving…" : "Save"}</Text>
          </Pressable>
          <Pressable
            onPress={format}
            style={{ paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.cream, borderRadius: 8, borderWidth: 1, borderColor: C.line }}
          >
            <Text style={{ color: C.ink, fontWeight: "600" }}>Format</Text>
          </Pressable>
          {savedAt ? (
            <Text style={{ color: C.muted, fontSize: 12 }}>Saved {new Date(savedAt).toLocaleTimeString()}</Text>
          ) : null}
          <Text style={{ color: C.faint, fontSize: 12 }}>Ctrl/Cmd+S to save</Text>
        </View>
      </ScrollView>
    </>
  );
}