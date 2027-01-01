import { useDesignColors } from "@/hooks/use-design-colors";
import { getUserMessage } from "@/lib/userError";
import { useResponsive } from "@/hooks/use-responsive";
import React, { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { BackBar, Button, Card, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { CommonsRail } from "@/components/commons-rail";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";

export default function SavedScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const gutter = responsive.horizontalGutter;
  const { user } = useAuth();
  const [name, setName] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [noteText, setNoteText] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const items = trpc.commons.saved.list.useQuery(undefined, { enabled: Boolean(user), retry: false });
  const updateNote = trpc.commons.saved.updateNote.useMutation({ onSuccess: () => { setEditingId(null); items.refetch(); } });
  const collections = trpc.commons.saved.collections.list.useQuery(undefined, { enabled: Boolean(user) });
  const createCollection = trpc.commons.saved.collections.create.useMutation({ onSuccess: () => { setName(""); collections.refetch(); } });
  const toggle = trpc.commons.saved.toggle.useMutation({ onSuccess: () => items.refetch() });
  const setArchived = trpc.commons.saved.setArchived.useMutation({ onSuccess: () => items.refetch() });

  if (!user) return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24, alignItems: "center" }}><Txt variant="heading">Sign in to view saved items</Txt></View></Screen>;
  if (items.isLoading) return <Screen responsive={responsive}><BackBar /><LoadingView label="Loading saved items" /></Screen>;
  if (items.isError) return <Screen responsive={responsive}><BackBar /><ErrorView message={getUserMessage(items.error)} onRetry={() => items.refetch()} /></Screen>;

  const body = (
    <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 36 }}>
      <Txt variant="label" color={C.primary}>COMMONS</Txt>
      <Txt variant="display" style={{ marginTop: 4 }}>Saved.</Txt>
      <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>Messages, threads and resources you kept.</Txt>
      <Pressable onPress={() => setShowArchived((v) => !v)} style={{ marginTop: 8, alignSelf: "flex-start" }}><Txt variant="caption" color={C.primary}>{showArchived ? "Hide archived" : "Show archived"}</Txt></Pressable>

      <Card style={{ marginTop: 16, padding: 14 }}>
        <Txt variant="bodyBold">New collection</Txt>
        <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
          <TextInput value={name} onChangeText={setName} placeholder="Collection name" placeholderTextColor={C.faint} style={{ flex: 1, borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: C.white }} />
          <Button title="Create" small onPress={() => { if (name.trim()) createCollection.mutate({ name: name.trim() }); }} loading={createCollection.isPending} />
        </View>
      </Card>

      {(collections.data ?? []).length ? (
        <View style={{ marginTop: 12, gap: 6 }}>
          <Txt variant="label" color={C.primary}>COLLECTIONS</Txt>
          {(collections.data ?? []).map((c) => <Card key={c.id} style={{ padding: 10 }}><Txt variant="bodyBold">{c.name}</Txt></Card>)}
        </View>
      ) : null}

      <View style={{ gap: 10, marginTop: 16 }}>
        {(items.data ?? []).filter((it: any) => showArchived ? true : !it.archived).length === 0 ? <Card><Txt variant="bodyBold">Nothing saved yet.</Txt></Card> : (items.data ?? []).filter((it: any) => showArchived ? true : !it.archived).map((it) => (
          <Card key={it.id} style={{ padding: 12 }}>
            <Txt variant="caption" color={C.muted}>{it.messageId ? `Message #${it.messageId}` : it.resourceId ? `Resource #${it.resourceId}` : "Item"}</Txt>
            {editingId === it.id ? (
              <View style={{ marginTop: 6, gap: 6 }}>
                <TextInput value={noteText} onChangeText={setNoteText} placeholder="Note" placeholderTextColor={C.faint} style={{ borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: C.white }} />
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Button title="Save note" small onPress={() => updateNote.mutate({ id: it.id, note: noteText.trim() || undefined })} loading={updateNote.isPending} />
                  <Pressable onPress={() => setEditingId(null)}><Txt variant="caption" color={C.muted}>Cancel</Txt></Pressable>
                </View>
              </View>
            ) : (
              <>
                {it.note ? <Txt variant="body" style={{ marginTop: 4 }}>{it.note}</Txt> : null}
                <View style={{ flexDirection: "row", gap: 12, marginTop: 8 }}>
                  <Pressable onPress={() => { setEditingId(it.id); setNoteText(it.note ?? ""); }}><Txt variant="caption" color={C.primary}>Edit note</Txt></Pressable>
                  <Pressable onPress={() => setArchived.mutate({ id: it.id, archived: !Boolean((it as any).archived) })}><Txt variant="caption" color={C.muted}>{(it as any).archived ? "Unarchive" : "Archive"}</Txt></Pressable>
                  <Pressable onPress={() => toggle.mutate({ id: it.id })}><Txt variant="caption" color={C.red}>Remove</Txt></Pressable>
                </View>
              </>
            )}
          </Card>
        ))}
      </View>
    </ScrollView>
  );

  return (
    <Screen responsive={responsive}>
      <BackBar />
      {responsive.isDesktop ? (
        <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start", paddingHorizontal: 20, paddingTop: 8 }}>
          <View style={{ width: 240 }}><CommonsRail /></View>
          <View style={{ flex: 1, minWidth: 0 }}>{body}</View>
        </View>
      ) : (
        <>
          <View style={{ paddingHorizontal: gutter, paddingTop: 8 }}><CommonsRail /></View>
          {body}
        </>
      )}
    </Screen>
  );
}
