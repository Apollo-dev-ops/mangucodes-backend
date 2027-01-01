import React, { useEffect, useRef, useState } from "react";
import { View, Pressable, Text } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useColors } from "@/hooks/use-colors";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useAuth } from "@/hooks/use-auth";
import type { CodeEditorProps } from "./code-editor-base";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { requestCompletion } from "@/lib/editor/completion";
import { streamEditorAssist, type AssistMode } from "@/lib/editor/assist";

import { Compartment, EditorState, StateEffect, StateField } from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers as cmLineNumbers,
  highlightActiveLine,
  drawSelection,
  Decoration,
  WidgetType,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
  bracketMatching,
  foldGutter,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { indentUnitFor } from "@/lib/editor/indent";
import { closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { search, searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { cpp } from "@codemirror/lang-cpp";
import { markdown } from "@codemirror/lang-markdown";

function languageExtension(lang?: string) {
  switch ((lang ?? "").toLowerCase()) {
    case "typescript":
    case "ts":
      return javascript({ typescript: true });
    case "javascript":
    case "js":
      return javascript();
    case "python":
    case "py":
      return python();
    case "cpp":
    case "c":
    case "c++":
    case "csharp":
    case "cs":
    case "java":
    case "kotlin":
    case "go":
    case "rust":
    case "php":
    case "ruby":
      return cpp();
    case "markdown":
    case "md":
      return markdown();
    default:
      return javascript();
  }
}

/** CodeMirror theme built from the active design tokens. */
function buildTheme(p: ReturnType<typeof useColors>, dark: boolean) {
  const bg = p.surface;
  const fg = p.foreground;
  const subtle = p.surfaceSecondary;
  const muted = p.mutedText;
  const accent = p.accent;
  const warningSurface = p.warningSurface;
  return EditorView.theme(
    {
      "&": { backgroundColor: bg, color: fg },
      ".cm-content": { fontFamily: "monospace", caretColor: fg, padding: "4px 0" },
      ".cm-gutters": { backgroundColor: subtle, color: muted, border: "none" },
      ".cm-activeLineGutter": { backgroundColor: subtle },
      ".cm-activeLine": { backgroundColor: subtle + "66" },
      ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": { backgroundColor: accent + "33" },
      ".cm-cursor": { borderLeftColor: fg },
      ".cm-searchMatch": { backgroundColor: warningSurface + "88" },
      ".cm-foldGutter .cm-gutterElement": { color: muted },
      ".cm-ghost": { color: muted, opacity: 0.6, fontStyle: "italic" },
    },
    { dark },
  );
}

/** Syntax colours built from the active design tokens for readable contrast in both themes. */
function buildHighlight(p: ReturnType<typeof useColors>, dark: boolean) {
  const keyword = dark ? p["accent-300"] : p["accent-800"];
  const name = dark ? p["primary-300"] : p.primary;
  const property = dark ? p["primary-200"] : p["primary-700"];
  return HighlightStyle.define([
    { tag: [tags.keyword, tags.controlKeyword, tags.definitionKeyword, tags.moduleKeyword, tags.operatorKeyword], color: keyword },
    { tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.labelName], color: name },
    { tag: [tags.typeName, tags.className, tags.namespace, tags.tagName], color: name },
    { tag: [tags.variableName, tags.definition(tags.variableName)], color: p.foreground },
    { tag: [tags.propertyName, tags.attributeName], color: property },
    { tag: [tags.number, tags.bool, tags.null, tags.atom], color: p.warning },
    { tag: [tags.string, tags.special(tags.string), tags.regexp, tags.escape], color: p.success },
    { tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment], color: p.mutedText, fontStyle: "italic" },
    { tag: [tags.operator, tags.punctuation, tags.bracket, tags.angleBracket, tags.squareBracket, tags.paren, tags.brace, tags.separator], color: p.secondaryText },
    { tag: [tags.meta, tags.heading, tags.link, tags.url], color: keyword },
    { tag: tags.emphasis, fontStyle: "italic" },
    { tag: tags.strong, fontWeight: "bold" },
    { tag: tags.invalid, color: p.error },
  ]);
}

class GhostWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-ghost";
    span.textContent = this.text;
    return span;
  }
  ignoreEvent() {
    return true;
  }
}

const setGhostEffect = StateEffect.define<{ text: string; pos: number } | null>();

const ghostField = StateField.define<{ text: string; pos: number } | null>({
  create: () => null,
  update: (value, tr) => {
    if (tr.docChanged) return null;
    if (tr.selection) return null;
    for (const e of tr.effects) {
      if (e.is(setGhostEffect)) return e.value;
    }
    return value;
  },
  provide: (f) =>
    EditorView.decorations.from(f, (v) =>
      v ? Decoration.set([Decoration.widget({ widget: new GhostWidget(v.text), side: 1 }).range(v.pos)]) : Decoration.none,
    ),
});

export function CodeMirrorEditor(props: CodeEditorProps) {
  const colors = useColors();
  const C = useDesignColors();
  const dark = useColorScheme() === "dark";
  const { user } = useAuth();
  const {
    value,
    onChange,
    language,
    onLanguageChange,
    languages,
    readOnly = false,
    context = "free",
    aiEnabled: aiEnabledProp,
    onSave,
    onRun,
    runLabel,
    height,
    minHeight = 240,
    showLineNumbers = true,
    showToolbar = true,
    wordWrap: wordWrapProp = true,
    onWordWrapChange,
    containerStyle,
    inputStyle,
    gutterStyle,
    scrollEnabled = true,
    placeholder = "// write your code here",
    accessibilityLabel = "Code editor",
    selectionColor,
    testId,
    toolbarExtra,
    onExpand,
    expandLabel = "Full editor",
  } = props;

  const derivedAi = aiEnabledProp ?? context !== "practice";
  const [aiOn, setAiOn] = useState(derivedAi);
  const [wrap, setWrap] = useState(wordWrapProp);

  // Persist AI toggle and wrap preference per user (AsyncStorage).
  const userId = user?.id ?? null;
  const aiKey = userId ? `editor.aiOn.${userId}` : "editor.aiOn";
  const wrapKey = userId ? `editor.wrap.${userId}` : "editor.wrap";

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [ai, w] = await Promise.all([
          AsyncStorage.getItem(aiKey),
          AsyncStorage.getItem(wrapKey),
        ]);
        if (!active) return;
        if (ai !== null && derivedAi) setAiOn(ai === "true");
        else if (ai === null && userId) {
          // Migrate from the previous global key once.
          const legacy = await AsyncStorage.getItem("editor.aiOn");
          if (legacy !== null && derivedAi) setAiOn(legacy === "true");
        }
        if (w !== null) setWrap(w === "true");
        else if (w === null && userId) {
          const legacy = await AsyncStorage.getItem("editor.wrap");
          if (legacy !== null) setWrap(legacy === "true");
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      active = false;
    };
  }, [aiKey, wrapKey, derivedAi, userId]);

  useEffect(() => {
    if (!derivedAi) return;
    AsyncStorage.setItem(aiKey, String(aiOn)).catch(() => {});
  }, [aiOn, derivedAi, aiKey]);

  useEffect(() => {
    AsyncStorage.setItem(wrapKey, String(wrap)).catch(() => {});
  }, [wrap, wrapKey]);
  const [showAsk, setShowAsk] = useState(false);
  const [selectedCode, setSelectedCode] = useState("");
  const [askMode, setAskMode] = useState<AssistMode>("explain");
  const [askText, setAskText] = useState("");
  const [askLoading, setAskLoading] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const onRunRef = useRef(onRun);
  const readOnlyRef = useRef(readOnly);
  const languageRef = useRef(language);
  const aiOnRef = useRef(aiOn);
  const contextRef = useRef(context);
  const completionTimer = useRef<any>(null);
  const pendingRequest = useRef<{ code: string; cursor: number } | null>(null);

  const languageComp = useRef(new Compartment());
  const readOnlyComp = useRef(new Compartment());
  const editableComp = useRef(new Compartment());
  const themeComp = useRef(new Compartment());
  const wrapComp = useRef(new Compartment());
  const indentComp = useRef(new Compartment());
  const highlightComp = useRef(new Compartment());

  useEffect(() => {
    onChangeRef.current = onChange;
    onSaveRef.current = onSave;
    onRunRef.current = onRun;
    readOnlyRef.current = readOnly;
    languageRef.current = language;
    aiOnRef.current = aiOn;
    contextRef.current = context;
  });

  // Create editor once.
  useEffect(() => {
    if (!containerRef.current) return;
    const parent = containerRef.current;
    const extensions: any[] = [
      ghostField,
      history(),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      highlightComp.current.of(
        (value ?? "").split("\n").length > 5000 ? [] : syntaxHighlighting(buildHighlight(colors, dark)),
      ),
      search({ top: true }),
      keymap.of([
        ...defaultKeymap,
        ...historyKeymap,
        ...closeBracketsKeymap,
        ...completionKeymap,
        indentWithTab,
        {
          key: "Mod-s",
          run: () => {
            if (onSaveRef.current) {
              onSaveRef.current();
              return true;
            }
            return false;
          },
        },
        {
          key: "Mod-Enter",
          run: () => {
            if (onRunRef.current) {
              onRunRef.current();
              return true;
            }
            return false;
          },
        },
        {
          key: "Tab",
          run: (view) => {
            const ghost = view.state.field(ghostField, false);
            if (ghost && ghost.text) {
              view.dispatch({
                changes: { from: ghost.pos, insert: ghost.text },
                selection: { anchor: ghost.pos + ghost.text.length },
                effects: setGhostEffect.of(null),
              });
              return true;
            }
            return false;
          },
        },
        {
          key: "ArrowRight",
          run: (view) => {
            const ghost = view.state.field(ghostField, false);
            const cursor = view.state.selection.main.head;
            if (ghost && ghost.text && cursor === ghost.pos) {
              view.dispatch({
                changes: { from: ghost.pos, insert: ghost.text },
                selection: { anchor: ghost.pos + ghost.text.length },
                effects: setGhostEffect.of(null),
              });
              return true;
            }
            return false;
          },
        },
      ]),
      themeComp.current.of(buildTheme(colors, dark)),
      languageComp.current.of(
        (value ?? "").split("\n").length > 5000 ? [] : languageExtension(language),
      ),
      // Each language gets its own indent step: four spaces for Python and the
      // C family, two spaces for JavaScript, TypeScript and Markdown.
      indentComp.current.of(indentUnit.of(indentUnitFor(language))),
      readOnlyComp.current.of(EditorState.readOnly.of(!!readOnly)),
      editableComp.current.of(EditorView.editable.of(!readOnly)),
      wrapComp.current.of(wrap ? EditorView.lineWrapping : []),
      EditorView.updateListener.of((update) => {
        if (update.selectionSet) {
          const sel = update.state.selection.main;
          const text = sel.empty ? "" : update.state.sliceDoc(sel.from, sel.to);
          setSelectedCode(text);
        }
        if (update.docChanged) {
          // Propagate the new document to the parent so save and AI use current code.
          if (onChangeRef.current) onChangeRef.current(update.state.doc.toString());
          // clear ghost already handled by field; schedule completion
          if (completionTimer.current) clearTimeout(completionTimer.current);
          if (aiOnRef.current && !readOnlyRef.current) {
            const cursor = update.state.selection.main.head;
            const code = update.state.doc.toString();
            pendingRequest.current = { code, cursor };
            completionTimer.current = setTimeout(async () => {
              const req = pendingRequest.current;
              if (!req) return;
              const view = viewRef.current;
              if (!view) return;
              if (view.state.doc.lines > 5000) return;
              if (view.state.doc.toString() !== req.code) return;
              try {
                const completion = await requestCompletion({
                  language: languageRef.current ?? "javascript",
                  code: req.code,
                  cursor: req.cursor,
                  context: contextRef.current as any,
                });
                const cleaned = (completion ?? "").replace(/\r/g, "");
                if (!cleaned.trim()) return;
                if (view.state.doc.toString() !== req.code) return;
                const curCursor = view.state.selection.main.head;
                if (curCursor !== req.cursor) return;
                view.dispatch({ effects: setGhostEffect.of({ text: cleaned, pos: curCursor }) });
              } catch {
                // ignore
              }
            }, 600);
          }
        }
      }),
      EditorView.theme({
        "&": { minHeight: `${minHeight}px` },
        ".cm-scroller": { overflow: "auto" },
      }),
    ];
    if (showLineNumbers) {
      extensions.unshift(cmLineNumbers(), foldGutter());
    }

    const state = EditorState.create({ doc: value ?? "", extensions });
    const view = new EditorView({ state, parent });
    viewRef.current = view;

    return () => {
      if (completionTimer.current) clearTimeout(completionTimer.current);
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external value.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== (value ?? "")) {
      view.dispatch({ changes: { from: 0, to: current.length, insert: value ?? "" } });
    }
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const large = (value ?? "").split("\n").length > 5000;
    view.dispatch({
      effects: [
        languageComp.current.reconfigure(large ? [] : languageExtension(language)),
        indentComp.current.reconfigure(indentUnit.of(indentUnitFor(language))),
      ],
    });
  }, [language, value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const large = (value ?? "").split("\n").length > 5000;
    view.dispatch({
      effects: highlightComp.current.reconfigure(large ? [] : syntaxHighlighting(buildHighlight(colors, dark))),
      });
  }, [value, colors, dark]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: [
        readOnlyComp.current.reconfigure(EditorState.readOnly.of(!!readOnly)),
        editableComp.current.reconfigure(EditorView.editable.of(!readOnly)),
      ],
    });
  }, [readOnly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const large = (value ?? "").split("\n").length > 5000;
    view.dispatch({
      effects: [
        themeComp.current.reconfigure(buildTheme(colors, dark)),
        ...(large ? [] : [highlightComp.current.reconfigure(syntaxHighlighting(buildHighlight(colors, dark)))]),
      ],
    });
  }, [colors, dark, value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: wrapComp.current.reconfigure(wrap ? EditorView.lineWrapping : []) });
  }, [wrap]);

  useEffect(() => {
    if (onWordWrapChange) onWordWrapChange(wrap);
  }, [wrap, onWordWrapChange]);

  const containerBg =
    (containerStyle && typeof containerStyle === "object" && !Array.isArray(containerStyle) && (containerStyle as any).backgroundColor) ||
    (Array.isArray(containerStyle) ? (containerStyle.find((s: any) => s && s.backgroundColor)?.backgroundColor) : undefined);

  const askAi = async (codeOverride?: string, modeOverride?: AssistMode) => {
    if (askLoading) return;
    const mode = modeOverride ?? askMode;
    if (modeOverride) setAskMode(modeOverride);
    const code = (codeOverride && codeOverride.trim()) ? codeOverride : (value ?? "");
    setAskLoading(true);
    setAskError(null);
    setAskText("");
    const controller = new AbortController();
    try {
      await streamEditorAssist(
        { language: language ?? "javascript", code, mode },
        {
          onStart: () => {},
          onDelta: (t) => setAskText(t),
          onDone: (d) => {
            setAskText(d.content || askText);
            setAskLoading(false);
          },
          onError: (m) => {
            setAskError(m);
            setAskLoading(false);
          },
        },
        controller.signal,
      );
    } catch (e) {
      setAskError(e instanceof Error ? e.message : "Failed.");
      setAskLoading(false);
    }
  };

  const containerStyleArr = [
    {
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 10,
      overflow: "hidden",
      backgroundColor: C.surface,
      minHeight,
      height,
    },
    containerStyle,
  ];

  return (
    <View style={containerStyleArr as any} testID={testId} accessibilityLabel={accessibilityLabel}>
      {showToolbar ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 6, alignItems: "center", borderBottomWidth: 1, borderBottomColor: C.border, backgroundColor: C.subtle }}>
          {aiEnabledProp !== false && derivedAi ? (
            <>
              <Pressable
                onPress={() => setAiOn((v) => !v)}
                style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, backgroundColor: aiOn ? C.primary : C.surface, borderWidth: 1, borderColor: C.border }}
              >
                <Text style={{ color: aiOn ? C.onAccent : C.foreground, fontSize: 12, fontWeight: "600" }}>AI {aiOn ? "on" : "off"}</Text>
              </Pressable>
              <Pressable
                onPress={() => setShowAsk((v) => !v)}
                style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border }}
              >
                <Text style={{ color: C.foreground, fontSize: 12, fontWeight: "600" }}>Ask AI</Text>
              </Pressable>
            </>
          ) : null}
          <Pressable
            onPress={() => setWrap((v) => !v)}
            style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, backgroundColor: wrap ? C.primary : C.surface, borderWidth: 1, borderColor: C.border }}
          >
            <Text style={{ color: wrap ? C.onAccent : C.foreground, fontSize: 12, fontWeight: "600" }}>Wrap {wrap ? "on" : "off"}</Text>
          </Pressable>
          {toolbarExtra}
          {onExpand ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={expandLabel}
              onPress={onExpand}
              style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border }}
            >
              <Text style={{ color: C.foreground, fontSize: 12, fontWeight: "600" }}>⤢ {expandLabel}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {showAsk ? (
        <View style={{ padding: 8, gap: 8, borderBottomWidth: 1, borderBottomColor: C.border, backgroundColor: C.surface }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {(["explain", "debug", "optimise", "refactor"] as AssistMode[]).map((m) => (
              <Pressable
                key={m}
                onPress={() => setAskMode(m)}
                style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, backgroundColor: askMode === m ? C.primary : C.surface, borderWidth: 1, borderColor: C.border }}
              >
                <Text style={{ color: askMode === m ? C.onAccent : C.foreground, fontSize: 12, fontWeight: "600" }}>{m}</Text>
              </Pressable>
            ))}
          </View>
          {selectedCode.trim() ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <Pressable
                onPress={() => void askAi(selectedCode, "explain")}
                disabled={askLoading}
                style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border }}
              >
                <Text style={{ color: C.foreground, fontSize: 12, fontWeight: "600" }}>Explain selection</Text>
              </Pressable>
              <Pressable
                onPress={() => void askAi(selectedCode, "debug")}
                disabled={askLoading}
                style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border }}
              >
                <Text style={{ color: C.foreground, fontSize: 12, fontWeight: "600" }}>Fix selection</Text>
              </Pressable>
            </View>
          ) : null}
          <Pressable
            onPress={() => void askAi()}
            disabled={askLoading}
            style={{ alignSelf: "flex-start", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6, backgroundColor: C.primary, opacity: askLoading ? 0.6 : 1 }}
          >
            <Text style={{ color: C.onAccent, fontSize: 12, fontWeight: "600" }}>{askLoading ? "Thinking…" : "Ask"}</Text>
          </Pressable>
          {askError ? <Text style={{ color: C.red, fontSize: 12 }}>{askError}</Text> : null}
          {askText ? (
            <View style={{ maxHeight: 200, overflow: "auto" as any }}>
              <Text style={{ color: C.foreground, fontSize: 13, lineHeight: 18 }}>{askText}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
      <div
        ref={containerRef}
        style={{
          minHeight,
          height: height ?? undefined,
          width: "100%",
        }}
      />
      {(value ?? "").split("\n").length > 5000 ? (
        <Text style={{ fontSize: 10, color: C.amber, paddingHorizontal: 8, paddingVertical: 2 }}>
          Large file: syntax highlighting is disabled.
        </Text>
      ) : null}
      {aiOn ? (
        <Text style={{ fontSize: 10, color: C.muted, paddingHorizontal: 8, paddingVertical: 2 }}>
          Tab or → accepts suggestion. Completion sends code to the AI provider.
        </Text>
      ) : null}
    </View>
  );
}

export default CodeMirrorEditor;