import { Feather } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, Screen, Skeleton, Txt } from "@/components/kit";
import { SearchEntryButton, SearchSectionHeading } from "@/components/search/parts";
import { RADIUS } from "@/constants/design";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { useResponsive } from "@/hooks/use-responsive";
import { clearSearchHistory, loadSearchHistory, recordSearch, VISIBLE_SEARCH_HISTORY, type SearchHistoryEntry } from "@/lib/search-history";
import { buildResultsHref, SEARCH_PAGE, SEARCH_TAGS } from "@/lib/search-config";
import { formatCount } from "@/server/search/taxonomy";
import { trpc } from "@/lib/trpc";

export default function SearchLandingScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [history, setHistory] = useState<SearchHistoryEntry[]>([]);
  const [showAllHistory, setShowAllHistory] = useState(false);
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

  const openResults = (query: string) => {
    const clean = query.trim();
    if (!clean) return;
    void recordSearch(clean);
    router.push(buildResultsHref({ q: clean }));
  };

  const onClearHistory = () => {
    setHistory([]);
    setShowAllHistory(false);
    void clearSearchHistory();
  };

  const visibleHistory = showAllHistory ? history : history.slice(0, VISIBLE_SEARCH_HISTORY);
  const popular = meta.data?.popular ?? [];

  return (
    <Screen responsive={responsive}>
      <View style={contentWidth}>
        <BackBar />
      </View>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 48 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={contentWidth}>
          <View style={{ marginTop: 4 }}>
            <Txt variant="label" color={C.cobalt}>
              Search
            </Txt>
            <Txt variant="h2" level={1} style={{ marginTop: 2 }}>
              Search ManguCodes.
            </Txt>
            <Txt variant="body" color={C.inkSoft} style={{ marginTop: 4, maxWidth: 520 }}>
              Lessons, problems, projects, posts, people and events, in one place.
            </Txt>
          </View>

          <View style={{ marginTop: 16 }}>
            <SearchEntryButton onPress={() => router.push(SEARCH_PAGE)} />
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Find content by tags. Filter content using topics and categories."
            accessibilityHint="Opens the tag filter page"
            onPress={() => router.push(SEARCH_TAGS)}
            style={({ pressed }) => [
              {
                marginTop: 12,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                minHeight: 68,
                padding: 14,
                borderRadius: RADIUS.lg,
                borderWidth: 1,
                backgroundColor: pressed ? C.hover : C.cream,
                borderColor: pressed ? C.cobalt : C.line,
              },
              pressed && !reduceMotion && { opacity: 0.9 },
            ]}
          >
            <View style={{ width: 40, height: 40, borderRadius: RADIUS.md, backgroundColor: C.cobaltSoft, alignItems: "center", justifyContent: "center" }}>
              <Feather name="tag" size={18} color={C.cobalt} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt variant="bodyBold">Find content by tags</Txt>
              <Txt variant="caption" color={C.inkSoft} style={{ marginTop: 2 }}>
                Filter content using topics and categories.
              </Txt>
            </View>
            <Feather name="chevron-right" size={18} color={C.muted} />
          </Pressable>

          <Card padded={false} style={{ marginTop: 20, padding: 14 }}>
            <SearchSectionHeading title="Search history" action={history.length > 0 ? "Clear" : undefined} onAction={history.length > 0 ? onClearHistory : undefined} />
            {history.length === 0 ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingBottom: 2 }}>
                <Feather name="clock" size={14} color={C.muted} />
                <Txt variant="caption" color={C.inkSoft} style={{ flex: 1 }}>
                  Your recent searches appear here. History is private to this device.
                </Txt>
              </View>
            ) : (
              <>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {visibleHistory.map((entry) => (
                    <Chip key={entry.q} label={entry.q} onPress={() => openResults(entry.q)} />
                  ))}
                </View>
                {history.length > VISIBLE_SEARCH_HISTORY ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={showAllHistory ? "Show fewer searches" : "Show all searches"}
                    onPress={() => setShowAllHistory((value) => !value)}
                    hitSlop={6}
                    style={{ minHeight: 44, flexDirection: "row", alignItems: "center", alignSelf: "flex-start", marginTop: 4 }}
                  >
                    <Txt variant="caption" color={C.cobalt} style={{ fontWeight: "700" }}>
                      {showAllHistory ? "Show fewer" : `Show all (${history.length})`}
                    </Txt>
                  </Pressable>
                ) : null}
              </>
            )}
          </Card>

          <Card padded={false} style={{ marginTop: 16, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 6 }}>
            <SearchSectionHeading title="Popular searches" />
            {meta.isLoading ? (
              <View style={{ gap: 12, paddingVertical: 6 }} accessibilityLabel="Loading popular searches">
                {[0, 1, 2].map((index) => (
                  <Skeleton key={index} height={20} width={index === 1 ? "64%" : "78%"} />
                ))}
              </View>
            ) : meta.isError ? (
              <View style={{ paddingBottom: 10, gap: 8 }}>
                <Txt variant="caption" color={C.inkSoft}>
                  Popular searches could not load.
                </Txt>
                <Button title="Try again" variant="outline" small icon="refresh-cw" onPress={() => meta.refetch()} style={{ alignSelf: "flex-start" }} />
              </View>
            ) : popular.length === 0 ? (
              <Txt variant="caption" color={C.inkSoft} style={{ paddingBottom: 10 }}>
                Popular searches appear when published content is available.
              </Txt>
            ) : (
              <>
                {popular.map((entry, index) => (
                  <View key={entry.key}>
                    {index > 0 ? <View style={{ height: 1, backgroundColor: C.line, marginLeft: 32 }} /> : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Search for ${entry.label}, ${formatCount(entry.count)} items`}
                      onPress={() => openResults(entry.label)}
                      style={({ pressed }) => [
                        { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingVertical: 6 },
                        pressed && { opacity: 0.7 },
                      ]}
                    >
                      <Txt variant="mono" color={C.cobalt} style={{ width: 20 }}>
                        {String(index + 1).padStart(2, "0")}
                      </Txt>
                      <Txt variant="body" style={{ flex: 1, fontWeight: "700" }} numberOfLines={1}>
                        {entry.label}
                      </Txt>
                      <Txt variant="monoSm" color={C.muted}>
                        {formatCount(entry.count)}
                      </Txt>
                      <Feather name="arrow-up-right" size={14} color={C.muted} />
                    </Pressable>
                  </View>
                ))}
                <Txt variant="caption" color={C.muted} style={{ paddingVertical: 8 }}>
                  Ranked by how many published items use each topic.
                </Txt>
              </>
            )}
          </Card>
        </View>
      </ScrollView>
    </Screen>
  );
}

