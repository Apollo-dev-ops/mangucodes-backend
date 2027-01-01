import { Feather } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, TextInput, View } from "react-native";

import { IconButton } from "@/components/kit";
import { F } from "@/constants/design";
import { useDesignColors } from "@/hooks/use-design-colors";

const INPUT_MIN_HEIGHT = 44;
const INPUT_MAX_HEIGHT = 200;

/**
 * The one message box. Miko chat set the pattern: a soft rounded capsule with a
 * paperclip on the left, a borderless growing input and a round send button.
 * Every screen that sends a message uses this component so the box looks and
 * behaves the same everywhere.
 */
export function MessageComposer({
  value,
  onChangeText,
  onSend,
  placeholder = "Write a message…",
  accessibilityLabel = "Message",
  disabled,
  busy,
  maxLength = 4000,
  onAttach,
  attachLabel = "Attach a file",
  helper,
  style,
  testID,
  inputTestID,
  sendTestID,
  hasContent,
  onStop,
  onPaste,
}: {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  placeholder?: string;
  accessibilityLabel?: string;
  disabled?: boolean;
  busy?: boolean;
  maxLength?: number;
  onAttach?: () => void;
  attachLabel?: string;
  helper?: React.ReactNode;
  style?: object;
  testID?: string;
  inputTestID?: string;
  sendTestID?: string;
  /** When set, the send button can be enabled even with an empty text box. */
  hasContent?: boolean;
  /** When set, the busy send button stops the work instead of showing a spinner. */
  onStop?: () => void;
  /** Web only: report pasted text. Return true to keep it out of the box. */
  onPaste?: (text: string) => boolean;
}) {
  const C = useDesignColors();
  const [focused, setFocused] = useState(false);
  const [height, setHeight] = useState(INPUT_MIN_HEIGHT);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const empty = value.trim().length === 0;
  const canSendNow = (hasContent ?? !empty) && !disabled && !busy;

  // React Native Web does not pass the paste event through the TextInput props,
  // so the listener goes on the element itself.
  useEffect(() => {
    if (Platform.OS !== "web" || !onPaste) return;
    const target = inputRef.current as unknown as
      | (HTMLElement & { getScrollableNode?: () => HTMLElement | null })
      | null;
    const node = typeof target?.addEventListener === "function" ? target : target?.getScrollableNode?.() ?? null;
    if (!node) return;
    const listener = (event: Event) => {
      const text = (event as ClipboardEvent).clipboardData?.getData("text/plain") ?? "";
      if (onPaste(text)) event.preventDefault();
    };
    node.addEventListener("paste", listener);
    return () => node.removeEventListener("paste", listener);
  }, [onPaste]);

  const send = () => {
    if (!canSendNow) return;
    onSend();
    setHeight(INPUT_MIN_HEIGHT);
  };

  return (
    <View testID={testID} style={style}>
      {helper}
      <View
        style={{
          width: "100%",
          backgroundColor: C.surface,
          borderWidth: 1,
          borderColor: focused ? C.primary : C.line,
          borderRadius: 26,
          paddingHorizontal: 10,
          paddingVertical: 6,
          shadowColor: "#101014",
          shadowOpacity: focused ? 0.1 : 0.05,
          shadowRadius: focused ? 18 : 10,
          shadowOffset: { width: 0, height: 4 },
          elevation: focused ? 3 : 1,
          opacity: disabled ? 0.6 : 1,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 6 }}>
          {onAttach ? (
            <IconButton icon="paperclip" accessibilityLabel={attachLabel} size={38} tone="ghost" disabled={disabled || busy} onPress={onAttach} style={{ marginBottom: 1 }} />
          ) : null}
          <TextInput
            ref={inputRef}
            testID={inputTestID}
            value={value}
            onChangeText={onChangeText}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onContentSizeChange={(event) => {
              const next = Math.min(INPUT_MAX_HEIGHT, Math.max(INPUT_MIN_HEIGHT, Math.ceil(event.nativeEvent.contentSize.height)));
              setHeight(next);
            }}
            onKeyPress={(event) => {
              const native = event.nativeEvent as { key?: string; shiftKey?: boolean; isComposing?: boolean; keyCode?: number };
              if (Platform.OS !== "web") return;
              if (native.key !== "Enter" || native.shiftKey) return;
              // A phone keyboard or an input method that is still composing must
              // be able to start a new line.
              if (native.isComposing || native.keyCode === 229) return;
              if (typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)")?.matches) return;
              event.preventDefault?.();
              send();
            }}
            placeholder={placeholder}
            placeholderTextColor={C.faint}
            accessibilityLabel={accessibilityLabel}
            editable={!disabled}
            multiline
            maxLength={maxLength}
            style={{
              flex: 1,
              minHeight: INPUT_MIN_HEIGHT,
              height,
              maxHeight: INPUT_MAX_HEIGHT,
              paddingTop: 12,
              paddingBottom: 12,
              paddingHorizontal: 4,
              color: C.ink,
              backgroundColor: "transparent",
              fontFamily: F.sansRegular,
              fontSize: 16,
              lineHeight: 22,
              textAlignVertical: "top",
              // The capsule border already shows focus, so the web input has no
              // second box drawn around it.
              outlineStyle: "solid",
              outlineWidth: 0,
            }}
          />
          {busy && onStop ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Stop generating"
              onPress={onStop}
              style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: C.ink,
              }}
            >
              <Feather name="square" size={14} color={C.surface} />
            </Pressable>
          ) : (
            <Pressable
              testID={sendTestID}
              accessibilityRole="button"
              accessibilityLabel="Send message"
              accessibilityState={{ disabled: !canSendNow, busy: Boolean(busy) }}
              onPress={send}
              disabled={!canSendNow}
              style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: canSendNow ? C.primary : C.line,
              }}
            >
              {busy ? <ActivityIndicator size="small" color={C.onAccent} /> : <Feather name="arrow-up" size={18} color={canSendNow ? C.onAccent : C.muted} />}
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}
