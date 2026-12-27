import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, EmptyState, ErrorView, Field, Screen, SectionHeader, Skeleton, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

export default function StudyScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const decks = trpc.study.decks.useQuery(undefined);
  const stats = trpc.study.stats.useQuery(undefined, { enabled: Boolean(user) });
  const createDeck = trpc.study.createDeck.useMutation();
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setError(null);
    if (title.trim().length < 3) return setError("Give the deck a title of at least 3 characters.");
    try {
      const result = await createDeck.mutateAsync({ title: title.trim(), topic: topic.trim() || undefined, visibility });
      setTitle("");
      setTopic("");
      setShowForm(false);
      await utils.study.decks.invalidate();
      router.push(`/study/${result.id}`);
    } catch (mutationError) {
      setError(getUserMessage(mutationError, "Could not create the deck."));
    }
  };

  return (
    <Screen responsive={responsive}>
      <BackBar right={<Chip label="FLASHCARDS" tone="lime" />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40, width: "100%", maxWidth: 900, alignSelf: "center" }} showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.cobalt} style={{ marginTop: 8 }}>RECALL DRILLS</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Flashcards.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6, maxWidth: 560 }}>
          Flip a card, say the answer in your head, then grade yourself. Repeat the hard ones.
        </Txt>

        {user && stats.data ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 16 }}>
            {[
              { label: "REVIEWED", value: stats.data.reviewed },
              { label: "AGAIN", value: stats.data.again },
              { label: "GOOD", value: stats.data.good },
              { label: "EASY", value: stats.data.easy },
            ].map((item) => (
              <Card key={item.label} style={{ flex: 1, padding: 10, minWidth: 70 }}>
                <Txt variant="title" style={{ fontSize: 20, lineHeight: 26 }}>{item.value}</Txt>
                <Txt variant="monoSm" color={C.faint}>{item.label}</Txt>
              </Card>
            ))}
          </View>
        ) : null}

        <View style={{ flexDirection: "row", gap: 8, marginTop: 16 }}>
          <Button title="New deck" icon="plus" variant="lime" onPress={() => setShowForm((value) => !value)} style={responsive.isMobile ? { flex: 1 } : undefined} />
        </View>

        {showForm ? (
          <Card style={{ marginTop: 12, gap: 10 }}>
            <Field label="Deck title" value={title} onChangeText={setTitle} placeholder="Big-O notation" />
            <Field label="Topic" value={topic} onChangeText={setTopic} placeholder="algorithms" />
            <View style={{ flexDirection: "row", gap: 7 }}>
              <Chip label="Public" active={visibility === "public"} onPress={() => setVisibility("public")} />
              <Chip label="Private" active={visibility === "private"} onPress={() => setVisibility("private")} />
            </View>
            {error ? <Txt variant="caption" color={C.red}>{error}</Txt> : null}
            <Button title="Create deck" onPress={create} loading={createDeck.isPending} />
          </Card>
        ) : null}

        <SectionHeader label="DECKS" title="Choose a deck" />
        {decks.isLoading ? (
          <View style={{ gap: 10 }}>
            <Skeleton height={78} />
            <Skeleton height={78} />
          </View>
        ) : decks.isError ? (
          <ErrorView message={getUserMessage(decks.error)} onRetry={() => decks.refetch()} />
        ) : !decks.data?.length ? (
          <EmptyState icon="layers" title="No decks yet" body="Create the first deck and add a few cards." action="New deck" onAction={() => setShowForm(true)} />
        ) : (
          <View style={{ gap: 9 }}>
            {decks.data.map((deck) => (
              <Pressable key={deck.id} onPress={() => router.push(`/study/${deck.id}`)}>
                <Card style={{ padding: 13 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <View style={{ width: 36, height: 36, borderRadius: 11, backgroundColor: C.cobaltSoft, alignItems: "center", justifyContent: "center" }}>
                      <Feather name="layers" size={16} color={C.cobalt} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Txt variant="bodyBold" numberOfLines={1}>{deck.title}</Txt>
                      <Txt variant="monoSm" color={C.faint} numberOfLines={1}>
                        {deck.cardCount} CARDS · {deck.topic ? deck.topic.toUpperCase() : "GENERAL"} · @{deck.owner.username}
                      </Txt>
                    </View>
                    {deck.visibility === "private" ? <Chip label="PRIVATE" /> : null}
                  </View>
                  {user && deck.cardCount > 0 ? (
                    <Txt variant="monoSm" color={C.muted} style={{ marginTop: 7 }}>{deck.reviewedCount}/{deck.cardCount} reviewed</Txt>
                  ) : null}
                </Card>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}
