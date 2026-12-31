import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, ErrorView, LoadingView, Screen, Segmented, Txt } from "@/components/kit";

import { useAuth } from "@/hooks/use-auth";
import { timeAgo } from "@/lib/format";
import { languageLabel } from "@/lib/starters";
import { trpc } from "@/lib/trpc";

const STATUS: Record<string, { label: string; tone: "success" | "danger" | "warning" }> = {
  reviewed: { label: "REVIEWED", tone: "success" },
  needs_revision: { label: "NEEDS REVISION", tone: "danger" },
  pending_review: { label: "PENDING", tone: "warning" },
};

export default function SubmissionsScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const [filter, setFilter] = useState("all");
  const query = trpc.practice.submissions.useQuery(undefined, { enabled: Boolean(user) });

  const rows = (query.data ?? []).filter((submission) => filter === "all" || submission.status === filter);
  const solved = (query.data ?? []).filter((submission) => submission.status === "reviewed").length;

  if (!user && typeof window === "undefined") { 
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24, alignItems: "center" }}>
          <Feather name="terminal" size={24} color={C.faint} />
          <Txt variant="heading" style={{ marginTop: 10 }}>Sign in to see your submissions</Txt>
          <Button title="Sign in to continue" onPress={() => router.push("/welcome")} style={{ marginTop: 16 }} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen responsive={responsive}>
      <BackBar right={<Txt variant="monoSm" color={C.faint}>{solved} SOLVED</Txt>} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 30 }} showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.cobalt}>YOUR CODE</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Submissions.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>
          Every attempt is saved. Read the judge feedback, fix one thing, try again.
        </Txt>

        <View style={{ marginTop: 16 }}>
          <Segmented
            options={[
              { value: "all", label: "All" },
              { value: "reviewed", label: "Accepted" },
              { value: "needs_revision", label: "Revise" },
            ]}
            value={filter}
            onChange={setFilter}
          />
        </View>

        {query.isLoading ? (
          <LoadingView />
        ) : query.isError ? (
          <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} />
        ) : rows.length ? (
          <View style={{ gap: 9, marginTop: 16 }}>
            {rows.map((submission) => {
              const meta = STATUS[submission.status] ?? STATUS.pending_review;
              return (
                <View key={submission.id}>
                  <Card style={{ padding: 13 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                      <Chip label={meta.label} tone={meta.tone} />
                      <Txt variant="monoSm" color={C.faint}>{timeAgo(submission.createdAt).toUpperCase()}</Txt>
                    </View>
                    <Txt variant="bodyBold" style={{ marginTop: 8 }}>{submission.problemTitle}</Txt>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 4 }}>
                      <Txt variant="monoSm" color={C.muted}>{languageLabel(submission.language)}</Txt>
                      <Txt variant="monoSm" color={C.faint}>·</Txt>
                      <Txt variant="monoSm" color={C.muted}>{submission.passed ?? 0}/{submission.total ?? 0} tests</Txt>
                      <Txt variant="monoSm" color={C.faint}>·</Txt>
                      <Txt variant="monoSm" color={C.muted}>score {submission.score ?? 0}</Txt>
                    </View>
                    {submission.feedback ? (
                      <Txt variant="caption" color={C.inkSoft} style={{ marginTop: 7, lineHeight: 18 }} numberOfLines={3}>{submission.feedback}</Txt>
                    ) : null}
                    <View style={{ flexDirection: "row", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                      <Button
                        title="Result and appeal"
                        small
                        accessibilityLabel={`Open result and appeal for ${submission.problemTitle}`}
                        onPress={() => router.push(`/evaluation/${submission.id}`)}
                      />
                      <Button
                        title="Open problem"
                        small
                        variant="ghost"
                        onPress={() => router.push(`/problem/${submission.problemSlug}`)}
                      />
                    </View>
                  </Card>
                </View>
              );
            })}
          </View>
        ) : (
          <View style={{ alignItems: "center", padding: 34 }}>
            <Feather name="terminal" size={24} color={C.faint} />
            <Txt variant="heading" style={{ marginTop: 10 }}>No submissions yet.</Txt>
            <Txt variant="body" color={C.muted} center style={{ marginTop: 6 }}>Solve a problem and your history will build up here.</Txt>
            <Button title="Browse problems" variant="outline" small onPress={() => router.push("/(tabs)/practice")} style={{ marginTop: 12 }} />
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}
