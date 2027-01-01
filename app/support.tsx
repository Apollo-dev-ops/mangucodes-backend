import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Linking, Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, ErrorView, Field, LoadingView, Screen, Txt } from "@/components/kit";

import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/components/toast-provider";
import { timeAgo } from "@/lib/format";
import { trpc } from "@/lib/trpc";

const CATEGORIES = [
  { value: "account", label: "Account" },
  { value: "learning", label: "Learning" },
  { value: "technical", label: "Technical" },
  { value: "community", label: "Community" },
  { value: "other", label: "Other" },
] as const;

const STATUS_TONE: Record<string, "success" | "warning" | "danger" | "default"> = {
  open: "warning",
  in_progress: "danger",
  resolved: "success",
  closed: "default",
};

export default function SupportScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const styles = createStyles(C);
  const router = useRouter();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const toast = useToast();
  const resources = trpc.support.resources.useQuery();
  const tickets = trpc.support.tickets.useQuery(undefined, { enabled: Boolean(user) });
  const [showForm, setShowForm] = useState(false);
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]["value"]>("technical");
  const [priority, setPriority] = useState<"low" | "medium" | "high">("medium");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const create = trpc.support.createTicket.useMutation();

  const submit = async () => {
    setError(null);
    if (subject.trim().length < 4) return setError("Add a short subject.");
    if (description.trim().length < 10) return setError("Describe what happened (at least 10 characters).");
    try {
      await create.mutateAsync({ subject: subject.trim(), category, priority, description: description.trim() });
      setSubject("");
      setDescription("");
      setShowForm(false);
      utils.support.tickets.invalidate();
      utils.notifications.list.invalidate();
      toast.show("Ticket created", "success");
    } catch {
      // Mutation failure is surfaced by the global error toast.
    }
  };

  const grouped = (resources.data ?? []).reduce<Record<string, typeof resources.data>>((acc, resource) => {
    const key = resource.category;
    acc[key] = [...(acc[key] ?? []), resource];
    return acc;
  }, {});

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }} showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.primary}>HELP DESK</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Support.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6, maxWidth: 340 }}>
          Stuck on a lesson, a login or a broken build? Ask here and a mentor will pick it up.
        </Txt>

        <Card tone="accent" style={{ marginTop: 18, borderColor: C.ink }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
            <Feather name="users" size={17} color={C.ink} />
            <Txt variant="bodyBold" style={{ flex: 1 }}>Fastest help: Friday lab</Txt>
          </View>
          <Txt variant="caption" color={C.inkSoft} style={{ marginTop: 5, lineHeight: 18 }}>
            Bring your laptop and your error message to the computer lab after classes. Mentors are on duty every Friday.
          </Txt>
        </Card>

        {user ? (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 24 }}>
              <Txt variant="heading">Your tickets</Txt>
              <Pressable onPress={() => setShowForm(!showForm)}>
                <Txt variant="label" color={C.primary}>{showForm ? "CLOSE FORM" : "+ NEW TICKET"}</Txt>
              </Pressable>
            </View>

            {showForm ? (
              <Card style={{ marginTop: 10 }}>
                <View style={{ gap: 13 }}>
                  <Field label="Subject" value={subject} onChangeText={setSubject} placeholder="e.g. Judge times out on my Python solution" />
                  <View>
                    <Txt variant="label" color={C.muted}>CATEGORY</Txt>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 7 }}>
                      {CATEGORIES.map((item) => (
                        <Chip key={item.value} label={item.label} active={category === item.value} onPress={() => setCategory(item.value)} />
                      ))}
                    </View>
                  </View>
                  <View>
                    <Txt variant="label" color={C.muted}>PRIORITY</Txt>
                    <View style={{ flexDirection: "row", gap: 6, marginTop: 7 }}>
                      <Chip label="Low" active={priority === "low"} onPress={() => setPriority("low")} />
                      <Chip label="Medium" active={priority === "medium"} onPress={() => setPriority("medium")} tone="warning" />
                      <Chip label="High" active={priority === "high"} onPress={() => setPriority("high")} tone="danger" />
                    </View>
                  </View>
                  <Field label="What happened?" value={description} onChangeText={setDescription} placeholder="What you tried, what you expected, what you saw." multiline style={{ height: 120 }} />
                  {error ? <Txt variant="caption" color={C.red}>{error}</Txt> : null}
                  <Button title="Send to the mentors" icon="send" onPress={submit} loading={create.isPending} />
                </View>
              </Card>
            ) : null}

            {tickets.isLoading ? (
              <View style={{ marginTop: 12 }}><LoadingView label="Loading tickets" /></View>
            ) : tickets.isError ? (
              <ErrorView message={getUserMessage(tickets.error)} onRetry={() => tickets.refetch()} />
            ) : tickets.data?.length ? (
              <View style={{ gap: 8, marginTop: 12 }}>
                {tickets.data.map((ticket) => (
                  <Card key={ticket.id} style={{ padding: 13 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                      <Chip label={ticket.status.replace("_", " ").toUpperCase()} tone={STATUS_TONE[ticket.status] ?? "default"} />
                      <Txt variant="monoSm" color={C.faint}>{timeAgo(ticket.createdAt).toUpperCase()}</Txt>
                    </View>
                    <Txt variant="bodyBold" style={{ marginTop: 7 }}>{ticket.subject}</Txt>
                    <Txt variant="caption" color={C.muted} style={{ marginTop: 3 }}>
                      {ticket.category.toUpperCase()} · {ticket.priority.toUpperCase()} PRIORITY
                    </Txt>
                    {ticket.resolutionNote ? (
                      <View style={{ marginTop: 8, backgroundColor: C.greenSoft, borderRadius: 8, padding: 9 }}>
                        <Txt variant="caption" color={C.green}>{ticket.resolutionNote}</Txt>
                      </View>
                    ) : null}
                  </Card>
                ))}
              </View>
            ) : (
              <Txt variant="caption" color={C.faint} style={{ marginTop: 10 }}>No tickets yet. That is a good sign.</Txt>
            )}
          </>
        ) : (
          <Card style={{ marginTop: 18 }}>
            <Txt variant="bodyBold">Sign in to raise a ticket</Txt>
            <Txt variant="caption" color={C.muted} style={{ marginTop: 4 }}>You can still browse the club resource shelf below.</Txt>
            <Button title="Sign in to continue" small variant="outline" onPress={() => router.push("/welcome")} style={{ marginTop: 10, alignSelf: "flex-start" }} />
          </Card>
        )}

        <Txt variant="label" color={C.primary} style={{ marginTop: 28 }}>THE RESOURCE SHELF</Txt>
        <Txt variant="heading" style={{ marginTop: 3 }}>Guides, tools and links</Txt>

        {resources.isLoading ? (
          <LoadingView />
        ) : resources.isError ? (
          <ErrorView message={getUserMessage(resources.error)} onRetry={() => resources.refetch()} />
        ) : (
          Object.entries(grouped).map(([group, items]) => (
            <View key={group} style={{ marginTop: 16 }}>
              <Txt variant="monoSm" color={C.faint}>{group.toUpperCase()}</Txt>
              <View style={{ gap: 7, marginTop: 7 }}>
                {(items ?? []).map((resource) => (
                  <Pressable key={resource.id} onPress={() => Linking.openURL(resource.url).catch(() => {})}>
                    <Card style={{ padding: 12 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                        <View style={styles.resourceIcon}>
                          <Feather name={resource.kind === "video" ? "play" : resource.kind === "tool" ? "tool" : "file-text"} size={14} color={C.primary} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Txt variant="bodyBold">{resource.title}</Txt>
                          {resource.description ? <Txt variant="caption" color={C.muted} numberOfLines={2} style={{ marginTop: 2 }}>{resource.description}</Txt> : null}
                        </View>
                        <Feather name="external-link" size={14} color={C.faint} />
                      </View>
                    </Card>
                  </Pressable>
                ))}
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </Screen>
  );
}

const createStyles = (C: ReturnType<typeof useDesignColors>) => ({
  resourceIcon: { width: 32, height: 32, borderRadius: 9, backgroundColor: C.accentSurface, alignItems: "center" as const, justifyContent: "center" as const },
});
