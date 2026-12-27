import React, { useState } from "react";
import { getUserMessage } from "@/lib/userError";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { BackBar, Button, Card, EmptyState, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { CommonsRail } from "@/components/commons-rail";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

const KINDS = ["discussion", "question", "poll", "collaboration"] as const;

export default function DiscussionsScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const gutter = responsive.horizontalGutter;

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState("");
  const [kind, setKind] = useState<typeof KINDS[number]>("discussion");

  const list = trpc.commons.discussions.list.useQuery();
  const create = trpc.commons.discussions.create.useMutation({
    onSuccess: () => { setTitle(""); setBody(""); setPollQuestion(""); setPollOptions(""); setShowForm(false); list.refetch(); },
  });
  const vote = trpc.commons.discussions.vote.useMutation({ onSuccess: () => list.refetch() });

  const inputStyle = { borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: C.surface };

  const bodyEl = (
    <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 36 }}>
      <Txt variant="label" color={C.cobalt}>COMMONS</Txt>
      <Txt variant="display" style={{ marginTop: 4 }}>Discussions.</Txt>
      <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>Questions, polls and collaboration threads.</Txt>

      {user ? (
        <View style={{ marginTop: 12 }}>
          <Button title={showForm ? "Cancel" : "New discussion"} small onPress={() => setShowForm((v) => !v)} />
          {showForm ? (
            <Card style={{ marginTop: 10, padding: 12, gap: 8 }}>
              <TextInput value={title} onChangeText={setTitle} placeholder="Title" placeholderTextColor={C.faint} accessibilityLabel="Discussion title" style={inputStyle} />
              <TextInput value={body} onChangeText={setBody} placeholder="Body" multiline placeholderTextColor={C.faint} accessibilityLabel="Discussion body" style={{ ...inputStyle, minHeight: 60 }} />
              <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                {KINDS.map((k) => (
                  <Pressable key={k} onPress={() => setKind(k)} accessibilityRole="button" accessibilityLabel={`Kind ${k}`} style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: kind === k ? C.cobalt : C.subtle }}>
                    <Txt variant="caption" color={kind === k ? C.onPrimary : C.ink}>{k}</Txt>
                  </Pressable>
                ))}
              </View>
              {kind === "poll" ? (
                <>
                  <TextInput value={pollQuestion} onChangeText={setPollQuestion} placeholder="Poll question" placeholderTextColor={C.faint} accessibilityLabel="Poll question" style={inputStyle} />
                  <TextInput value={pollOptions} onChangeText={setPollOptions} placeholder="Options, one per line" multiline placeholderTextColor={C.faint} accessibilityLabel="Poll options" style={{ ...inputStyle, minHeight: 60 }} />
                </>
              ) : null}
              {create.isError ? <Txt variant="caption" color={C.error}>{getUserMessage(create.error)}</Txt> : null}
              <Button title="Create" loading={create.isPending} disabled={!title.trim() || !body.trim()} onPress={() => {
                if (!title.trim() || !body.trim()) return;
                create.mutate({ title: title.trim(), body: body.trim(), kind, pollQuestion: pollQuestion.trim() || undefined, pollOptions: pollOptions.trim() ? pollOptions.split("\n").map((s) => s.trim()).filter(Boolean) : undefined });
              }} />
            </Card>
          ) : null}
        </View>
      ) : (
        <Card style={{ marginTop: 12, padding: 12 }}>
          <Txt variant="body">Sign in to start a discussion.</Txt>
        </Card>
      )}

      {list.isLoading ? (
        <LoadingView label="Loading discussions" />
      ) : list.isError ? (
        <ErrorView message={getUserMessage(list.error)} onRetry={() => list.refetch()} />
      ) : (list.data ?? []).length === 0 ? (
        <View style={{ marginTop: 16 }}><EmptyState icon="message-circle" title="No discussions yet." body="Start the first question or poll." /></View>
      ) : (
        <View style={{ gap: 10, marginTop: 16 }}>
          {(list.data ?? []).map((d: any) => (
            <Card key={d.id} style={{ padding: 12 }}>
              <Txt variant="bodyBold" numberOfLines={2}>{d.title}</Txt>
              <Txt variant="caption" color={C.muted}>{d.kind} · {new Date(d.createdAt).toLocaleDateString()}</Txt>
              <Txt variant="body" style={{ marginTop: 6 }}>{d.body}</Txt>
              {d.poll ? (
                <View style={{ marginTop: 10, gap: 6 }}>
                  <Txt variant="bodyBold">{d.poll.question}</Txt>
                  {d.poll.options.map((o: any) => {
                    const pct = d.poll.totalVotes ? Math.round((o.votes / d.poll.totalVotes) * 100) : 0;
                    return (
                      <Pressable
                        key={o.id}
                        disabled={!user}
                        onPress={() => user && vote.mutate({ pollId: d.poll.id, optionId: o.id })}
                        accessibilityRole="button"
                        accessibilityLabel={`Vote for ${o.label}`}
                        style={{ padding: 8, borderRadius: 8, backgroundColor: C.subtle }}
                      >
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                          <Txt variant="body" numberOfLines={1} style={{ flex: 1 }}>{o.label}</Txt>
                          <Txt variant="caption" color={C.muted}>{o.votes} ({pct}%)</Txt>
                        </View>
                        <View style={{ height: 4, backgroundColor: C.line, borderRadius: 2, marginTop: 4, overflow: "hidden" }}>
                          <View style={{ height: 4, width: `${pct}%`, backgroundColor: C.cobalt }} />
                        </View>
                      </Pressable>
                    );
                  })}
                  {vote.isError ? <Txt variant="caption" color={C.error}>{getUserMessage(vote.error)}</Txt> : null}
                </View>
              ) : null}
            </Card>
          ))}
        </View>
      )}
    </ScrollView>
  );

  return (
    <Screen responsive={responsive}>
      <BackBar />
      {responsive.isDesktop ? (
        <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start", paddingHorizontal: 20, paddingTop: 8 }}>
          <View style={{ width: 240 }}><CommonsRail /></View>
          <View style={{ flex: 1, minWidth: 0 }}>{bodyEl}</View>
        </View>
      ) : (
        <>
          <View style={{ paddingHorizontal: gutter, paddingTop: 8 }}><CommonsRail /></View>
          {bodyEl}
        </>
      )}
    </Screen>
  );
}
