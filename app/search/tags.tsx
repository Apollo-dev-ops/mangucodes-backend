import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BackBar, Button, Screen, Skeleton, Txt } from "@/components/kit";
import { SelectedTagChip } from "@/components/search/parts";
import { F, RADIUS } from "@/constants/design";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { useResponsive } from "@/hooks/use-responsive";
import { firstParam, normalizeQuery, parseListParam } from "@/lib/search-history";
import { buildResultsHref, SEARCH_PAGE } from "@/lib/search-config";
import { formatCount, sortTags } from "@/server/search/taxonomy";
import { trpc } from "@/lib/trpc";

type Mode = "include" | "exclude";
type SortMode = "popular" | "az";
type TagItem = { key: string; label: string; count: number; category: string };

export default function SearchTagsScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ include?: string; exclude?: string; q?: string }>();
  const initialInclude = useMemo(() => parseListParam(params.include), [params.include]);
  const initialExclude = useMemo(() => parseListParam(params.exclude), [params.exclude]);
  const qParam = normalizeQuery(firstParam(params.q));

  const [mode, setMode] = useState<Mode>("include");
  const [sort, setSort] = useState<SortMode>("popular");
  const [include, setInclude] = useState<string[]>(() => initialInclude.filter((key) => !initialExclude.includes(key)));
  const [exclude, setExclude] = useState<string[]>(() => initialExclude);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ topics: true });
  const meta = trpc.search.meta.useQuery(undefined, { staleTime: 5 * 60_000 });
  const gutter = responsive.isMobile ? 16 : 24;
  const contentWidth = responsive.isDesktop ? { maxWidth: 820, alignSelf: "center" as const, width: "100%" as const } : undefined;

  const labelByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const category of meta.data?.categories ?? []) {
      for (const tag of category.tags) map.set(tag.key, tag.label);
    }
    return map;
  }, [meta.data]);
  const labelFor = (key: string) => labelByKey.get(key) ?? key.split(":")[1]?.replace(/-/g, " ") ?? key;

  const toggle = (key: string) => {
    if (mode === "include") {
      setInclude((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]));
      setExclude((prev) => prev.filter((item) => item !== key));
    } else {
      setExclude((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]));
      setInclude((prev) => prev.filter((item) => item !== key));
    }
  };

  const removeTag = (tone: Mode, key: string) => {
    if (tone === "include") setInclude((prev) => prev.filter((item) => item !== key));
    else setExclude((prev) => prev.filter((item) => item !== key));
  };

  const reset = () => {
    setInclude([]);
    setExclude([]);
  };

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace(SEARCH_PAGE);
  };

  const submit = () => {
    if (include.length === 0 && exclude.length === 0) return;
    router.push(buildResultsHref({ q: qParam, include, exclude }));
  };

  const categories = meta.data?.categories ?? [];
  const selectedCount = include.length + exclude.length;

  return (
    <Screen responsive={responsive} edges={["top"]}>
      <View style={contentWidth}>
        <BackBar onBack={goBack} />
      </View>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 28 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={contentWidth}>
          <Txt variant="label" color={C.primary}>
            Tags
          </Txt>
          <Txt variant="h2" style={{ marginTop: 2 }}>
            Find content by tags
          </Txt>
          <Txt variant="body" color={C.inkSoft} style={{ marginTop: 4, maxWidth: 560 }}>
            Include tags to narrow results. Exclude tags to remove matching items.
          </Txt>

          {/* Include / Exclude tabs */}
          <View style={[styles.tabs, { backgroundColor: C.subtle, borderColor: C.line }]} accessibilityRole="tablist">
            {(["include", "exclude"] as Mode[]).map((value) => {
              const active = mode === value;
              const count = value === "include" ? include.length : exclude.length;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="tab"
                  accessibilityLabel={`${value === "include" ? "Include" : "Exclude"} tags${count ? `, ${count} selected` : ""}`}
                  accessibilityState={{ selected: active }}
                  onPress={() => setMode(value)}
                  style={({ pressed }) => [
                    styles.tab,
                    active && { backgroundColor: value === "include" ? C.primary : C.ink },
                    pressed && !reduceMotion && { opacity: 0.85 },
                  ]}
                >
                  <Feather name={value === "include" ? "plus-circle" : "minus-circle"} size={15} color={active ? (value === "include" ? C.onAccent : C.paper) : C.inkSoft} />
                  <Text style={[styles.tabText, { color: active ? (value === "include" ? C.onAccent : C.paper) : C.inkSoft }]}>
                    {value === "include" ? "Include" : "Exclude"}
                    {count > 0 ? ` (${count})` : ""}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Txt variant="caption" color={C.inkSoft} style={{ marginTop: 8 }}>
            {mode === "include"
              ? "Selecting a tag adds it to the included set. Results must match at least one included tag."
              : "Selecting a tag adds it to the excluded set. Results that match an excluded tag are removed."}
          </Txt>

          {/* Selected tags */}
          {selectedCount > 0 ? (
            <View style={{ marginTop: 18 }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                <Txt variant="subhead">Selected tags ({selectedCount})</Txt>
                <Pressable accessibilityRole="button" accessibilityLabel="Clear all selected tags" onPress={reset} hitSlop={6} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 4 }}>
                  <Text style={[styles.linkText, { color: C.primary }]}>Clear all</Text>
                </Pressable>
              </View>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {include.map((key) => (
                  <SelectedTagChip key={`include-${key}`} label={labelFor(key)} tone="include" onRemove={() => removeTag("include", key)} />
                ))}
                {exclude.map((key) => (
                  <SelectedTagChip key={`exclude-${key}`} label={labelFor(key)} tone="exclude" onRemove={() => removeTag("exclude", key)} />
                ))}
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginTop: 8 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <View style={[styles.legendDot, { backgroundColor: C.primary }]} />
                  <Txt variant="caption" color={C.inkSoft}>
                    Included
                  </Txt>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <View style={[styles.legendDot, { backgroundColor: C.ink }]} />
                  <Txt variant="caption" color={C.inkSoft}>
                    Excluded
                  </Txt>
                </View>
              </View>
            </View>
          ) : null}

          {/* Sorting */}
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 22 }}>
            <Txt variant="subhead">Tag groups</Txt>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel="Sort tags">
              {(["popular", "az"] as SortMode[]).map((value) => {
                const active = sort === value;
                return (
                  <Pressable
                    key={value}
                    accessibilityRole="radio"
                    accessibilityLabel={value === "popular" ? "Sort by popular" : "Sort A to Z"}
                    accessibilityState={{ selected: active }}
                    onPress={() => setSort(value)}
                    style={({ pressed }) => [
                      styles.sortChip,
                      { backgroundColor: active ? C.accentSurface : C.cream, borderColor: active ? C.primary : C.line },
                      pressed && !reduceMotion && { opacity: 0.85 },
                    ]}
                  >
                    <Feather name={value === "popular" ? "trending-up" : "type"} size={13} color={active ? C.primary : C.inkSoft} />
                    <Text style={[styles.sortText, { color: active ? C.primary : C.inkSoft }]}>{value === "popular" ? "Popular" : "A–Z"}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {meta.isLoading ? (
            <View style={{ gap: 10, marginTop: 14 }}>
              {[0, 1, 2, 3].map((index) => (
                <Skeleton key={index} height={52} />
              ))}
            </View>
          ) : meta.isError ? (
            <View style={{ alignItems: "flex-start", gap: 8, marginTop: 16 }}>
              <Txt variant="body" color={C.inkSoft}>
                Tags could not load. Check your connection and try again.
              </Txt>
              <Button title="Try again" variant="outline" small icon="refresh-cw" onPress={() => meta.refetch()} />
            </View>
          ) : (
            <View style={{ marginTop: 12, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: C.line, backgroundColor: C.cream, overflow: "hidden" }}>
              {categories.map((category, categoryIndex) => {
                const isOpen = Boolean(expanded[category.key]);
                const tags: TagItem[] = sortTags(
                  category.tags.filter((tag) => tag.count > 0),
                  sort,
                );
                return (
                  <View key={category.key} style={categoryIndex > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${category.label}, ${tags.length} ${tags.length === 1 ? "tag" : "tags"}`}
                      accessibilityState={{ expanded: isOpen }}
                      onPress={() => setExpanded((prev) => ({ ...prev, [category.key]: !isOpen }))}
                      style={({ pressed }) => [
                        styles.groupHeader,
                        pressed && { backgroundColor: C.hover },
                      ]}
                    >
                      <Feather name={isOpen ? "chevron-down" : "chevron-right"} size={18} color={C.inkSoft} />
                      <Txt variant="subhead" style={{ flex: 1 }}>
                        {category.label}
                      </Txt>
                      <View style={[styles.groupCount, { backgroundColor: C.subtle }]}>
                        <Text style={[styles.groupCountText, { color: C.inkSoft }]}>{tags.length}</Text>
                      </View>
                    </Pressable>
                    {isOpen ? (
                      <View style={{ paddingHorizontal: 14, paddingBottom: 14, paddingTop: 2 }}>
                        {tags.length === 0 ? (
                          <Txt variant="caption" color={C.inkSoft}>
                            No tags in this group yet.
                          </Txt>
                        ) : (
                          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                            {tags.map((tag) => {
                              const inInclude = include.includes(tag.key);
                              const inExclude = exclude.includes(tag.key);
                              const active = mode === "include" ? inInclude : inExclude;
                              const other = mode === "include" ? inExclude : inInclude;
                              const bg = active ? (mode === "include" ? C.primary : C.ink) : other ? C.subtle : C.cream;
                              const fg = active ? (mode === "include" ? C.onAccent : C.paper) : other ? C.inkSoft : C.ink;
                              return (
                                <Pressable
                                  key={tag.key}
                                  accessibilityRole="button"
                                  accessibilityLabel={`${tag.label}, ${formatCount(tag.count)} items${active ? `, selected as ${mode === "include" ? "included" : "excluded"}` : ""}`}
                                  accessibilityState={{ selected: active }}
                                  onPress={() => toggle(tag.key)}
                                  style={({ pressed }) => [
                                    styles.tagOption,
                                    { backgroundColor: bg, borderColor: active ? (mode === "include" ? C.primary : C.ink) : other ? C.primary : C.line },
                                    pressed && !reduceMotion && { opacity: 0.85 },
                                  ]}
                                >
                                  {active ? <Feather name={mode === "include" ? "check" : "x"} size={13} color={fg} /> : other ? <Feather name={mode === "include" ? "x" : "plus"} size={12} color={C.primary} /> : null}
                                  <Text style={[styles.tagOptionText, { color: fg }]} numberOfLines={1}>
                                    {tag.label}
                                  </Text>
                                  <Text style={[styles.tagOptionCount, { color: active ? fg : C.muted }]}>{formatCount(tag.count)}</Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        )}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Fixed bottom actions. Sits above the Android system navigation area. */}
      <View
        style={{
          borderTopWidth: 1,
          borderTopColor: C.line,
          backgroundColor: C.cream,
          paddingHorizontal: gutter,
          paddingTop: 12,
          paddingBottom: Math.max(insets.bottom, 12) + 8,
        }}
      >
        <View style={[contentWidth, { flexDirection: "row", gap: 12 }]}>
          <Button title="Reset" variant="outline" onPress={reset} disabled={selectedCount === 0} style={{ flex: 1 }} accessibilityLabel="Reset all selected tags" />
          <Button title="Submit" iconRight="arrow-right" onPress={submit} disabled={selectedCount === 0} style={{ flex: 1.3 }} accessibilityLabel="Submit tag filters and show results" />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: "row", borderRadius: RADIUS.md, borderWidth: 1, padding: 3, gap: 3, marginTop: 16 },
  tab: { flex: 1, minHeight: 44, borderRadius: RADIUS.sm, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 8 },
  tabText: { fontFamily: F.sansBold, fontSize: 13, lineHeight: 18 },
  linkText: { fontFamily: F.sansBold, fontSize: 12, lineHeight: 18 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  sortChip: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 44, paddingHorizontal: 12, borderRadius: RADIUS.pill, borderWidth: 1 },
  sortText: { fontFamily: F.sansBold, fontSize: 12, lineHeight: 18 },
  groupHeader: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 52, paddingHorizontal: 14, paddingVertical: 6 },
  groupCount: { minWidth: 26, borderRadius: RADIUS.sm, paddingHorizontal: 6, paddingVertical: 2, alignItems: "center" },
  groupCountText: { fontFamily: F.monoMedium, fontSize: 11, lineHeight: 16 },
  tagOption: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 12, borderRadius: RADIUS.pill, borderWidth: 1, maxWidth: "100%" },
  tagOptionText: { fontFamily: F.sansMedium, fontSize: 13, lineHeight: 18, flexShrink: 1 },
  tagOptionCount: { fontFamily: F.monoMedium, fontSize: 11, lineHeight: 16 },
});
