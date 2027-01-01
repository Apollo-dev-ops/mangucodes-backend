import { Feather } from "@expo/vector-icons";
import React from "react";
import { ActivityIndicator, Pressable, StyleProp, ViewStyle } from "react-native";

import { Txt } from "@/components/kit";
import { useLivePalette } from "@/components/live/live-theme";
import { RADIUS } from "@/constants/design";

/** Button for the dark live room surfaces. Keeps the 44 px touch target. */
export function LiveButton({
  title,
  onPress,
  icon,
  iconRight,
  variant = "outline",
  small,
  disabled,
  loading,
  accessibilityLabel,
  style,
}: {
  title: string;
  onPress?: () => void;
  icon?: keyof typeof Feather.glyphMap;
  iconRight?: keyof typeof Feather.glyphMap;
  variant?: "solid" | "outline" | "ghost" | "danger";
  small?: boolean;
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const L = useLivePalette();
  const solid = variant === "solid";
  const danger = variant === "danger";
  const fg = solid ? L.onAccentFill : danger ? L.bg : L.text;
  const bg = solid ? L.accentFill : danger ? L.danger : "transparent";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: Boolean(disabled || loading), busy: Boolean(loading) }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: 44,
          borderRadius: RADIUS.md,
          paddingHorizontal: small ? 12 : 16,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 7,
          borderWidth: variant === "outline" ? 1 : 0,
          borderColor: L.line,
          backgroundColor: bg,
        },
        (disabled || loading) && { opacity: 0.5 },
        pressed && !disabled && !loading && { opacity: 0.82 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} size="small" />
      ) : (
        <>
          {icon ? <Feather name={icon} size={small ? 14 : 16} color={fg} /> : null}
          <Txt variant="bodyBold" color={fg} numberOfLines={1} style={small ? { fontSize: 12, lineHeight: 16 } : undefined}>{title}</Txt>
          {iconRight ? <Feather name={iconRight} size={small ? 14 : 16} color={fg} /> : null}
        </>
      )}
    </Pressable>
  );
}
