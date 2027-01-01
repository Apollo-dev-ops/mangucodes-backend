import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import { Linking, Pressable, ScrollView, View } from "react-native";

import { Avatar, BackBar, Button, Card, Chip, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { Markdown } from "@/components/markdown";
import { PROJECT_STATUS } from "@/constants/design";
import { timeAgo } from "@/lib/format";
import { trpc } from "@/lib/trpc";

export default function ProjectScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const styles = createStyles(C);
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const query = trpc.projects.detail.useQuery({ slug: slug ?? "" }, { enabled: Boolean(slug) });

  if (query.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView label="Loading project" />
      </Screen>
    );
  }
  if (query.isError || !query.data) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView message={getUserMessage(query.error, "This project could not be found.")} onRetry={() => query.refetch()} />
      </Screen>
    );
  }

  const { project, owner, isOwner } = query.data;

  return (
    <Screen responsive={responsive}>
      <BackBar
        right={
          isOwner ? (
            <Pressable onPress={() => router.push(`/project/new?id=${project.id}`)} style={styles.edit}>
              <Feather name="edit-2" size={14} color={C.ink} />
              <Txt variant="label" color={C.ink}>EDIT</Txt>
            </Pressable>
          ) : undefined
        }
      />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <Chip label={(PROJECT_STATUS[project.status] ?? project.status).toUpperCase()} tone={project.status === "completed" ? "success" : project.status === "recruiting" ? "primary" : "default"} />
        {(query.data as any)?.community?.slug ? <Chip label={`${(query.data as any).community.icon} ${(query.data as any).community.name}`} tone="default" style={{ marginTop: 8 }} /> : null}
        <Txt variant="display" style={{ marginTop: 10 }}>{project.title}</Txt>
        <Txt variant="body" color={C.inkSoft} style={{ marginTop: 8, lineHeight: 23 }}>{project.summary}</Txt>

        <Pressable onPress={() => router.push(`/member/${owner.username}`)} style={{ marginTop: 16 }}>
          <Card style={{ flexDirection: "row", alignItems: "center", gap: 11, padding: 13 }}>
            <Avatar avatar={owner.avatar} size={38} />
            <View style={{ flex: 1 }}>
              <Txt variant="bodyBold">{owner.displayName}</Txt>
              <Txt variant="monoSm" color={C.muted}>@{owner.username} · {owner.skillLevel.toUpperCase()}</Txt>
            </View>
            <Txt variant="monoSm" color={C.faint}>{timeAgo(project.createdAt).toUpperCase()}</Txt>
            <Feather name="chevron-right" size={15} color={C.faint} />
          </Card>
        </Pressable>

        {project.techStack ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 14 }}>
            {project.techStack.split(",").map((tech) => (
              <View key={tech} style={styles.tech}>
                <Txt variant="monoSm" color={C.ink}>{tech.trim()}</Txt>
              </View>
            ))}
          </View>
        ) : null}

        {project.description ? (
          <View style={{ marginTop: 22 }}>
            <Txt variant="label" color={C.primary} style={{ marginBottom: 10 }}>THE BUILD</Txt>
            <Markdown content={project.description} />
          </View>
        ) : null}

        {project.githubRepoId && project.githubRepoOwner && project.githubRepoName ? (
          <Card style={{ marginTop: 20 }}>
            <Txt variant="label" color={C.primary}>VERIFIED GITHUB REPOSITORY</Txt>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 7 }}>
              <Feather name="github" size={16} color={C.ink} />
              <Txt variant="bodyBold" style={{ flex: 1 }}>{project.githubRepoOwner}/{project.githubRepoName}</Txt>
              {project.githubRepoVisibility ? <Chip label={project.githubRepoVisibility.toUpperCase()} tone={project.githubRepoVisibility === "public" ? "success" : "default"} /> : null}
            </View>
            <Txt variant="caption" color={C.muted} style={{ marginTop: 5 }}>
              {project.githubRepoSource === "organization" ? "mang-u-codes organization" : "Personal GitHub account"}
              {project.githubRepoLanguage ? ` · ${project.githubRepoLanguage}` : ""}
            </Txt>
            {project.githubRepoDescription ? <Txt variant="caption" color={C.inkSoft} style={{ marginTop: 5 }}>{project.githubRepoDescription}</Txt> : null}
          </Card>
        ) : null}

        <View style={{ flexDirection: "row", gap: 10, marginTop: 22 }}>
          {project.repoUrl ? (
            <Button title={project.githubRepoId ? "GitHub repository" : "Repository"} variant="outline" icon="github" onPress={() => Linking.openURL(project.repoUrl!).catch(() => {})} style={{ flex: 1 }} />
          ) : null}
          {project.demoUrl ? (
            <Button title="Live demo" icon="external-link" onPress={() => Linking.openURL(project.demoUrl!).catch(() => {})} style={{ flex: 1 }} />
          ) : null}
        </View>

        <Card tone={project.openToCollab ? "accent" : "cream"} style={{ marginTop: 20, borderColor: project.openToCollab ? C.ink : C.line }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
            <Feather name={project.openToCollab ? "users" : "lock"} size={16} color={C.ink} />
            <Txt variant="bodyBold" style={{ flex: 1 }}>
              {project.openToCollab ? "Open to collaborators" : "This team is not recruiting"}
            </Txt>
          </View>
          <Txt variant="caption" color={C.inkSoft} style={{ marginTop: 5, lineHeight: 18 }}>
            {project.openToCollab
              ? "Interested? Reply in The Lab or message the owner at a club meeting."
              : "Follow the build log in The Lab for updates and future openings."}
          </Txt>
          <Button title="Discuss in The Lab" variant="outline" small onPress={() => router.push("/(tabs)/community")} style={{ marginTop: 12, alignSelf: "flex-start" }} />
        </Card>
      </ScrollView>
    </Screen>
  );
}

const createStyles = (C: ReturnType<typeof useDesignColors>) => ({
  edit: { flexDirection: "row" as const, alignItems: "center" as const, gap: 5, borderWidth: 1, borderColor: C.lineDark, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 7, backgroundColor: C.cream },
  tech: { backgroundColor: C.cream, borderWidth: 1, borderColor: C.line, borderRadius: 7, paddingHorizontal: 9, paddingVertical: 4 },
});
