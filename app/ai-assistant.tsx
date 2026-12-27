import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { BackBar, Button, Card, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";

type Msg = { role: "user" | "assistant"; content: string };

export default function AiAssistantScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Msg[]>([]);

  const chat = trpc.ai.chat.useMutation({
    onSuccess: (data) => {
      setMessages((prev) => [...prev, { role: "assistant", content: data.content }]);
    },
  });

  if (!user) {
    return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24, alignItems: "center" }}><Txt variant="heading">Sign in to use the assistant</Txt><Button title="Sign in" onPress={() => router.push("/welcome")} style={{ marginTop: 16 }} /></View></Screen>;
  }

  const send = () => {
    const text = input.trim();
    if (!text) return;
    const next = [...messages, { role: "user" as const, content: text }];
    setMessages(next);
    setInput("");
    chat.mutate({ messages: next.map((m) => ({ role: m.role, content: m.content })) });
  };

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <View style={{ flex: 1, paddingHorizontal: 16, paddingBottom: 16 }}>
        <Txt variant="label" color={C.cobalt}>AI ASSISTANT</Txt>
        <Txt variant="heading" style={{ marginTop: 4 }}>Miko.</Txt>
        <ScrollView style={{ flex: 1, marginTop: 12 }} contentContainerStyle={{ gap: 10 }}>
          {messages.length === 0 ? <Card><Txt variant="body" color={C.muted}>Ask anything about code, lessons, or the community.</Txt></Card> : null}
          {messages.map((m, i) => (
            <View key={i} style={{ padding: 10, borderRadius: 10, backgroundColor: m.role === "user" ? C.accentSurface : C.surface, borderWidth: 1, borderColor: C.line }}>
              <Txt variant="caption" color={C.muted}>{m.role}</Txt>
              <Txt variant="body" color={C.ink} style={{ marginTop: 4 }}>{m.content}</Txt>
            </View>
          ))}
          {chat.isPending ? <LoadingView label="Thinking" /> : null}
          {chat.isError ? <ErrorView message={chat.error.message} /> : null}
        </ScrollView>
        <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="Ask a question"
            placeholderTextColor={C.faint}
            style={{ flex: 1, borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: C.ink, backgroundColor: C.white }}
            multiline
          />
          <Button title="Send" small onPress={send} loading={chat.isPending} />
        </View>
      </View>
    </Screen>
  );
}
