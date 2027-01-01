import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { Avatar, BackBar, Button, Card, Chip, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { PROJECT_STATUS } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { timeAgo } from "@/lib/format";
import { trpc } from "@/lib/trpc";

const FILTERS = [
  { value: "all", label: "All" },
  { value: "recruiting", label: "Recruiting" },
  { value: "in_progress", label: "In progress" },
  { value: "completed", label: "Shipped" },
  { value: "idea", label: "Ideas" },
];

export default function ProjectsScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const styles = createStyles(C);
  const router = useRouter();
  const { user } = useAuth();
  const [status, setStatus] = useState("all");
  const query = trpc.projects.list.useQuery({ status });

  return (
    <Screen responsive={responsive}>
      <BackBar right={user ? <Pressable accessibilityRole="button" accessibilityLabel="Start a project" onPress={() => router.push("/project/new")} style={styles.add}><Feather name="plus" size={16} color={C.onAccent} /></Pressable> : undefined} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }} showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.primary}>BUILD LOG</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Projects.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6, maxWidth: 340 }}>
          What members are making: robots, study tools, payment demos and the occasional beautiful experiment.
        </Txt>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, paddingVertical: 16, paddingRight: 20 }}>
          {FILTERS.map((filter) => (
            <Chip key={filter.value} label={filter.label} active={status === filter.value} onPress={() => setStatus(filter.value)} />
          ))}
        </ScrollView>

        {query.isLoading ? (
          <LoadingView />
        ) : query.isError ? (
          <ErrorView message={getUserMessage(query.error)} onRetry={() => query.refetch()} />
        ) : (
          <View style={{ gap: 12 }}>
            {(query.data ?? []).map(({ project, owner, community }: any) => (
              <Pressable key={project.id} onPress={() => router.push(`/project/${project.slug}`)}>
                <Card style={{ padding: 16 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <Avatar avatar={owner.avatar} size={26} />
                      <Txt variant="monoSm" color={C.muted}>{owner.displayName}</Txt>
                    </View>
                    <Chip label={PROJECT_STATUS[project.status] ?? project.status} tone={project.status === "completed" ? "success" : project.status === "recruiting" ? "primary" : "default"} />
                  </View>

                  <Txt variant="heading" style={{ marginTop: 10 }}>{project.title}</Txt>
                  {community?.slug ? <Txt variant="monoSm" color={C.primary} style={{ marginTop: 4 }}>{community.icon} {community.name}</Txt> : null}
                  <Txt variant="caption" color={C.muted} numberOfLines={2} style={{ marginTop: 5, lineHeight: 18 }}>{project.summary}</Txt>
                  {project.techStack ? (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
                      {project.techStack.split(",").slice(0, 4).map((tech: string) => (
                        <View key={tech} style={styles.tech}>
                          <Txt variant="monoSm" color={C.ink}>{tech.trim()}</Txt>
                        </View>
                      ))}
                    </View>
                  ) : null}
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 }}>
                    <Txt variant="monoSm" color={C.faint}>{project.openToCollab ? "OPEN TO COLLAB" : "TEAM FULL"} · {timeAgo(project.createdAt).toUpperCase()}</Txt>
                    <Feather name="arrow-up-right" size={15} color={C.ink} />
                  </View>
                </Card>
              </Pressable>
            ))}
          </View>
        )}

        {!user ? (
          <Card style={{ marginTop: 16, backgroundColor: C.accentSurface, borderColor: C.accentSurface }}>
            <Txt variant="bodyBold">Have something to show?</Txt>
            <Txt variant="caption" color={C.inkSoft} style={{ marginTop: 4 }}>Sign in to publish a project, find collaborators and get feedback from mentors.</Txt>
            <Button title="Join ManguCodes" variant="outline" small onPress={() => router.push("/welcome")} style={{ marginTop: 10, alignSelf: "flex-start" }} />
          </Card>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const createStyles = (C: ReturnType<typeof useDesignColors>) => ({
  add: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.primary, borderWidth: 1, borderColor: C.ink, alignItems: "center" as const, justifyContent: "center" as const },
  tech: { backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3 },
});
