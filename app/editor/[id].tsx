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
  version: number;
}

interface VersionEntry {
  version: number;
  code: string;
  savedAt: string;
}

const VERSION_LIMIT = 10;

function storageKey(id: string) {
  return `snippet:${id}`;
}
function versionsKey(id: string) {
  return `snippet:${id}:versions`;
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
  const [version, setVersion] = useState(0);
  const [versions, setVersions] = useState<VersionEntry[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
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
        setVersion(parsed.version ?? 0);
      } else {
        setCode("");
        setSavedAt(null);
        setVersion(0);
      }
      const vraw = await AsyncStorage.getItem(versionsKey(snippetId));
      if (vraw) {
        const parsed = JSON.parse(vraw) as VersionEntry[];
        setVersions(Array.isArray(parsed) ? parsed : []);
      } else {
        setVersions([]);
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
      const nextVersion = version + 1;
      const payload: Snippet = { code: codeRef.current, language, updatedAt: new Date().toISOString(), version: nextVersion };
      await AsyncStorage.setItem(storageKey(snippetId), JSON.stringify(payload));
      const entry: VersionEntry = { version: nextVersion, code: codeRef.current, savedAt: payload.updatedAt };
      const nextVersions = [entry, ...versions].slice(0, VERSION_LIMIT);
      await AsyncStorage.setItem(versionsKey(snippetId), JSON.stringify(nextVersions));
      setVersions(nextVersions);
      setVersion(nextVersion);
      setSavedAt(payload.updatedAt);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save snippet.");
    } finally {
      setSaving(false);
    }
  }, [snippetId, language, version, versions]);

  const restoreVersion = useCallback(async (entry: VersionEntry) => {
    setCode(entry.code);
    codeRef.current = entry.code;
    setShowHistory(false);
  }, []);

  // Keyboard shortcuts (web): Ctrl/Cmd+S save, Ctrl/Cmd+Enter format, Tab indent, Enter auto-indent.
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLTextAreaElement | null;
      if (!target || target.tagName !== "TEXTAREA") return;
      if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        void save();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        format();
        return;
      }
      if (e.key === "Tab") {
        e.preventDefault();
        const start = target.selectionStart ?? 0;
        const end = target.selectionEnd ?? 0;
        const value = target.value;
        const next = value.slice(0, start) + "  " + value.slice(end);
        setCode(next);
        codeRef.current = next;
        requestAnimationFrame(() => {
          target.selectionStart = target.selectionEnd = start + 2;
        });
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const start = target.selectionStart ?? 0;
        const value = target.value;
        const before = value.slice(0, start);
        const after = value.slice(start);
        const lineStart = before.lastIndexOf("\n") + 1;
        const currentLine = before.slice(lineStart);
        const indentMatch = currentLine.match(/^(\s*)/);
        const indent = indentMatch ? indentMatch[1] : "";
        const extra = /^\s*(if|for|while|function|class|\{)/.test(currentLine.trim()) ? "  " : "";
        const insertion = "\n" + indent + extra;
        const next = before + insertion + after;
        setCode(next);
        codeRef.current = next;
        requestAnimationFrame(() => {
          const pos = start + insertion.length;
          target.selectionStart = target.selectionEnd = pos;
        });
        return;
      }
    };
    (globalThis as any).document?.addEventListener("keydown", handler);
    return () => (globalThis as any).document?.removeEventListener("keydown", handler);
  }, [save, format]);

  const lineCount = code === "" ? 1 : code.split("\n").length;
  const lineNumbers = Array.from({ length: lineCount }, (_, i) => i + 1).join("\n");

  // Encode snippet as base64 so it cannot break out of the <script> tag in the sandboxed preview.
  const _btoa = (globalThis as any).btoa;
  const previewCodeB64 =
    typeof _btoa === "function"
      ? _btoa(unescape(encodeURIComponent(code)))
      : "";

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

        <View style={{ flexDirection: "row", borderWidth: 1, borderColor: C.line, borderRadius: 10, overflow: "hidden", backgroundColor: C.cream }}>
          <Text
            selectable={false}
            style={{
              paddingVertical: 12,
              paddingHorizontal: 8,
              fontFamily: Platform.OS === "web" ? "monospace" : undefined,
              fontSize: 14,
              lineHeight: 20,
              color: C.faint,
              textAlign: "right",
              minWidth: 36,
              backgroundColor: C.paper,
            }}
          >
            {lineNumbers}
          </Text>
          <TextInput
            value={code}
            onChangeText={(v) => { setCode(v); codeRef.current = v; }}
            multiline
            scrollEnabled={false}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            placeholder="// write your code here"
            style={{
              flex: 1,
              minHeight: 240,
              padding: 12,
              fontFamily: Platform.OS === "web" ? "monospace" : undefined,
              fontSize: 14,
              lineHeight: 20,
              color: C.ink,
              textAlignVertical: "top",
            }}
          />
        </View>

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
          {Platform.OS === "web" ? (
            <Pressable
              onPress={() => setShowPreview((v) => !v)}
              style={{ paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.cream, borderRadius: 8, borderWidth: 1, borderColor: C.line }}
            >
              <Text style={{ color: C.ink, fontWeight: "600" }}>{showPreview ? "Hide preview" : "Run preview"}</Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => setShowHistory((v) => !v)}
            style={{ paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.cream, borderRadius: 8, borderWidth: 1, borderColor: C.line }}
          >
            <Text style={{ color: C.ink, fontWeight: "600" }}>History ({versions.length})</Text>
          </Pressable>
          {savedAt ? (
            <Text style={{ color: C.muted, fontSize: 12 }}>v{version} · Saved {new Date(savedAt).toLocaleTimeString()}</Text>
          ) : null}
          <Text style={{ color: C.faint, fontSize: 12 }}>Ctrl/Cmd+S save · Tab indent · Enter auto-indent</Text>
        </View>

        {showHistory ? (
          <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 12, gap: 8, backgroundColor: C.cream }}>
            <Text style={{ fontWeight: "600", color: C.ink }}>Version history</Text>
            {versions.length === 0 ? (
              <Text style={{ color: C.muted, fontSize: 13 }}>No saved versions yet.</Text>
            ) : (
              versions.map((entry) => (
                <View key={entry.version} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <Text style={{ color: C.ink, fontSize: 13 }}>v{entry.version} · {new Date(entry.savedAt).toLocaleString()}</Text>
                  <Pressable
                    onPress={() => void restoreVersion(entry)}
                    style={{ paddingHorizontal: 10, paddingVertical: 6, backgroundColor: C.cobalt, borderRadius: 6 }}
                  >
                    <Text style={{ color: "#fff", fontSize: 12, fontWeight: "600" }}>Restore</Text>
                  </Pressable>
                </View>
              ))
            )}
          </View>
        ) : null}

        {showPreview && Platform.OS === "web" ? (
          <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 10, overflow: "hidden", height: 240 }}>
            <iframe
              title="sandboxed-preview"
              sandbox="allow-scripts"
              srcDoc={`<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline';"><style>body{font-family:monospace;margin:8px;color:#111;}</style></head><body><pre id="out"></pre><script>try { var __code = atob("${previewCodeB64}"); if (${JSON.stringify(language)} === "javascript") { (0,eval)(__code); } else { document.getElementById('out').textContent = __code; } } catch (e) { document.getElementById('out').textContent = String(e); }<\/script></body></html>`}
              style={{ width: "100%", height: "100%", border: "none" } as any}
            />
          </View>
        ) : null}
      </ScrollView>
    </>
  );
}