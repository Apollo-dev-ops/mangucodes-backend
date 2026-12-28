import React, { useEffect, useRef } from "react";
import { Platform, Text, TextInput, View } from "react-native";
import { useColors } from "@/hooks/use-colors";
import { F } from "@/constants/design";

export type EditorContext = "practice" | "snippet" | "commons" | "live" | "free";

export type CodeEditorProps = {
  value: string;
  onChange?: (value: string) => void;
  language?: string;
  onLanguageChange?: (language: string) => void;
  languages?: { value: string; label: string }[];
  readOnly?: boolean;
  context?: EditorContext;
  aiEnabled?: boolean;
  onSave?: () => void;
  onRun?: () => void;
  runLabel?: string;
  height?: number;
  minHeight?: number;
  showLineNumbers?: boolean;
  showToolbar?: boolean;
  wordWrap?: boolean;
  onWordWrapChange?: (value: boolean) => void;
  toolbarExtra?: React.ReactNode;
  testId?: string;
  // Phase 0 layout hooks so each site keeps its own look.
  containerStyle?: any;
  inputStyle?: any;
  gutterStyle?: any;
  scrollEnabled?: boolean;
  placeholder?: string;
  accessibilityLabel?: string;
  selectionColor?: string;
};

export function CodeEditor({
  value,
  onChange,
  readOnly = false,
  onSave,
  onRun,
  height,
  minHeight = 240,
  showLineNumbers = true,
  containerStyle,
  inputStyle,
  gutterStyle,
  scrollEnabled = true,
  placeholder = "// write your code here",
  accessibilityLabel = "Code editor",
  selectionColor,
  testId,
}: CodeEditorProps) {
  const colors = useColors();
  const codeRef = useRef(value);
  codeRef.current = value;

  const onSaveRef = useRef(onSave);
  const onRunRef = useRef(onRun);
  const onChangeRef = useRef(onChange);
  const readOnlyRef = useRef(readOnly);
  useEffect(() => {
    onSaveRef.current = onSave;
    onRunRef.current = onRun;
    onChangeRef.current = onChange;
    readOnlyRef.current = readOnly;
  });

  // Web keyboard shortcuts: Ctrl/Cmd+S save, Ctrl/Cmd+Enter run, Tab indent, Enter auto-indent.
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLTextAreaElement | null;
      if (!target || target.tagName !== "TEXTAREA") return;
      if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
        if (onSaveRef.current) {
          e.preventDefault();
          onSaveRef.current();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        if (onRunRef.current) {
          e.preventDefault();
          onRunRef.current();
        }
        return;
      }
      if (readOnlyRef.current) return;
      if (e.key === "Tab") {
        e.preventDefault();
        const start = target.selectionStart ?? 0;
        const end = target.selectionEnd ?? 0;
        const current = target.value;
        const next = current.slice(0, start) + "  " + current.slice(end);
        onChangeRef.current?.(next);
        codeRef.current = next;
        requestAnimationFrame(() => {
          target.selectionStart = target.selectionEnd = start + 2;
        });
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const start = target.selectionStart ?? 0;
        const current = target.value;
        const before = current.slice(0, start);
        const after = current.slice(start);
        const lineStart = before.lastIndexOf("\n") + 1;
        const currentLine = before.slice(lineStart);
        const indentMatch = currentLine.match(/^(\s*)/);
        const indent = indentMatch ? indentMatch[1] : "";
        const extra = /^\s*(if|for|while|function|class|\{)/.test(currentLine.trim()) ? "  " : "";
        const insertion = "\n" + indent + extra;
        const next = before + insertion + after;
        onChangeRef.current?.(next);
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
  }, []);

  const lineCount = value === "" ? 1 : value.split("\n").length;
  const lineNumbers = Array.from({ length: lineCount }, (_, i) => i + 1).join("\n");

  return (
    <View
      style={[
        {
          flexDirection: "row",
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 10,
          overflow: "hidden",
          backgroundColor: colors.surface,
        },
        containerStyle,
      ]}
      testID={testId}
    >
      {showLineNumbers ? (
        <Text
          accessibilityElementsHidden
          selectable={false}
          style={[
            {
              paddingVertical: 12,
              paddingHorizontal: 8,
              fontFamily: Platform.OS === "web" ? "monospace" : undefined,
              fontSize: 14,
              lineHeight: 20,
              color: colors.muted,
              textAlign: "right",
              minWidth: 36,
              backgroundColor: colors.surfaceSecondary,
            },
            gutterStyle,
          ]}
        >
          {lineNumbers}
        </Text>
      ) : null}
      <TextInput
        value={value}
        onChangeText={(v) => {
          codeRef.current = v;
          onChange?.(v);
        }}
        multiline
        scrollEnabled={scrollEnabled}
        editable={!readOnly}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        selectionColor={selectionColor}
        accessibilityLabel={accessibilityLabel}
        style={[
          {
            flex: 1,
            minHeight,
            height,
            padding: 12,
            fontFamily: Platform.OS === "web" ? "monospace" : undefined,
            fontSize: 14,
            lineHeight: 20,
            color: colors.foreground,
            textAlignVertical: "top",
          },
          inputStyle,
        ]}
      />
    </View>
  );
}

export default CodeEditor;
