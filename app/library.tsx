import { useDesignColors } from "@/hooks/use-design-colors";
import { getUserMessage } from "@/lib/userError";
import { useResponsive } from "@/hooks/use-responsive";
import { Feather } from "@expo/vector-icons";
import { useRouter, type Href } from "expo-router";
import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Card, Chip, EmptyState, LoadingView, ProgressBar, Screen, SearchField, Segmented, Txt } from "@/components/kit";
import { F } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";

function parseTags(tags: string | null): string[] {
  if (!tags) return [];
  try {
    const parsed = JSON.parse(tags);
    return Array.isArray(parsed) ? parsed.map(String) : [tags];
  } catch {
    return [tags];
  }
}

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

const COVER_COLORS = ["#7a3b8f", "#b0486a", "#23708c", "#3f4a9e", "#4c6b45", "#8f5a2b", "#2f6f5f", "#6b3b5f"];

function coverColor(id: number) {
  return COVER_COLORS[Math.abs(id) % COVER_COLORS.length];
}

function coverLetter(title: string) {
  return title.replace(/^the\s+/i, "").trim().charAt(0).toUpperCase() || "?";
}

function statusLabel(status: string) {
  switch (status) {
    case "downloaded": return "Downloaded";
    case "reading": return "Reading";
    case "completed": return "Completed";
    default: return "Saved";
  }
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
      const tags = parseTags(book.tags);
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
        <View style={{ paddingHorizontal: 20, paddingTop: 4 }}>
          <Segmented options={[{ value: "shelf", label: "Shelf" }, { value: "discover", label: "Discover" }]} value={tab} onChange={(v) => setTab(v as "shelf" | "discover")} />
        </View>

        <View style={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 10 }}>
          <Txt variant="label" color={C.cobalt}>{tab === "shelf" ? "SHELF" : "DISCOVER"}</Txt>
          <Txt variant="display" style={{ marginTop: 2 }}>{tab === "shelf" ? "Your books" : "Super search"}</Txt>
          <Txt variant="body" color={C.muted} style={{ marginTop: 4 }}>
            {tab === "shelf" ? "Pick up where you left off." : "Find books by title, tag, category or popularity."}
          </Txt>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 36 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {tab === "shelf" ? (
            !user ? (
              <Card style={{ marginTop: 12 }}>
                <Txt variant="heading" center style={{ marginTop: 8 }}>Sign in to keep a shelf.</Txt>
                <Txt variant="body" color={C.muted} center style={{ marginTop: 4 }}>
                  Save books, track progress and keep your place on every device.
                </Txt>
                <Pressable onPress={requireAuth} style={{ marginTop: 12, alignSelf: "center", minHeight: 44, justifyContent: "center" }}>
                  <Txt variant="bodyBold" color={C.cobalt}>Sign in</Txt>
                </Pressable>
              </Card>
            ) : shelfQuery.isLoading ? (
              <LoadingView label="Loading your shelf" />
            ) : shelfBooks.length === 0 ? (
              <EmptyState icon="book-open" title="Nothing on your shelf yet." body="Open Discover and save books to read them here." />
            ) : (
              <View style={{ gap: 12 }}>
                {shelfBooks.map((book) => {
                  const isSaved = book.status === "saved";
                  const isDownloaded = book.status === "downloaded";
                  const progress = book.progress;
                  const statusColor = book.status === "completed" ? C.green : book.status === "reading" ? C.cobalt : C.muted;
                  return (
                    <Card key={book.bookId} style={{ padding: 14, gap: 10 }}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${book.title}`}
                        onPress={() => router.push(`/book/${book.bookId}` as Href)}
                        style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}
                      >
                        <View style={{ flexDirection: "row", gap: 12, flex: 1, minWidth: 0 }}>
                          <View style={{ width: 40, height: 56, borderRadius: 4, backgroundColor: coverColor(book.bookId), alignItems: "center", justifyContent: "center" }}>
                            <Txt variant="heading" color={C.onAccent} style={{ fontFamily: F.serif }}>{coverLetter(book.title)}</Txt>
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Txt variant="bodyBold" numberOfLines={2}>{book.title}</Txt>
                            <Txt variant="caption" color={C.muted} style={{ marginTop: 2 }}>{book.category}</Txt>
                          </View>
                        </View>
                        <View style={{ gap: 6 }}>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={isSaved ? "Remove from shelf" : "Save book"}
                            onPress={() => (isSaved ? unsaveBook.mutate({ bookId: book.bookId }) : saveBook.mutate({ bookId: book.bookId }))}
                            hitSlop={8}
                            style={{ minWidth: 44, minHeight: 44, alignItems: "flex-end", justifyContent: "center" }}
                          >
                            <Txt variant="caption" color={isSaved ? C.cobalt : C.muted}>{isSaved ? "Saved" : "Save"}</Txt>
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={isDownloaded ? "Downloaded" : "Mark as downloaded"}
                            onPress={() => markDownloaded.mutate({ bookId: book.bookId })}
                            hitSlop={8}
                            style={{ minWidth: 44, minHeight: 44, alignItems: "flex-end", justifyContent: "center" }}
                          >
                            <Txt variant="caption" color={isDownloaded ? C.cobalt : C.muted}>{isDownloaded ? "Downloaded" : "Download"}</Txt>
                          </Pressable>
                        </View>
                      </Pressable>
                      <View style={{ gap: 8 }}>
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                          <Txt variant="label" color={statusColor}>{statusLabel(book.status)}</Txt>
                          <Txt variant="monoSm" color={C.faint}>{progress}%</Txt>
                        </View>
                        <ProgressBar value={progress} color={statusColor} track={C.line} height={6} />
                        <View style={{ flexDirection: "row", gap: 14, alignItems: "center" }}>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Decrease progress by 10 percent"
                            onPress={() => updateProgress.mutate({ bookId: book.bookId, progress: Math.max(0, progress - 10) })}
                            hitSlop={8}
                            style={{ minHeight: 44, justifyContent: "center" }}
                          >
                            <Txt variant="caption" color={C.muted}>−10%</Txt>
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Increase progress by 10 percent"
                            onPress={() => updateProgress.mutate({ bookId: book.bookId, progress: Math.min(100, progress + 10) })}
                            hitSlop={8}
                            style={{ minHeight: 44, justifyContent: "center" }}
                          >
                            <Txt variant="caption" color={C.muted}>+10%</Txt>
                          </Pressable>
                          {book.status === "completed" ? <Txt variant="caption" color={C.green}>Finished</Txt> : null}
                        </View>
                      </View>
                    </Card>
                  );
                })}
              </View>
            )
          ) : (
            <>
              <View style={{ gap: 10, marginBottom: 14 }}>
                <SearchField value={searchText} onChangeText={setSearchText} placeholder="Search novels, authors or tags" accessibilityLabel="Search books" />
                <Segmented
                  options={[{ value: "popularity", label: "Popular" }, { value: "title", label: "A–Z" }]}
                  value={discoverSort}
                  onChange={(v) => setDiscoverSort(v as "popularity" | "title")}
                />
              </View>

              {/* SuperSearch card — the tag picker from the prototype. */}
              <Card style={{ padding: 14 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: C.cobalt, alignItems: "center", justifyContent: "center" }}>
                    <Feather name="sliders" size={15} color={C.onAccent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyBold">SuperSearch</Txt>
                    <Txt variant="caption" color={C.muted}>Tap a tag once to include it, twice to exclude it, three times to clear it.</Txt>
                  </View>
                </View>

                <Txt variant="label" color={C.muted} style={{ marginTop: 14 }}>CATEGORY</Txt>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 7 }}>
                  <Chip label="All" active={!discoverCategory} onPress={() => setDiscoverCategory(undefined)} />
                  {categories.map((c) => (
                    <Chip key={c.category} label={`${c.category} (${c.count})`} active={discoverCategory === c.category} onPress={() => setDiscoverCategory(discoverCategory === c.category ? undefined : c.category)} />
                  ))}
                </View>

                <Txt variant="label" color={C.muted} style={{ marginTop: 14 }}>TOPICS</Txt>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 7 }}>
                  {SUPER_TAGS.map((tag) => {
                    const state = tagState[tag] ?? 0;
                    return (
                      <Chip key={tag} label={state === 2 ? `${tag} ×` : tag} active={state === 1} tone={state === 2 ? "danger" : "default"} onPress={() => cycleTag(tag)} />
                    );
                  })}
                </View>
              </Card>

              {activeTags.length ? (
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 }}>
                  <Txt variant="monoSm" color={C.muted}>{discoverBooks.length} {discoverBooks.length === 1 ? "BOOK" : "BOOKS"}</Txt>
                  <Pressable onPress={() => setTagState({})} hitSlop={8} style={{ minHeight: 44, justifyContent: "center" }}>
                    <Txt variant="caption" color={C.cobalt}>Clear tags</Txt>
                  </Pressable>
                </View>
              ) : null}

              {booksQuery.isLoading ? (
                <LoadingView label="Loading books" />
              ) : booksQuery.isError ? (
                <Card style={{ marginTop: 16 }}>
                  <Txt variant="heading" center style={{ marginTop: 8 }}>Could not load books.</Txt>
                  <Txt variant="body" color={C.muted} center style={{ marginTop: 4 }}>{getUserMessage(booksQuery.error)}</Txt>
                </Card>
              ) : discoverBooks.length === 0 ? (
                <EmptyState icon="book-open" title="No books match." body="Remove a tag or try another word." />
              ) : (
                <View style={{ marginTop: 8 }}>
                  {discoverBooks.map((book, index) => (
                    <Pressable
                      key={book.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${book.title}`}
                      onPress={() => router.push(`/book/${book.id}` as Href)}
                      style={({ pressed }) => [{ flexDirection: "row", gap: 12, paddingVertical: 10, borderTopWidth: index === 0 ? 0 : 1, borderTopColor: C.line }, pressed && { opacity: 0.7 }]}
                    >
                      <View style={{ width: 48, height: 68, borderRadius: 4, backgroundColor: coverColor(book.id), alignItems: "center", justifyContent: "center" }}>
                        <Txt variant="heading" color={C.onAccent} style={{ fontFamily: F.serif, fontSize: 22 }}>{coverLetter(book.title)}</Txt>
                      </View>
                      <View style={{ flex: 1, minWidth: 0, justifyContent: "center" }}>
                        <Txt variant="bodyBold" numberOfLines={2}>{book.title}</Txt>
                        <Txt variant="caption" color={C.muted} style={{ marginTop: 3 }} numberOfLines={2}>
                          {parseTags(book.tags).slice(0, 3).join(", ") || book.category}
                        </Txt>
                      </View>
                      <View style={{ justifyContent: "center", gap: 6, alignItems: "flex-end" }}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Save book"
                          onPress={() => (user ? saveBook.mutate({ bookId: book.id }) : requireAuth())}
                          hitSlop={8}
                          style={{ minWidth: 44, minHeight: 28, alignItems: "flex-end", justifyContent: "center" }}
                        >
                          <Feather name="bookmark" size={17} color={C.cobalt} />
                        </Pressable>
                        <Txt variant="monoSm" color={C.faint}>OPEN</Txt>
                      </View>
                    </Pressable>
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
