import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import { Linking, Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, ErrorView, LoadingView, ProgressBar, Screen, Txt } from "@/components/kit";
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

const COVER_COLORS = ["#7a3b8f", "#b0486a", "#23708c", "#3f4a9e", "#4c6b45", "#8f5a2b", "#2f6f5f", "#6b3b5f"];

export default function BookScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const params = useLocalSearchParams<{ id?: string }>();
  const bookId = Number(params.id);

  const bookQuery = trpc.library.book.useQuery({ id: bookId }, { enabled: Number.isFinite(bookId) && bookId > 0 });
  const shelfQuery = trpc.library.myShelf.useQuery(undefined, { retry: false, enabled: Boolean(user) });
  const saveBook = trpc.library.saveBook.useMutation({ onSuccess: () => void shelfQuery.refetch() });
  const unsaveBook = trpc.library.unsaveBook.useMutation({ onSuccess: () => void shelfQuery.refetch() });
  const markDownloaded = trpc.library.markDownloaded.useMutation({ onSuccess: () => void shelfQuery.refetch() });
  const updateProgress = trpc.library.updateProgress.useMutation({ onSuccess: () => void shelfQuery.refetch() });

  const book = bookQuery.data;
  const shelf = shelfQuery.data?.find((row) => row.bookId === bookId);
  const cover = COVER_COLORS[Math.abs(bookId) % COVER_COLORS.length];

  if (bookQuery.isLoading) {
    return <Screen responsive={responsive}><BackBar /><LoadingView label="Loading book" /></Screen>;
  }
  if (bookQuery.isError || !book) {
    return <Screen responsive={responsive}><BackBar /><ErrorView message="This book could not be found." onRetry={() => void bookQuery.refetch()} /></Screen>;
  }

  const open = async () => {
    if (!book.url) return;
    try {
      await Linking.openURL(book.url);
    } catch {
      // Ignore a failed external open; the reader can still save the book.
    }
  };

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: "row", gap: 16, marginTop: 6 }}>
          <View style={{ width: 92, height: 128, borderRadius: 6, backgroundColor: cover, alignItems: "center", justifyContent: "center" }}>
            <Txt variant="display" level={1} color="#fff" style={{ fontFamily: F.serif, fontSize: 44 }}>
              {book.title.replace(/^the\s+/i, "").trim().charAt(0).toUpperCase() || "?"}
            </Txt>
          </View>
          <View style={{ flex: 1, minWidth: 0, justifyContent: "center" }}>
            <Txt variant="label" color={C.cobalt}>{book.category}</Txt>
            <Txt variant="heading" style={{ marginTop: 4 }}>{book.title}</Txt>
            <Txt variant="caption" color={C.muted} style={{ marginTop: 6 }}>
              {book.popularity} readers opened this book
            </Txt>
          </View>
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 16 }}>
          {parseTags(book.tags).map((tag) => (
            <Chip key={tag} label={tag} tone="cobalt" />
          ))}
        </View>

        {book.description ? (
          <Card style={{ marginTop: 18 }}>
            <Txt variant="label" color={C.muted}>ABOUT THIS BOOK</Txt>
            <Txt variant="body" style={{ marginTop: 8, lineHeight: 22 }}>{book.description}</Txt>
          </Card>
        ) : null}

        {user && shelf ? (
          <Card style={{ marginTop: 14 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Txt variant="label" color={C.cobalt}>{shelf.status.toUpperCase()}</Txt>
              <Txt variant="monoSm" color={C.faint}>{shelf.progress}%</Txt>
            </View>
            <View style={{ marginTop: 8 }}>
              <ProgressBar value={shelf.progress} color={C.cobalt} track={C.line} height={6} />
            </View>
            <View style={{ flexDirection: "row", gap: 14, alignItems: "center", marginTop: 10 }}>
              <Pressable onPress={() => updateProgress.mutate({ bookId, progress: Math.max(0, shelf.progress - 10) })} hitSlop={6}>
                <Txt variant="caption" color={C.muted}>−10%</Txt>
              </Pressable>
              <Pressable onPress={() => updateProgress.mutate({ bookId, progress: Math.min(100, shelf.progress + 10) })} hitSlop={6}>
                <Txt variant="caption" color={C.muted}>+10%</Txt>
              </Pressable>
              <Pressable onPress={() => unsaveBook.mutate({ bookId })} hitSlop={6} style={{ marginLeft: "auto" }}>
                <Txt variant="caption" color={C.red}>Remove</Txt>
              </Pressable>
            </View>
          </Card>
        ) : null}

        <Button
          title={shelf ? "Open book" : "Save to shelf"}
          icon={shelf ? "external-link" : "bookmark"}
          variant="lime"
          onPress={() => {
            if (!user) { router.push("/welcome"); return; }
            if (!shelf) { saveBook.mutate({ bookId }); return; }
            markDownloaded.mutate({ bookId });
            void open();
          }}
          loading={saveBook.isPending}
          style={{ marginTop: 20 }}
        />
        {shelf ? (
          <Button title="Read in browser" variant="outline" icon="external-link" onPress={() => void open()} style={{ marginTop: 10 }} />
        ) : null}
        <Txt variant="monoSm" color={C.faint} center style={{ marginTop: 12 }}>
          Read on any device. Progress stays on your shelf.
        </Txt>
      </ScrollView>
    </Screen>
  );
}
