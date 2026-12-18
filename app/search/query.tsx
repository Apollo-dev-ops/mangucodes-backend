import { Feather } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { Chip, Screen, Skeleton, Txt } from "@/components/kit";
import { SearchHeader, SearchSectionHeading } from "@/components/search/parts";
import { RADIUS } from "@/constants/design";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { useResponsive } from "@/hooks/use-responsive";
import { clearSearchHistory, loadSearchHistory, normalizeQuery, recordSearch, type SearchHistoryEntry } from "@/lib/search-history";
import { buildResultsHref, CONTENT_TYPES, SEARCH_LANDING } from "@/lib/search-config";
import { formatCount } from "@/server/search/taxonomy";
import { trpc } from "@/lib/trpc";

export default function SearchQueryScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [history, setHistory] = useState<SearchHistoryEntry[]>([]);
  const meta = trpc.search.meta.useQuery(undefined, { staleTime: 5 * 60_000 });
  const gutter = responsive.isMobile ? 16 : 24;
  const contentWidth = responsive.isDesktop ? { maxWidth: 760, alignSelf: "center" as const, width: "100%" as const } : undefined;

  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadSearchHistory().then((entries) => {
        if (active) setHistory(entries);
      });
      return () => {
        active = false;
      };
    }, []),
  );

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace(SEARCH_LANDING);
  };

  const submit = (raw?: string) => {
    const query = normalizeQuery(raw ?? text);
    if (!query) {
      setError("Type a word or phrase to search.");
      return;
    }
    setError("");
    setText(query);
    void recordSearch(query);
    router.push(buildResultsHref({ q: query }));
  };

  const onClearHistory = () => {
    setHistory([]);
    void clearSearchHistory();
  };

  const categories = CONTENT_TYPES.map((entry) => ({
    ...entry,
    count: meta.data?.contentTypes.find((item) => item.type === entry.type)?.count ?? 0,
  }));

  return (
    <Screen responsive={responsive}>
      <View style={contentWidth}>
        <SearchHeader value={text} onChangeText={(value) => { setText(value); if (error) setError(""); }} onSubmit={() => submit()} onBack={goBack} autoFocus />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 48 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={contentWidth}>
          {error ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2, marginBottom: 4 }} accessibilityLiveRegion="polite">
              <Feather name="alert-circle" size={14} color={C.red} />
              <Txt variant="caption" color={C.red}>
                {error}
              </Txt>
            </View>
          ) : null}

          <View style={{ marginTop: 8 }}>
            <SearchSectionHeading title="Recent searches" action={history.length > 0 ? "Clear" : undefined} onAction={history.length > 0 ? onClearHistory : undefined} />
            {history.length === 0 ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Feather name="clock" size={14} color={C.muted} />
                <Txt variant="caption" color={C.inkSoft} style={{ flex: 1 }}>
                  No recent searches yet. Submit a query to see it here.
                </Txt>
              </View>
            ) : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {history.map((entry) => (
                  <Chip key={entry.q} label={entry.q} onPress={() => submit(entry.q)} />
                ))}
              </View>
            )}
          </View>

          <View style={{ marginTop: 24 }}>
            <SearchSectionHeading title="Browse categories" />
            <Txt variant="caption" color={C.inkSoft} style={{ marginBottom: 12 }}>
              Jump straight into a content type.
            </Txt>
            {meta.isLoading ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                {[0, 1, 2, 3].map((index) => (
                  <View key={index} style={{ width: responsive.isMobile ? "47%" : "31%", minWidth: 140 }}>
                    <Skeleton height={68} />
                  </View>
                ))}
              </View>
            ) : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                {categories.map((entry) => (
                  <Pressable
                    key={entry.type}
                    accessibilityRole="button"
                    accessibilityLabel={`Browse ${entry.plural}, ${formatCount(entry.count)} items`}
                    onPress={() => router.push(buildResultsHref({ include: [`type:${entry.type}`] }))}
                    style={({ pressed }) => [
                      {
                        width: responsive.isMobile ? "47%" : "31%",
                        minWidth: 140,
                        flexGrow: 1,
                        minHeight: 68,
                        borderRadius: RADIUS.lg,
                        borderWidth: 1,
                        borderColor: pressed ? C.cobalt : C.line,
                        backgroundColor: pressed ? C.hover : C.cream,
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 10,
                      },
                      pressed && !reduceMotion && { opacity: 0.9 },
                    ]}
                  >
                    <View style={{ width: 36, height: 36, borderRadius: RADIUS.md, backgroundColor: C.cobaltSoft, alignItems: "center", justifyContent: "center" }}>
                      <Feather name={entry.icon as never} size={16} color={C.cobalt} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Txt variant="bodyBold" numberOfLines={1}>
                        {entry.plural}
                      </Txt>
                      <Txt variant="monoSm" color={C.muted} numberOfLines={1}>
                        {formatCount(entry.count)} {entry.count === 1 ? "item" : "items"}
                      </Txt>
                    </View>
                  </Pressable>
                ))}
              </View>
            )}
            {meta.isError ? (
              <View style={{ marginTop: 10, flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Txt variant="caption" color={C.inkSoft} style={{ flex: 1 }}>
                  Category counts could not load.
                </Txt>
                <Pressable accessibilityRole="button" accessibilityLabel="Retry loading categories" onPress={() => meta.refetch()} hitSlop={6} style={{ minHeight: 44, justifyContent: "center" }}>
                  <Txt variant="caption" color={C.cobalt} style={{ fontWeight: "700" }}>
                    Try again
                  </Txt>
                </Pressable>
              </View>
            ) : null}
          </View>
        </View>
      </ScrollView>
    </Screen>
  );
}

