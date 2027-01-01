import { Feather } from "@expo/vector-icons";
import React from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type TextStyle } from "react-native";

import { Txt, type TextVariant } from "@/components/kit";
import { F, RADIUS, SPACE } from "@/constants/design";
import { useColors } from "@/hooks/use-colors";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { useResponsive } from "@/hooks/use-responsive";
import { formatDate } from "@/lib/format";
import { CONTENT_TYPES } from "@/lib/search-config";
import type { SearchItem } from "@/shared/search/taxonomy";

/** The search entry on the landing screen. It opens the dedicated search page. */
export function SearchEntryButton({ onPress, placeholder = "Search ManguCodes..." }: { onPress: () => void; placeholder?: string }) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${placeholder} Opens the search page`}
      accessibilityHint="Opens the dedicated search page"
      onPress={onPress}
      style={({ pressed }) => [
        styles.entry,
        { backgroundColor: colors.surface, borderColor: pressed ? colors.primary : colors.border },
        pressed && !reduceMotion && styles.pressed,
      ]}
    >
      <Feather name="search" size={18} color={colors.primary} />
      <Text style={[styles.entryText, { color: colors.mutedText }]} numberOfLines={1}>
        {placeholder}
      </Text>
      <View style={[styles.entryArrow, { backgroundColor: colors.accentSurface }]}>
        <Feather name="chevron-right" size={16} color={colors.primary} />
      </View>
    </Pressable>
  );
}

/** Highlight the submitted query terms inside a title. */
export function HighlightText({
  text,
  query,
  variant = "bodyBold",
  color,
  numberOfLines,
  style,
}: {
  text: string;
  query?: string;
  variant?: TextVariant;
  color?: string;
  numberOfLines?: number;
  style?: StyleProp<TextStyle>;
}) {
  const colors = useColors();
  const baseColor = color ?? colors.foreground;
  const tokens = (query ?? "")
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .sort((a, b) => b.length - a.length)
    .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!tokens.length) {
    return (
      <Txt variant={variant} color={baseColor} numberOfLines={numberOfLines} style={style}>
        {text}
      </Txt>
    );
  }
  const parts = text.split(new RegExp(`(${tokens.join("|")})`, "ig"));
  return (
    <Txt variant={variant} color={baseColor} numberOfLines={numberOfLines} style={style}>
      {parts.map((part, index) =>
        tokens.some((token) => new RegExp(`^${token}$`, "i").test(part)) ? (
          <Text key={index} style={{ color: colors.primary, fontFamily: F.sansBold }}>
            {part}
          </Text>
        ) : (
          part
        ),
      )}
    </Txt>
  );
}

/** Shared search header: optional back button, input with clear action and Search button. */
export function SearchHeader({
  value,
  onChangeText,
  onSubmit,
  onBack,
  loading,
  autoFocus,
  placeholder = "Search ManguCodes...",
}: {
  value: string;
  onChangeText: (value: string) => void;
  onSubmit: () => void;
  onBack?: () => void;
  loading?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const [focused, setFocused] = React.useState(false);
  return (
    <View style={styles.header}>
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={onBack}
          hitSlop={6}
          style={({ pressed }) => [styles.backButton, pressed && !reduceMotion && styles.pressed]}
        >
          <Feather name="arrow-left" size={20} color={colors.foreground} />
        </Pressable>
      ) : null}
      <View style={[styles.inputWrap, { backgroundColor: colors.surface, borderColor: focused ? colors.primary : colors.border }]}>
        <Feather name="search" size={16} color={colors.mutedText} />
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.mutedText}
          accessibilityLabel="Search query"
          returnKeyType="search"
          autoFocus={autoFocus}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={100}
          onSubmitEditing={onSubmit}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, { color: colors.foreground, outlineStyle: "none" } as never]}
        />
        {value.length > 0 ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear query" onPress={() => onChangeText("")} hitSlop={10} style={styles.clearButton}>
            <Feather name="x" size={16} color={colors.mutedText} />
          </Pressable>
        ) : null}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Search"
        accessibilityState={{ disabled: loading || value.trim().length === 0, busy: Boolean(loading) }}
        disabled={loading || value.trim().length === 0}
        onPress={onSubmit}
        style={({ pressed }) => [
          styles.searchButton,
          { backgroundColor: colors.primary },
          (loading || value.trim().length === 0) && { opacity: 0.45 },
          pressed && !reduceMotion && styles.pressed,
        ]}
      >
        {loading ? <ActivityIndicator size="small" color={colors.onPrimary} /> : <Text style={[styles.searchButtonText, { color: colors.onPrimary }]}>Search</Text>}
      </Pressable>
    </View>
  );
}

/** Compact result row used on the results screen. */
export function ResultRow({ item, query, onPress }: { item: SearchItem; query?: string; onPress: () => void }) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const [focused, setFocused] = React.useState(false);
  const typeEntry = CONTENT_TYPES.find((entry) => entry.type === item.type);
  const metaParts = [...item.meta];
  if (item.author) metaParts.push(item.author);
  if (item.date) metaParts.push(formatDate(item.date));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${typeEntry?.label ?? "Result"}: ${item.title}${item.author ? `, by ${item.author}` : ""}`}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.resultRow,
        focused && { borderColor: colors.primary, borderWidth: 1.5 },
        pressed && { backgroundColor: colors.hover },
        pressed && !reduceMotion && styles.pressed,
      ]}
    >
      <View style={[styles.typeIcon, { backgroundColor: colors.accentSurface, borderColor: colors.border }]}>
        <Feather name={(typeEntry?.icon ?? "file-text") as never} size={16} color={colors.primary} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <HighlightText text={item.title} query={query} variant="bodyBold" numberOfLines={2} />
        {item.description ? (
          <Txt variant="caption" color={colors.secondaryText} numberOfLines={2} style={{ marginTop: 2 }}>
            {item.description}
          </Txt>
        ) : null}
        <View style={styles.metaRow}>
          <Text style={[styles.typeLabel, { color: colors.primary }]} numberOfLines={1}>
            {typeEntry?.label ?? "Result"}
          </Text>
          {metaParts.length > 0 ? (
            <Txt variant="caption" color={colors.mutedText} numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
              {" · "}
              {metaParts.join(" · ")}
            </Txt>
          ) : null}
        </View>
      </View>
      <Feather name="chevron-right" size={16} color={colors.mutedText} />
    </Pressable>
  );
}

/** Horizontal category filter chips for the results screen. */
export function CategoryFilterChips({
  value,
  counts,
  onChange,
  gutter = 16,
}: {
  value: "all" | string;
  counts: Record<string, number>;
  onChange: (value: "all" | string) => void;
  gutter?: number;
}) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const responsive = useResponsive();
  const options = [{ type: "all" as const, plural: "All", icon: "grid" }, ...CONTENT_TYPES];
  const rowStyle = { ...styles.chipRow, paddingHorizontal: gutter, ...(responsive.isMobile ? {} : { flexWrap: "wrap" as const }) };
  const chips = options.map((option) => {
    const active = value === option.type;
    const count = counts[option.type] ?? 0;
    return (
      <Pressable
        key={option.type}
        accessibilityRole="tab"
        accessibilityLabel={`${option.plural}, ${count} results`}
        accessibilityState={{ selected: active }}
        onPress={() => onChange(option.type)}
        style={({ pressed }) => [
          styles.categoryChip,
          {
            backgroundColor: active ? colors.primary : colors.surface,
            borderColor: active ? colors.primary : colors.border,
          },
          pressed && !reduceMotion && styles.pressed,
        ]}
      >
        <Feather name={(option.icon ?? "grid") as never} size={13} color={active ? colors.onPrimary : colors.secondaryText} />
        <Text style={[styles.categoryChipText, { color: active ? colors.onPrimary : colors.secondaryText }]} numberOfLines={1}>
          {option.plural}
        </Text>
        <Text style={[styles.categoryChipCount, { color: active ? colors.onPrimary : colors.mutedText }]}>{count}</Text>
      </Pressable>
    );
  });
  if (!responsive.isMobile) {
    return (
      <View style={rowStyle} accessibilityRole="tablist">
        {chips}
      </View>
    );
  }
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={rowStyle} accessibilityRole="tablist">
      {chips}
    </ScrollView>
  );
}

/** Filled tag chip with a remove control. Cobalt = included, Ink = excluded. */
export function SelectedTagChip({
  label,
  tone,
  onRemove,
}: {
  label: string;
  tone: "include" | "exclude";
  onRemove: () => void;
}) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const bg = tone === "include" ? colors.primary : colors.foreground;
  const fg = tone === "include" ? colors.onPrimary : colors.background;
  return (
    <View style={[styles.selectedChip, { backgroundColor: bg }]}>
      <Text style={[styles.selectedChipText, { color: fg }]} numberOfLines={1}>
        {tone === "exclude" ? `Not ${label}` : label}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Remove ${label} from ${tone === "include" ? "included" : "excluded"} tags`}
        onPress={onRemove}
        hitSlop={8}
        style={({ pressed }) => [styles.selectedChipRemove, pressed && !reduceMotion && { opacity: 0.7 }]}
      >
        <Feather name="x" size={13} color={fg} />
      </Pressable>
    </View>
  );
}

/** Thin divider used between compact rows. */
export function RowDivider() {
  const colors = useColors();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 68 }} />;
}

/** Small section heading for cards. */
export function SearchSectionHeading({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const colors = useColors();
  return (
    <View style={styles.sectionHeading}>
      <Txt variant="subhead" style={{ flex: 1 }}>
        {title}
      </Txt>
      {action && onAction ? (
        <Pressable accessibilityRole="button" accessibilityLabel={action} onPress={onAction} hitSlop={6} style={styles.sectionAction}>
          <Text style={[styles.sectionActionText, { color: colors.primary }]}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  entry: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 52,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    paddingLeft: 14,
    paddingRight: 8,
  },
  entryText: { flex: 1, fontFamily: F.sansRegular, fontSize: 15, lineHeight: 22 },
  entryArrow: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.86, transform: [{ scale: 0.99 }] },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: SPACE.md,
    paddingTop: SPACE.xs,
    paddingBottom: SPACE.xs,
    minHeight: 56,
  },
  backButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  inputWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 44,
    borderRadius: RADIUS.md,
    borderWidth: 1.5,
    paddingHorizontal: 10,
    minWidth: 0,
  },
  input: { flex: 1, fontFamily: F.sansRegular, fontSize: 14, lineHeight: 22, paddingVertical: 0, minHeight: 40, minWidth: 0 },
  clearButton: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  searchButton: { minHeight: 44, minWidth: 72, borderRadius: RADIUS.md, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  searchButtonText: { fontFamily: F.sansBold, fontSize: 14, lineHeight: 20 },
  resultRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 68,
    borderRadius: 0,
    borderWidth: 0,
    ...(Platform.OS === "web" ? { cursor: "pointer" } : {}),
  },
  typeIcon: { width: 40, height: 40, borderRadius: RADIUS.md, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  metaRow: { flexDirection: "row", alignItems: "center", marginTop: 4, minWidth: 0, overflow: "hidden" },
  typeLabel: { fontFamily: F.sansBold, fontSize: 10, lineHeight: 14, letterSpacing: 0.6, textTransform: "uppercase", flexShrink: 0 },
  chipRow: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
  categoryChip: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 12, borderRadius: RADIUS.pill, borderWidth: 1 },
  categoryChipText: { fontFamily: F.sansMedium, fontSize: 13, lineHeight: 18 },
  categoryChipCount: { fontFamily: F.monoMedium, fontSize: 11, lineHeight: 16 },
  selectedChip: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 34, borderRadius: RADIUS.pill, paddingLeft: 12, paddingRight: 6, maxWidth: "100%" },
  selectedChipText: { fontFamily: F.sansBold, fontSize: 12, lineHeight: 18, flexShrink: 1 },
  selectedChipRemove: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: SPACE.xs, minHeight: 44 },
  sectionAction: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  sectionActionText: { fontFamily: F.sansBold, fontSize: 12, lineHeight: 18 },
});

