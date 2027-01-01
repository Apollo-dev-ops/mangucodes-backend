import { Feather } from "@expo/vector-icons";
import { useRouter, type Href } from "expo-router";
import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, EmptyState, IconButton, LoadingView, ProgressBar, Screen, SearchField, Segmented, Txt } from "@/components/kit";
import { RADIUS, SPACE } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { bookCoverColor, bookCoverLetter, parseBookTags } from "@/lib/book-cover";
import { getUserMessage } from "@/lib/userError";
import { trpc } from "@/lib/trpc";

// Same behaviour as the prototype: tap once to include, twice to exclude, three times to clear.
const SUPER_TAGS = [
  "python",
  "security",
  "penetration-testing",
  "reverse-engineering",
  "assembly",
  "linux",
  "forensics",
  "beginners",
  "reference",
  "malware",
  "x86",
  "practical",
];

function statusLabel(status: string) {
  switch (status) {
    case "downloaded": return "Downloaded";
    case "reading": return "Reading";
    case "completed": return "Completed";
    default: return "Saved";
  }
}

function StatusBlock({
  label,
  color,
  progress,
  onDecrease,
  onIncrease,
}: {
  label: string;
  color: string;
  progress: number;
  onDecrease: () => void;
  onIncrease: () => void;
}) {
  const C = useDesignColors();
  return (
    <View style={{ gap: SPACE.xs }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Txt variant="label" color={color}>{label}</Txt>
        <Txt variant="monoSm" color={C.faint}>{progress}%</Txt>
      </View>
      <ProgressBar value={progress} color={color} track={C.line} height={6} />
      <View style={{ flexDirection: "row", gap: SPACE.xs, alignItems: "center", flexWrap: "wrap" }}>
        <Button title="−10%" small variant="outline" accessibilityLabel="Decrease progress by 10 percent" disabled={progress <= 0} onPress={onDecrease} />
        <Button title="+10%" small variant="outline" accessibilityLabel="Increase progress by 10 percent" disabled={progress >= 100} onPress={onIncrease} />
        {progress >= 100 ? <Txt variant="caption" color={C.green}>Finished</Txt> : null}
      </View>
    </View>
  );
}

export default function LibraryScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const [tab, setTab] = useState<"shelf" | "discover">("shelf");
  const [searchText, setSearchText] = useState("");
  const [discoverCategory, setDiscoverCategory] = useState<string | undefined>();
  const [discoverSort, setDiscoverSort] = useState<"popularity" | "title">("popularity");
  const [tagState, setTagState] = useState<Record<string, 1 | 2>>({});

  const gutter = responsive.horizontalGutter;
  const categoriesQuery = trpc.library.categories.useQuery();
  const categories = categoriesQuery.data ?? [];

  const shelfQuery = trpc.library.myShelf.useQuery(undefined, { retry: false, enabled: Boolean(user) });
  // Books load immediately — the reader no longer has to type before the shelf of books appears.
  const booksQuery = trpc.library.books.useQuery({
    category: discoverCategory,
    q: searchText.trim() ? searchText.trim() : undefined,
    sort: discoverSort,
    limit: 100,
  });

  const saveBook = trpc.library.saveBook.useMutation({ onSuccess: () => void shelfQuery.refetch() });
  const unsaveBook = trpc.library.unsaveBook.useMutation({ onSuccess: () => void shelfQuery.refetch() });
  const markDownloaded = trpc.library.markDownloaded.useMutation({ onSuccess: () => void shelfQuery.refetch() });
  const updateProgress = trpc.library.updateProgress.useMutation({ onSuccess: () => void shelfQuery.refetch() });

  const shelfBooks = shelfQuery.data ?? [];

  const discoverBooks = useMemo(() => {
    const allBooks = booksQuery.data?.books ?? [];
    const includes = Object.entries(tagState).filter(([, v]) => v === 1).map(([k]) => k);
    const excludes = Object.entries(tagState).filter(([, v]) => v === 2).map(([k]) => k);
    return allBooks.filter((book) => {
      const tags = parseBookTags(book.tags);
      if (includes.some((tag) => !tags.includes(tag))) return false;
      if (excludes.some((tag) => tags.includes(tag))) return false;
      return true;
    });
  }, [booksQuery.data?.books, tagState]);

  const activeTags = Object.entries(tagState);
  const cycleTag = (tag: string) => {
    setTagState((prev) => {
      const next = { ...prev };
      const current = next[tag] ?? 0;
      const value = ((current + 1) % 3) as 0 | 1 | 2;
      if (value === 0) delete next[tag];
      else next[tag] = value;
      return next;
    });
  };

  const requireAuth = () => router.push("/welcome");

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <View style={{ flex: 1, width: "100%", maxWidth: 920, alignSelf: "center" }}>
        <View style={{ paddingHorizontal: gutter, paddingTop: SPACE.xxs }}>
          <Segmented options={[{ value: "shelf", label: "Shelf" }, { value: "discover", label: "Discover" }]} value={tab} onChange={(v) => setTab(v as "shelf" | "discover")} />
        </View>

        <View style={{ paddingHorizontal: gutter, paddingTop: SPACE.md, paddingBottom: SPACE.sm }}>
          <Txt variant="label" color={C.primary}>{tab === "shelf" ? "SHELF" : "DISCOVER"}</Txt>
          <Txt variant="display" style={{ marginTop: 2 }}>{tab === "shelf" ? "Your books" : "Super search"}</Txt>
          <Txt variant="body" color={C.muted} style={{ marginTop: SPACE.xxs }}>
            {tab === "shelf" ? "Pick up where you left off." : "Find books by title, tag, category or popularity."}
          </Txt>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: SPACE.xxl }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {tab === "shelf" ? (
            !user ? (
              <Card style={{ marginTop: SPACE.sm }}>
                <Txt variant="heading" center style={{ marginTop: SPACE.xs }}>Sign in to keep a shelf.</Txt>
                <Txt variant="body" color={C.muted} center style={{ marginTop: SPACE.xxs }}>
                  Save books, track progress and keep your place on every device.
                </Txt>
                <Button title="Sign in" variant="outline" small onPress={requireAuth} style={{ marginTop: SPACE.md, alignSelf: "center" }} />
              </Card>
            ) : shelfQuery.isLoading ? (
              <LoadingView label="Loading your shelf" />
            ) : shelfBooks.length === 0 ? (
              <EmptyState icon="book-open" title="Nothing on your shelf yet." body="Open Discover and save books to read them here." />
            ) : (
              <View style={{ gap: SPACE.sm }}>
                {shelfBooks.map((book) => {
                  const isSaved = book.status === "saved";
                  const isDownloaded = book.status === "downloaded";
                  const progress = book.progress;
                  const statusColor = book.status === "completed" ? C.green : book.status === "reading" ? C.primary : C.muted;
                  return (
                    <Card key={book.bookId} style={{ padding: SPACE.md, gap: SPACE.sm }}>
                      <View style={{ flexDirection: "row", gap: SPACE.xs, alignItems: "flex-start" }}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Open ${book.title}`}
                          onPress={() => router.push(`/book/${book.bookId}` as Href)}
                          style={{ flexDirection: "row", gap: SPACE.sm, flex: 1, minWidth: 0 }}
                        >
                          <View style={{ width: 40, height: 56, borderRadius: RADIUS.sm, backgroundColor: bookCoverColor(book.bookId, C), alignItems: "center", justifyContent: "center" }}>
                            <Txt variant="heading" color={C.onAccent}>{bookCoverLetter(book.title)}</Txt>
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Txt variant="bodyBold" numberOfLines={2}>{book.title}</Txt>
                            <Txt variant="caption" color={C.muted} style={{ marginTop: 2 }}>{book.category}</Txt>
                          </View>
                        </Pressable>
                        <IconButton
                          icon="bookmark"
                          accessibilityLabel={isSaved ? "Remove from shelf" : "Save book"}
                          selected={isSaved}
                          tone={isSaved ? "accent" : "ghost"}
                          size={40}
                          onPress={() => (isSaved ? unsaveBook.mutate({ bookId: book.bookId }) : saveBook.mutate({ bookId: book.bookId }))}
                        />
                        <IconButton
                          icon="download"
                          accessibilityLabel={isDownloaded ? "Downloaded" : "Mark as downloaded"}
                          selected={isDownloaded}
                          tone={isDownloaded ? "accent" : "ghost"}
                          size={40}
                          onPress={() => markDownloaded.mutate({ bookId: book.bookId })}
                        />
                      </View>
                      <StatusBlock
                        label={statusLabel(book.status)}
                        color={statusColor}
                        progress={progress}
                        onDecrease={() => updateProgress.mutate({ bookId: book.bookId, progress: Math.max(0, progress - 10) })}
                        onIncrease={() => updateProgress.mutate({ bookId: book.bookId, progress: Math.min(100, progress + 10) })}
                      />
                    </Card>
                  );
                })}
              </View>
            )
          ) : (
            <>
              <View style={{ gap: SPACE.xs, marginBottom: SPACE.sm }}>
                <SearchField value={searchText} onChangeText={setSearchText} placeholder="Search novels, authors or tags" accessibilityLabel="Search books" />
                <Segmented
                  options={[{ value: "popularity", label: "Popular" }, { value: "title", label: "A–Z" }]}
                  value={discoverSort}
                  onChange={(v) => setDiscoverSort(v as "popularity" | "title")}
                />
              </View>

              {/* SuperSearch card — the tag picker from the prototype. */}
              <Card style={{ padding: SPACE.md }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                  <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: C.primary, alignItems: "center", justifyContent: "center" }}>
                    <Feather name="sliders" size={15} color={C.onAccent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyBold">SuperSearch</Txt>
                    <Txt variant="caption" color={C.muted}>Tap a tag once to include it, twice to exclude it, three times to clear it.</Txt>
                  </View>
                </View>

                <Txt variant="label" color={C.muted} style={{ marginTop: SPACE.sm }}>CATEGORY</Txt>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs, marginTop: SPACE.xs }}>
                  <Chip label="All" active={!discoverCategory} onPress={() => setDiscoverCategory(undefined)} />
                  {categories.map((c) => (
                    <Chip key={c.category} label={`${c.category} (${c.count})`} active={discoverCategory === c.category} onPress={() => setDiscoverCategory(discoverCategory === c.category ? undefined : c.category)} />
                  ))}
                </View>

                <Txt variant="label" color={C.muted} style={{ marginTop: SPACE.sm }}>TOPICS</Txt>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs, marginTop: SPACE.xs }}>
                  {SUPER_TAGS.map((tag) => {
                    const state = tagState[tag] ?? 0;
                    return (
                      <Chip key={tag} label={state === 2 ? `${tag} ×` : tag} active={state === 1} tone={state === 2 ? "danger" : "default"} onPress={() => cycleTag(tag)} />
                    );
                  })}
                </View>
              </Card>

              {activeTags.length ? (
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: SPACE.sm }}>
                  <Txt variant="monoSm" color={C.muted}>{discoverBooks.length} {discoverBooks.length === 1 ? "BOOK" : "BOOKS"}</Txt>
                  <Button title="Clear tags" small variant="ghost" onPress={() => setTagState({})} />
                </View>
              ) : null}

              {booksQuery.isLoading ? (
                <LoadingView label="Loading books" />
              ) : booksQuery.isError ? (
                <Card style={{ marginTop: SPACE.md }}>
                  <Txt variant="heading" center style={{ marginTop: SPACE.xs }}>Could not load books.</Txt>
                  <Txt variant="body" color={C.muted} center style={{ marginTop: SPACE.xxs }}>{getUserMessage(booksQuery.error)}</Txt>
                </Card>
              ) : discoverBooks.length === 0 ? (
                <EmptyState icon="book-open" title="No books match." body="Remove a tag or try another word." />
              ) : (
                <View style={{ marginTop: SPACE.xs }}>
                  {discoverBooks.map((book, index) => (
                    <View
                      key={book.id}
                      style={{ flexDirection: "row", gap: SPACE.sm, alignItems: "center", paddingVertical: SPACE.xs, borderTopWidth: index === 0 ? 0 : 1, borderTopColor: C.line }}
                    >
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${book.title}`}
                        onPress={() => router.push(`/book/${book.id}` as Href)}
                        style={({ pressed }) => [{ flex: 1, flexDirection: "row", gap: SPACE.sm, alignItems: "center", minWidth: 0 }, pressed && { opacity: 0.7 }]}
                      >
                        <View style={{ width: 48, height: 68, borderRadius: RADIUS.sm, backgroundColor: bookCoverColor(book.id, C), alignItems: "center", justifyContent: "center" }}>
                          <Txt variant="heading" color={C.onAccent}>{bookCoverLetter(book.title)}</Txt>
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Txt variant="bodyBold" numberOfLines={2}>{book.title}</Txt>
                          <Txt variant="caption" color={C.muted} style={{ marginTop: SPACE.xxs }} numberOfLines={2}>
                            {parseBookTags(book.tags).slice(0, 3).join(", ") || book.category}
                          </Txt>
                        </View>
                      </Pressable>
                      <View style={{ alignItems: "center", gap: SPACE.xxs }}>
                        <IconButton
                          icon="bookmark"
                          accessibilityLabel="Save book"
                          tone="accent"
                          size={40}
                          onPress={() => (user ? saveBook.mutate({ bookId: book.id }) : requireAuth())}
                        />
                        <Txt variant="monoSm" color={C.faint}>OPEN</Txt>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </>
          )}
        </ScrollView>
      </View>
    </Screen>
  );
}
