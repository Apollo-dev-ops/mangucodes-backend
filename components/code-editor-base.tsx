import React, { useEffect, useRef, useState } from "react";
import { Platform, Pressable, Text, TextInput, View } from "react-native";
import { useColors } from "@/hooks/use-colors";
import { F } from "@/constants/design";
import { applyClosingBracket, applyEnter, applyTab } from "@/lib/editor/indent";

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
  /** Shows a button that opens this code in the full editor screen. */
  onExpand?: () => void;
  expandLabel?: string;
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

let editorCount = 0;

export function CodeEditor({
  value,
  onChange,
  language,
  readOnly = false,
  onSave,
  onRun,
  height,
  minHeight = 240,
  showLineNumbers = true,
  toolbarExtra,
  onExpand,
  expandLabel = "Full editor",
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
  const [inputId] = useState(() => {
    editorCount += 1;
    return `code-editor-${editorCount}`;
  });

  const onSaveRef = useRef(onSave);
  const onRunRef = useRef(onRun);
  const onChangeRef = useRef(onChange);
  const readOnlyRef = useRef(readOnly);
  const languageRef = useRef(language);
  useEffect(() => {
    onSaveRef.current = onSave;
    onRunRef.current = onRun;
    onChangeRef.current = onChange;
    readOnlyRef.current = readOnly;
    languageRef.current = language;
  });

  // Web keyboard shortcuts: Ctrl/Cmd+S save, Ctrl/Cmd+Enter run,
  // Tab and Shift+Tab indent, Enter auto-indents with the language rules.
  useEffect(() => {
    if (Platform.OS !== "web") return;
    if (typeof document === "undefined") return;
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLTextAreaElement | null;
      if (!target || target.tagName !== "TEXTAREA") return;
      if (target.id !== inputId) return;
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
      const start = target.selectionStart ?? 0;
      const end = target.selectionEnd ?? 0;

      if (e.key === "Tab") {
        e.preventDefault();
        const edit = applyTab(target.value, start, end, languageRef.current, e.shiftKey);
        onChangeRef.current?.(edit.next);
        requestAnimationFrame(() => {
          target.selectionStart = edit.start;
          target.selectionEnd = edit.end;
        });
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        const edit = applyEnter(target.value, start, end, languageRef.current);
        onChangeRef.current?.(edit.next);
        requestAnimationFrame(() => {
          target.selectionStart = edit.start;
          target.selectionEnd = edit.end;
        });
        return;
      }
      if ((e.key === "}" || e.key === ")" || e.key === "]") && start === end) {
        const edit = applyClosingBracket(target.value, start, languageRef.current, e.key);
        if (edit) {
          e.preventDefault();
          onChangeRef.current?.(edit.next);
          requestAnimationFrame(() => {
            target.selectionStart = edit.start;
            target.selectionEnd = edit.end;
          });
        }
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [inputId]);

  const lineCount = value === "" ? 1 : value.split("\n").length;
  const lineNumbers = Array.from({ length: lineCount }, (_, i) => i + 1).join("\n");
  const showBar = Boolean(onExpand) || Boolean(toolbarExtra);

  return (
    <View
      style={[
        {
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
      {showBar ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
            backgroundColor: colors.surfaceSecondary,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 }}>
            <Text style={{ color: colors.muted, fontSize: 11, fontFamily: Platform.OS === "web" ? "monospace" : undefined }}>
              {(language ?? "plain text").toUpperCase()}
            </Text>
            {toolbarExtra}
          </View>
          {onExpand ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={expandLabel}
              onPress={onExpand}
              hitSlop={6}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: pressed ? colors.surface : "transparent",
              })}
            >
              <Text style={{ color: colors.foreground, fontSize: 11, fontWeight: "600" }}>⤢ {expandLabel}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <View style={{ flexDirection: "row" }}>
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
          nativeID={inputId}
          value={value}
          onChangeText={onChange}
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
    </View>
  );
}

export default CodeEditor;
