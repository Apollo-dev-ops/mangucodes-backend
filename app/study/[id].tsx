import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, ErrorView, Field, LoadingView, ProgressBar, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function DeckScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const deckId = Number(id);
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const query = trpc.study.deck.useQuery({ id: deckId }, { enabled: Number.isFinite(deckId) });
  const review = trpc.study.review.useMutation({
    onSuccess: () => {
      void utils.study.deck.invalidate({ id: deckId });
      void utils.study.stats.invalidate();
      void utils.study.decks.invalidate();
    },
  });
  const addCard = trpc.study.addCard.useMutation({
    onSuccess: () => {
      setFront("");
      setBack("");
      void utils.study.deck.invalidate({ id: deckId });
      void utils.study.decks.invalidate();
    },
  });
  const updateDeck = trpc.study.updateDeck.useMutation({
    onSuccess: () => {
      void utils.study.deck.invalidate({ id: deckId });
      void utils.study.decks.invalidate();
    },
  });
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (query.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView label="Opening deck" />
      </Screen>
    );
  }
  if (query.isError || !query.data) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(query.error, "This deck is missing or private.")} onRetry={() => query.refetch()} />
      </Screen>
    );
  }

  const { deck, cards, isOwner, reviewedCount } = query.data;
  const card = cards[index];
  const percent = cards.length ? (reviewedCount / cards.length) * 100 : 0;

  const grade = (result: "again" | "good" | "easy") => {
    if (!user) {
      router.push("/welcome");
      return;
    }
    if (!card) return;
    review.mutate({ cardId: card.id, result });
    setFlipped(false);
    setIndex((value) => (value + 1) % Math.max(1, cards.length));
  };

  return (
    <Screen responsive={responsive}>
      <BackBar right={<Chip label={`${cards.length} CARDS`} />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 44 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.cobalt}>{deck.topic ? deck.topic.toUpperCase() : "FLASHCARDS"}</Txt>
        <Txt variant="title" style={{ marginTop: 4 }}>{deck.title}</Txt>
        {deck.description ? <Txt variant="caption" color={C.muted} style={{ marginTop: 6 }}>{deck.description}</Txt> : null}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 }}>
          <Chip label={deck.visibility.toUpperCase()} />
          <Chip label={deck.status.toUpperCase()} tone={deck.status === "published" ? "success" : "warning"} />
        </View>

        <View style={{ marginTop: 14 }}>
          <ProgressBar value={percent} height={6} />
          <Txt variant="monoSm" color={C.faint} style={{ marginTop: 6 }}>{reviewedCount} OF {cards.length} REVIEWED</Txt>
        </View>

        {!cards.length ? (
          <Card style={{ marginTop: 18, alignItems: "center", padding: 24 }}>
            <Feather name="layers" size={22} color={C.faint} />
            <Txt variant="heading" center style={{ marginTop: 8 }}>No cards yet</Txt>
            <Txt variant="caption" color={C.muted} center style={{ marginTop: 4 }}>
              {isOwner ? "Add the first card below." : "The owner has not added cards yet."}
            </Txt>
          </Card>
        ) : (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel={flipped ? "Hide answer" : "Show answer"} onPress={() => setFlipped((value) => !value)} style={{ marginTop: 18 }}>
              <Card style={{ minHeight: 190, padding: 22, justifyContent: "center" }}>
                <Txt variant="label" color={C.faint}>{flipped ? "ANSWER" : "PROMPT"}</Txt>
                <Txt variant="heading" style={{ marginTop: 10, lineHeight: 29 }}>{flipped ? card.back : card.front}</Txt>
                <Txt variant="monoSm" color={C.cobalt} style={{ marginTop: 16 }}>{flipped ? "TAP TO HIDE" : "TAP TO REVEAL"}</Txt>
                {card.lastResult ? <Txt variant="monoSm" color={C.faint} style={{ marginTop: 6 }}>LAST: {card.lastResult.toUpperCase()}</Txt> : null}
              </Card>
            </Pressable>

            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Previous card" onPress={() => { setFlipped(false); setIndex((value) => (value - 1 + cards.length) % cards.length); }} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 5 }}>
                <Feather name="arrow-left" size={15} color={C.ink} />
                <Txt variant="caption">Previous</Txt>
              </Pressable>
              <Txt variant="monoSm" color={C.faint}>{index + 1} / {cards.length}</Txt>
              <Pressable accessibilityRole="button" accessibilityLabel="Next card" onPress={() => { setFlipped(false); setIndex((value) => (value + 1) % cards.length); }} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 5 }}>
                <Txt variant="caption">Next</Txt>
                <Feather name="arrow-right" size={15} color={C.ink} />
              </Pressable>
            </View>

            <View style={{ flexDirection: "row", gap: 7, marginTop: 12 }}>
              <Button title="Again" variant="outline" small onPress={() => grade("again")} style={{ flex: 1 }} />
              <Button title="Good" variant="secondary" small onPress={() => grade("good")} style={{ flex: 1 }} />
              <Button title="Easy" variant="lime" small onPress={() => grade("easy")} style={{ flex: 1 }} />
            </View>
          </>
        )}

        {isOwner ? (
          <>
            <Txt variant="label" color={C.muted} style={{ marginTop: 26, marginBottom: 8 }}>MANAGE</Txt>
            <Card style={{ gap: 9 }}>
              <Field label="New card front" value={front} onChangeText={setFront} placeholder="What does O(log n) mean?" />
              <Field label="New card back" value={back} onChangeText={setBack} placeholder="The work grows with the logarithm of the input size." multiline style={{ height: 80 }} />
              {error ? <Txt variant="caption" color={C.red}>{error}</Txt> : null}
              <Button
                title="Add card"
                icon="plus"
                small
                loading={addCard.isPending}
                onPress={() => {
                  setError(null);
                  if (front.trim().length < 1 || back.trim().length < 1) return setError("Both sides need text.");
                  addCard.mutate({ deckId, front: front.trim(), back: back.trim() }, { onError: (mutationError) => setError(getUserMessage(mutationError)) });
                }}
              />
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Button
                  title={deck.status === "published" ? "Unpublish" : "Publish deck"}
                  variant="outline"
                  small
                  loading={updateDeck.isPending}
                  onPress={() => updateDeck.mutate({ id: deckId, published: deck.status !== "published" }, { onError: (mutationError) => setError(getUserMessage(mutationError)) })}
                  style={{ flex: 1 }}
                />
                <Button
                  title={deck.visibility === "public" ? "Make private" : "Make public"}
                  variant="outline"
                  small
                  loading={updateDeck.isPending}
                  onPress={() => updateDeck.mutate({ id: deckId, visibility: deck.visibility === "public" ? "private" : "public" }, { onError: (mutationError) => setError(getUserMessage(mutationError)) })}
                  style={{ flex: 1 }}
                />
              </View>
            </Card>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
