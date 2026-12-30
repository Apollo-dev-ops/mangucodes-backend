import { useLocalSearchParams } from "expo-router";
import { Platform, ScrollView, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";

import { CodeEditor } from "@/components/code-editor";
import { BackBar, Button, Card, Chip, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { RADIUS, SPACE } from "@/constants/design";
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
  const { id, code: prefillCode, language: prefillLanguage } = useLocalSearchParams<{ id: string; code?: string; language?: string }>();
  const snippetId = (id ?? "").toString();

  const [loading, setLoading] = useState(() => snippetId !== "");
  const [error, setError] = useState<string | null>(() => (snippetId === "" ? "Missing snippet id." : null));
  const [code, setCode] = useState("");
  const [language, setLanguage] = useState<Language>("javascript");
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [versions, setVersions] = useState<VersionEntry[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  const load = useCallback(async () => {
    try {
      const raw = await AsyncStorage.getItem(storageKey(snippetId));
      if (raw) {
        const parsed = JSON.parse(raw) as Snippet;
        setCode(parsed.code ?? "");
        setLanguage((LANGUAGES as readonly string[]).includes(parsed.language) ? (parsed.language as Language) : "javascript");
        setSavedAt(parsed.updatedAt ?? null);
        setVersion(parsed.version ?? 0);
      } else {
        const seededCode = typeof prefillCode === "string" ? prefillCode : "";
        const seededLang = typeof prefillLanguage === "string" && (LANGUAGES as readonly string[]).includes(prefillLanguage) ? (prefillLanguage as Language) : "javascript";
        setCode(seededCode);
        setLanguage(seededLang);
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
    // The snippet lives in AsyncStorage, so the first state write comes from that read.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (snippetId) void load();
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
      const payload: Snippet = { code, language, updatedAt: new Date().toISOString(), version: nextVersion };
      await AsyncStorage.setItem(storageKey(snippetId), JSON.stringify(payload));
      const entry: VersionEntry = { version: nextVersion, code, savedAt: payload.updatedAt };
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
  }, [snippetId, code, language, version, versions]);

  const restoreVersion = useCallback((entry: VersionEntry) => {
    setCode(entry.code);
    setShowHistory(false);
  }, []);

  // Shortcuts now live in CodeEditor (Ctrl/Cmd+S save, Ctrl/Cmd+Enter format, Tab/Enter indent).

  // Encode snippet as base64 so it cannot break out of the <script> tag in the sandboxed preview.
  const _btoa = (globalThis as any).btoa;
  const previewCodeB64 =
    typeof _btoa === "function"
      ? _btoa(unescape(encodeURIComponent(code)))
      : "";

  if (loading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView label="Loading snippet…" />
      </Screen>
    );
  }

  if (error) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView
          title="Could not open this snippet"
          message={error}
          onRetry={() => { setLoading(true); setError(null); void load(); }}
        />
      </Screen>
    );
  }

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: responsive.horizontalGutter, paddingTop: SPACE.xs, paddingBottom: SPACE.xxl, gap: SPACE.sm }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs, alignItems: "center" }}>
          <Txt variant="heading" level={1}>Snippet {snippetId}</Txt>
          {LANGUAGES.map((lang) => (
            <Chip key={lang} label={lang} active={language === lang} onPress={() => setLanguage(lang)} />
          ))}
        </View>

        <CodeEditor
          value={code}
          onChange={setCode}
          language={language}
          minHeight={240}
          scrollEnabled={false}
          onSave={() => void save()}
          onRun={format}
          placeholder="// write your code here"
          containerStyle={{ borderColor: C.line, backgroundColor: C.surface }}
          gutterStyle={{ color: C.faint, backgroundColor: C.paper }}
          inputStyle={{ color: C.ink }}
        />

        <View style={{ flexDirection: "row", gap: SPACE.xs, alignItems: "center", flexWrap: "wrap" }}>
          <Button title={saving ? "Saving…" : "Save"} small loading={saving} onPress={() => void save()} />
          <Button title="Format" small variant="outline" onPress={format} />
          {Platform.OS === "web" ? (
            <Button title={showPreview ? "Hide preview" : "Run preview"} small variant="outline" onPress={() => setShowPreview((v) => !v)} />
          ) : null}
          <Button title={`History (${versions.length})`} small variant="outline" onPress={() => setShowHistory((v) => !v)} />
          {savedAt ? (
            <Txt variant="caption" color={C.muted}>v{version} · Saved {new Date(savedAt).toLocaleTimeString()}</Txt>
          ) : null}
          <Txt variant="caption" color={C.faint}>Ctrl/Cmd+S save · Tab indent · Enter auto-indent</Txt>
        </View>

        {showHistory ? (
          <Card style={{ padding: SPACE.sm, gap: SPACE.xs }}>
            <Txt variant="bodyBold">Version history</Txt>
            {versions.length === 0 ? (
              <Txt variant="caption" color={C.muted}>No saved versions yet.</Txt>
            ) : (
              versions.map((entry) => (
                <View key={entry.version} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.xs }}>
                  <Txt variant="body" color={C.ink} style={{ flex: 1 }}>v{entry.version} · {new Date(entry.savedAt).toLocaleString()}</Txt>
                  <Button title="Restore" small onPress={() => restoreVersion(entry)} />
                </View>
              ))
            )}
          </Card>
        ) : null}

        {showPreview && Platform.OS === "web" ? (
          <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: RADIUS.md, overflow: "hidden", height: 240, backgroundColor: C.surface }}>
            <iframe
              title="sandboxed-preview"
              sandbox="allow-scripts"
              srcDoc={`<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline';"><style>body{font-family:monospace;margin:8px;color:${C.ink};background:${C.surface};}</style></head><body><pre id="out"></pre><script>try { var __code = atob("${previewCodeB64}"); if (${JSON.stringify(language)} === "javascript") { (0,eval)(__code); } else { document.getElementById('out').textContent = __code; } } catch (e) { document.getElementById('out').textContent = String(e); }<\/script></body></html>`}
              style={{ width: "100%", height: "100%", border: "none" } as any}
            />
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
