import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import React, { useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";

import { Button, Card, EmptyState, ErrorView, Pagination, Screen, Skeleton, Toast, Txt } from "@/components/kit";
import { CategoryFilterChips, ResultRow, RowDivider, SearchHeader, SelectedTagChip } from "@/components/search/parts";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { useResponsive } from "@/hooks/use-responsive";
import { firstParam, normalizeQuery, parseListParam, recordSearch } from "@/lib/search-history";
import { buildTagsHref, isSearchContentType, SEARCH_PAGE, type SearchContentType } from "@/lib/search-config";
import { formatCount } from "@/server/search/taxonomy";
import { trpc } from "@/lib/trpc";

const PAGE_SIZE = 15;

function isOfflineError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? "");
  const webOffline = typeof navigator !== "undefined" && navigator.onLine === false;
  return webOffline || /network|failed to fetch|fetch failed|offline|timeout/i.test(message);
}

export default function SearchResultsScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const params = useLocalSearchParams<{ q?: string; include?: string; exclude?: string; type?: string }>();

  const qParam = normalizeQuery(firstParam(params.q));
  const includeParam = firstParam(params.include);
  const excludeParam = firstParam(params.exclude);
  const typeParam = firstParam(params.type);

  const [text, setText] = useState(qParam);
  const [term, setTerm] = useState(qParam);
  const [filters, setFilters] = useState<{ include: string[]; exclude: string[] }>(() => {
    const exclude = parseListParam(excludeParam);
    return { include: parseListParam(includeParam).filter((key) => !exclude.includes(key)), exclude };
  });
  const [contentType, setContentType] = useState<"all" | SearchContentType>(isSearchContentType(typeParam) ? typeParam : "all");
  const [page, setPage] = useState(1);
  const gutter = responsive.isMobile ? 16 : 24;
  const contentWidth = responsive.isDesktop ? { maxWidth: 820, alignSelf: "center" as const, width: "100%" as const } : undefined;

  const hasFilters = filters.include.length > 0 || filters.exclude.length > 0;
  const hasCriteria = term.length > 0 || hasFilters;
  const query = trpc.search.results.useQuery(
    { q: term, include: filters.include, exclude: filters.exclude, contentType, page, limit: PAGE_SIZE },
    { enabled: hasCriteria, staleTime: 30_000, retry: 1 },
  );
  const meta = trpc.search.meta.useQuery(undefined, { staleTime: 5 * 60_000, enabled: hasFilters });
  const data = query.data;

  const labelFor = useMemo(() => {
    const map = new Map<string, string>();
    for (const category of meta.data?.categories ?? []) {
      for (const tag of category.tags) map.set(tag.key, tag.label);
    }
    return (key: string) => map.get(key) ?? key.split(":")[1]?.replace(/-/g, " ") ?? key;
  }, [meta.data]);

  const scrollTop = () => {
    scrollRef.current?.scrollTo({ y: 0, animated: !reduceMotion });
  };

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace(SEARCH_PAGE);
  };

  const submit = () => {
    const clean = normalizeQuery(text);
    if (!clean) return;
    void recordSearch(clean);
    if (clean === term) {
      setPage(1);
      if (page === 1) void query.refetch();
    } else {
      setTerm(clean);
      setPage(1);
    }
    scrollTop();
  };

  const changeType = (value: "all" | string) => {
    setContentType(value === "all" || !isSearchContentType(value) ? "all" : value);
    setPage(1);
    scrollTop();
  };

  const removeFilter = (tone: "include" | "exclude", key: string) => {
    setFilters((prev) => (tone === "include" ? { ...prev, include: prev.include.filter((item) => item !== key) } : { ...prev, exclude: prev.exclude.filter((item) => item !== key) }));
    setPage(1);
  };

  const clearFilters = () => {
    setFilters({ include: [], exclude: [] });
    setPage(1);
  };

  const changePage = (next: number) => {
    setPage(next);
    scrollTop();
  };

  const loading = hasCriteria && query.isLoading;
  const fetching = query.isFetching;
  const offline = query.isError && isOfflineError(query.error);

  const heading = (
    <View style={{ marginTop: 4 }}>
      <Txt variant="label" color={C.cobalt}>
        Search results
      </Txt>
      <Txt variant="h2" numberOfLines={2} style={{ marginTop: 2 }}>
        {term ? `Results for “${term}”` : "Filtered results"}
      </Txt>
      {data ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
          <Txt variant="body" color={C.inkSoft} accessibilityLiveRegion="polite">
            {formatCount(data.total)} {data.total === 1 ? "result" : "results"}
          </Txt>
          <Txt variant="caption" color={C.muted}>
            · Sorted by relevance
          </Txt>
          {fetching ? <ActivityIndicator size="small" color={C.cobalt} /> : null}
        </View>
      ) : null}
    </View>
  );

  const filtersBlock = hasFilters ? (
    <View style={{ marginTop: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
        <Txt variant="label" color={C.muted}>
          Active tag filters
        </Txt>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Edit tags"
          onPress={() => router.push(buildTagsHref({ include: filters.include, exclude: filters.exclude, q: term }))}
          hitSlop={6}
          style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 4 }}
        >
          <Txt variant="caption" color={C.cobalt} style={{ fontWeight: "700" }}>
            Edit tags
          </Txt>
        </Pressable>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {filters.include.map((key) => (
          <SelectedTagChip key={`include-${key}`} label={labelFor(key)} tone="include" onRemove={() => removeFilter("include", key)} />
        ))}
        {filters.exclude.map((key) => (
          <SelectedTagChip key={`exclude-${key}`} label={labelFor(key)} tone="exclude" onRemove={() => removeFilter("exclude", key)} />
        ))}
      </View>
    </View>
  ) : null;

  const loadingRows = (
    <View style={{ paddingHorizontal: 14, paddingVertical: 12, gap: 16 }} accessibilityRole="progressbar" accessibilityLabel="Searching">
      <Txt variant="caption" color={C.inkSoft} accessibilityLiveRegion="polite">
        Searching ManguCodes…
      </Txt>
      {[0, 1, 2, 3, 4].map((index) => (
        <View key={index} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          <Skeleton height={40} width={40} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton height={16} width={index % 2 === 0 ? "72%" : "58%"} />
            <Skeleton height={12} width="90%" />
            <Skeleton height={10} width="40%" />
          </View>
        </View>
      ))}
    </View>
  );

  let body: React.ReactNode;
  if (!hasCriteria) {
    body = (
      <View style={{ marginTop: 16 }}>
        <Card padded={false} style={{ paddingVertical: 8 }}>
          <EmptyState
            icon="search"
            title="Start a search"
            body="Enter a word or phrase in the search bar, or filter by tags to discover content."
            action="Open search"
            onAction={() => router.push(SEARCH_PAGE)}
          />
        </Card>
      </View>
    );
  } else if (loading) {
    body = (
      <View style={{ marginTop: 14 }}>
        <Card padded={false}>{loadingRows}</Card>
      </View>
    );
  } else if (query.isError) {
    body = (
      <View style={{ marginTop: 16 }}>
        {offline ? (
          <ErrorView title="You are offline" message="Check your internet connection, then try again." onRetry={() => query.refetch()} />
        ) : (
          <ErrorView message={query.error.message || "Search could not complete. Check your connection and try again."} onRetry={() => query.refetch()} />
        )}
      </View>
    );
  } else if (data && data.total === 0) {
    body = (
      <View style={{ marginTop: 16 }}>
        <Card padded={false} style={{ paddingVertical: 8 }}>
          <EmptyState
            icon="search"
            title={term ? `No results for “${term}”` : "No content matches these tags"}
            body={
              hasFilters
                ? "Remove a tag or clear filters to widen the search. Only public profiles and published content are shown."
                : "Try a shorter word, check the spelling, or search for a topic, language or member name."
            }
            action={hasFilters ? "Clear tag filters" : undefined}
            onAction={hasFilters ? clearFilters : undefined}
          />
          <View style={{ alignItems: "center", paddingBottom: 16, gap: 8 }}>
            <Button title="Edit tags" variant="outline" small icon="tag" onPress={() => router.push(buildTagsHref({ include: filters.include, exclude: filters.exclude, q: term }))} />
            <Txt variant="caption" color={C.muted} center style={{ maxWidth: 320 }}>
              Only public profiles and published content are shown.
            </Txt>
          </View>
        </Card>
      </View>
    );
  } else if (data) {
    body = (
      <>
        {data.partial ? (
          <View style={{ marginTop: 12 }}>
            <Toast message="Some categories could not be searched. Results may be incomplete." />
          </View>
        ) : null}
        <View style={{ marginTop: 12 }}>
          <Card padded={false}>
            {data.items.map((item, index) => (
              <View key={item.id}>
                {index > 0 ? <RowDivider /> : null}
                <ResultRow item={item} query={term || undefined} onPress={() => router.push(item.href as Href)} />
              </View>
            ))}
          </Card>
        </View>
        <Pagination page={data.page} pages={data.pages} onChange={changePage} />
        <Txt variant="caption" color={C.muted} center style={{ marginTop: 20 }}>
          Only public profiles and published content are shown.
        </Txt>
      </>
    );
  } else {
    body = null;
  }

  return (
    <Screen responsive={responsive}>
      <View style={contentWidth}>
        <SearchHeader
          value={text}
          onChangeText={setText}
          onSubmit={submit}
          onBack={goBack}
          loading={fetching && hasCriteria}
          placeholder="Search ManguCodes..."
        />
      </View>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 48 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={contentWidth}>
          {hasCriteria ? heading : null}
          {filtersBlock}

          {data && hasCriteria ? (
            <View style={{ marginHorizontal: -gutter, marginTop: 10 }}>
              <CategoryFilterChips value={contentType} counts={data.counts} onChange={changeType} />
            </View>
          ) : null}

          {body}
        </View>
      </ScrollView>
    </Screen>
  );
}

