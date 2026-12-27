import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, ErrorView, Field, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

const COLUMNS = [
  { key: "backlog", label: "Backlog" },
  { key: "todo", label: "To do" },
  { key: "in_progress", label: "In progress" },
  { key: "review", label: "Review" },
  { key: "done", label: "Done" },
] as const;

type ColumnKey = (typeof COLUMNS)[number]["key"];

export default function KanbanScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const projectQuery = trpc.projects.detail.useQuery({ slug: slug ?? "" }, { enabled: Boolean(slug) });
  const projectId = projectQuery.data?.project.id ?? null;
  const board = trpc.developer.kanban.useQuery({ projectId: projectId ?? 0 }, { enabled: Boolean(projectId && user) });
  const createCard = trpc.developer.createCard.useMutation({ onSuccess: () => void utils.developer.kanban.invalidate() });
  const moveCard = trpc.developer.moveCard.useMutation({ onSuccess: () => void utils.developer.kanban.invalidate() });
  const deleteCard = trpc.developer.deleteCard.useMutation({ onSuccess: () => void utils.developer.kanban.invalidate() });
  const [title, setTitle] = useState("");
  const [column, setColumn] = useState<ColumnKey>("backlog");
  const [error, setError] = useState<string | null>(null);

  if (!user) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24, alignItems: "center" }}>
          <Txt variant="heading">Sign in to open the board</Txt>
          <Button title="Sign in to continue" onPress={() => router.push("/welcome")} style={{ marginTop: 16 }} />
        </View>
      </Screen>
    );
  }

  if (projectQuery.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView label="Opening board" />
      </Screen>
    );
  }
  if (projectQuery.isError || !projectQuery.data) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(projectQuery.error, "Project not found.")} onRetry={() => projectQuery.refetch()} />
      </Screen>
    );
  }

  const { project } = projectQuery.data;
  const cards = board.data?.cards ?? [];
  const isOwner = board.data?.isOwner ?? false;

  return (
    <Screen responsive={responsive}>
      <BackBar
        right={
          <Pressable accessibilityRole="link" accessibilityLabel="Open project" onPress={() => router.push(`/project/${project.slug}`)} hitSlop={8} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 5 }}>
            <Txt variant="caption">Project</Txt>
            <Feather name="arrow-up-right" size={14} color={C.ink} />
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 44 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.cobalt}>BOARD</Txt>
        <Txt variant="title" style={{ marginTop: 4 }}>{project.title}</Txt>
        <Txt variant="caption" color={C.muted} style={{ marginTop: 5 }}>
          Cards move with the arrows. A merged pull request moves its card to Done. A closed issue does the same.
        </Txt>

        {board.isError ? <ErrorView message={getUserMessage(board.error)} onRetry={() => board.refetch()} /> : null}

        {isOwner ? (
          <Card style={{ marginTop: 14, gap: 9 }}>
            <Field label="New card" value={title} onChangeText={setTitle} placeholder="Write the API contract" />
            <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
              {COLUMNS.map((item) => (
                <Chip key={item.key} label={item.label} active={column === item.key} onPress={() => setColumn(item.key)} />
              ))}
            </View>
            {error ? <Txt variant="caption" color={C.red}>{error}</Txt> : null}
            <Button
              title="Add card"
              icon="plus"
              small
              loading={createCard.isPending}
              onPress={() => {
                setError(null);
                if (title.trim().length < 2) return setError("Write a short card title.");
                createCard.mutate({ projectId: project.id, title: title.trim(), column }, {
                  onSuccess: () => setTitle(""),
                  onError: (mutationError) => setError(getUserMessage(mutationError)),
                });
              }}
            />
          </Card>
        ) : (
          <Txt variant="caption" color={C.faint} style={{ marginTop: 12 }}>
            You can read this board, but only the project owner can change it.
          </Txt>
        )}

        {board.isLoading ? <LoadingView label="Loading cards" /> : null}

        {COLUMNS.map((item) => {
          const columnCards = cards.filter((card) => card.column === item.key);
          return (
            <View key={item.key} style={{ marginTop: 18 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Txt variant="label" color={C.muted}>{item.label.toUpperCase()}</Txt>
                <Chip label={String(columnCards.length)} />
              </View>
              <View style={{ gap: 7, marginTop: 8 }}>
                {columnCards.map((card) => {
                  const index = COLUMNS.findIndex((entry) => entry.key === card.column);
                  const previous = index > 0 ? COLUMNS[index - 1].key : null;
                  const next = index < COLUMNS.length - 1 ? COLUMNS[index + 1].key : null;
                  return (
                    <Card key={card.id} style={{ padding: 12 }}>
                      <Txt variant="bodyBold">{card.title}</Txt>
                      {card.body ? <Txt variant="caption" color={C.muted} style={{ marginTop: 3 }}>{card.body}</Txt> : null}
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginTop: 6, flexWrap: "wrap" }}>
                        {card.issueNumber ? <Chip label={`ISSUE #${card.issueNumber}`} /> : null}
                        {card.prNumber ? <Chip label={`PR #${card.prNumber}`} tone="lime" /> : null}
                      </View>
                      {isOwner ? (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 8 }}>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Move ${card.title} back`}
                            disabled={!previous || moveCard.isPending}
                            onPress={() => previous && moveCard.mutate({ id: card.id, column: previous })}
                            style={{ minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center", opacity: previous ? 1 : 0.3 }}
                          >
                            <Feather name="arrow-left" size={16} color={C.ink} />
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Move ${card.title} forward`}
                            disabled={!next || moveCard.isPending}
                            onPress={() => next && moveCard.mutate({ id: card.id, column: next })}
                            style={{ minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center", opacity: next ? 1 : 0.3 }}
                          >
                            <Feather name="arrow-right" size={16} color={C.ink} />
                          </Pressable>
                          <View style={{ flex: 1 }} />
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Delete ${card.title}`}
                            onPress={() => deleteCard.mutate({ id: card.id })}
                            style={{ minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center" }}
                          >
                            <Feather name="trash-2" size={15} color={C.red} />
                          </Pressable>
                        </View>
                      ) : null}
                    </Card>
                  );
                })}
                {!columnCards.length && !board.isLoading ? <Txt variant="caption" color={C.faint}>Empty.</Txt> : null}
              </View>
            </View>
          );
        })}
      </ScrollView>
    </Screen>
  );
}
