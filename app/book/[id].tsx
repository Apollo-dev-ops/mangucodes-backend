import { useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import { Linking, ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, ErrorView, LoadingView, ProgressBar, Screen, Txt } from "@/components/kit";
import { RADIUS, SPACE } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { bookCoverColor, bookCoverLetter, parseBookTags } from "@/lib/book-cover";
import { trpc } from "@/lib/trpc";

function statusLabel(status: string) {
  switch (status) {
    case "downloaded": return "Downloaded";
    case "reading": return "Reading";
    case "completed": return "Completed";
    default: return "Saved";
  }
}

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
  const cover = bookCoverColor(bookId, C);
  const progress = shelf?.progress ?? 0;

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
      <ScrollView contentContainerStyle={{ paddingHorizontal: responsive.horizontalGutter, paddingBottom: SPACE.xxl }} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: "row", gap: SPACE.md, marginTop: SPACE.xxs }}>
          <View style={{ width: 92, height: 128, borderRadius: RADIUS.sm, backgroundColor: cover, alignItems: "center", justifyContent: "center" }}>
            <Txt variant="display" color={C.onAccent} style={{ fontSize: 44 }}>
              {bookCoverLetter(book.title)}
            </Txt>
          </View>
          <View style={{ flex: 1, minWidth: 0, justifyContent: "center" }}>
            <Txt variant="label" color={C.cobalt}>{book.category}</Txt>
            <Txt variant="heading" style={{ marginTop: SPACE.xxs }}>{book.title}</Txt>
            <Txt variant="caption" color={C.muted} style={{ marginTop: SPACE.xs }}>
              {book.popularity} readers opened this book
            </Txt>
          </View>
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs, marginTop: SPACE.md }}>
          {parseBookTags(book.tags).map((tag) => (
            <Chip key={tag} label={tag} tone="cobalt" />
          ))}
        </View>

        {book.description ? (
          <Card style={{ marginTop: SPACE.md }}>
            <Txt variant="label" color={C.muted}>ABOUT THIS BOOK</Txt>
            <Txt variant="body" style={{ marginTop: SPACE.xs }}>{book.description}</Txt>
          </Card>
        ) : null}

        {user && shelf ? (
          <Card style={{ marginTop: SPACE.sm }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Txt variant="label" color={C.cobalt}>{statusLabel(shelf.status).toUpperCase()}</Txt>
              <Txt variant="monoSm" color={C.faint}>{progress}%</Txt>
            </View>
            <View style={{ marginTop: SPACE.xs }}>
              <ProgressBar value={progress} color={C.cobalt} track={C.line} height={6} />
            </View>
            <View style={{ flexDirection: "row", gap: SPACE.xs, alignItems: "center", marginTop: SPACE.xs, flexWrap: "wrap" }}>
              <Button
                title="−10%"
                small
                variant="outline"
                accessibilityLabel="Decrease progress by 10 percent"
                disabled={progress <= 0}
                onPress={() => updateProgress.mutate({ bookId, progress: Math.max(0, progress - 10) })}
              />
              <Button
                title="+10%"
                small
                variant="outline"
                accessibilityLabel="Increase progress by 10 percent"
                disabled={progress >= 100}
                onPress={() => updateProgress.mutate({ bookId, progress: Math.min(100, progress + 10) })}
              />
              <Button
                title="Remove"
                small
                variant="destructive"
                accessibilityLabel="Remove from shelf"
                onPress={() => unsaveBook.mutate({ bookId })}
                style={{ marginLeft: "auto" }}
              />
            </View>
          </Card>
        ) : null}

        <Button
          title={shelf ? "Open book" : "Save to shelf"}
          icon={shelf ? "external-link" : "bookmark"}
          variant="lime"
          onPress={() => {
            if (!user && typeof window === "undefined") {  router.push("/welcome"); return; }
            if (!shelf) { saveBook.mutate({ bookId }); return; }
            markDownloaded.mutate({ bookId });
            void open();
          }}
          loading={saveBook.isPending}
          style={{ marginTop: SPACE.lg }}
        />
        {shelf ? (
          <Button title="Read in browser" variant="outline" icon="external-link" onPress={() => void open()} style={{ marginTop: SPACE.xs }} />
        ) : null}
        <Txt variant="monoSm" color={C.faint} center style={{ marginTop: SPACE.sm }}>
          Read on any device. Progress stays on your shelf.
        </Txt>
      </ScrollView>
    </Screen>
  );
}
