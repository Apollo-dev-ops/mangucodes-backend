import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, EmptyState, ErrorView, LoadingView, Screen, SectionHeader, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

const PR_STATE_TONE: Record<string, "success" | "warning" | "danger"> = { open: "success", merged: "warning", closed: "danger" };

function formatWhen(value: Date | string | null) {
  if (!value) return "";
  return new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export default function DeveloperScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const overview = trpc.developer.overview.useQuery(undefined, { enabled: Boolean(user) });
  const github = trpc.github.status.useQuery(undefined, { enabled: Boolean(user) });
  const [projectId, setProjectId] = useState<number | null>(null);
  const selected = projectId ?? overview.data?.projects[0]?.id ?? null;
  const pullRequests = trpc.developer.pullRequests.useQuery({ projectId: selected ?? 0 }, { enabled: Boolean(selected) });
  const issues = trpc.developer.issues.useQuery({ projectId: selected ?? 0 }, { enabled: Boolean(selected) });
  const deliveries = trpc.developer.deliveries.useQuery({ projectId: selected ?? 0 }, { enabled: Boolean(selected) });
  const activity = trpc.github.repoActivity.useQuery({ projectId: selected ?? 0 }, { enabled: Boolean(selected), retry: false });

  if (!user && typeof window === "undefined") { 
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24, alignItems: "center" }}>
          <Txt variant="heading">Sign in to open the Developer Hub</Txt>
          <Button title="Sign in to continue" onPress={() => router.push("/welcome")} style={{ marginTop: 16 }} />
        </View>
      </Screen>
    );
  }

  const project = overview.data?.projects.find((item) => item.id === selected) ?? null;

  return (
    <Screen responsive={responsive}>
      <BackBar right={<Chip label="DEVELOPER HUB" tone="lime" />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 44 }} showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.cobalt} style={{ marginTop: 8 }}>GITHUB WORKSPACE</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Developer Hub.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6, maxWidth: 380 }}>
          Pull requests and issues arrive through a signed GitHub webhook. Every new issue or pull request becomes a card on the project board.
        </Txt>

        <Card style={{ marginTop: 14, backgroundColor: C.cobaltSoft, borderColor: C.cobaltSoft }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Feather name="github" size={16} color={C.cobalt} />
            <Txt variant="bodyBold">GitHub account</Txt>
            <View style={{ flex: 1 }} />
            <Chip label={github.data?.connected ? "CONNECTED" : "NOT CONNECTED"} tone={github.data?.connected ? "success" : "default"} />
          </View>
          <Txt variant="caption" color={C.inkSoft} style={{ marginTop: 6 }}>
            {github.data?.connected
              ? `Linked as @${github.data.githubLogin}.`
              : "Connect GitHub in Settings, then link a repository from the project form."}
          </Txt>
          <Txt variant="monoSm" color={C.inkSoft} style={{ marginTop: 6 }}>
            WEBHOOK: {overview.data?.webhook.configured ? "SECRET SET" : "SECRET MISSING"} / POST /api/github/webhook
          </Txt>
          <Button title="Manage connections" variant="outline" small icon="link" onPress={() => router.push("/connected-services")} style={{ marginTop: 10, alignSelf: "flex-start" }} />
        </Card>

        {overview.isLoading ? (
          <LoadingView label="Loading projects" />
        ) : overview.isError ? (
          <ErrorView message={getUserMessage(overview.error)} onRetry={() => overview.refetch()} />
        ) : !overview.data?.projects.length ? (
          <EmptyState
            icon="github"
            title="No GitHub projects yet"
            body="Create a project and link one of your repositories with the secure picker. Then set the webhook secret and add the App webhook."
            action="Open projects"
            onAction={() => router.push("/projects")}
          />
        ) : (
          <>
            <SectionHeader label="PROJECTS" title="Linked repositories" />
            <View style={{ flexDirection: "row", gap: 7, flexWrap: "wrap" }}>
              {overview.data.projects.map((item) => (
                <Chip key={item.id} label={item.repoName ?? item.title} active={selected === item.id} onPress={() => setProjectId(item.id)} />
              ))}
            </View>

            {project ? (
              <>
                <Card style={{ marginTop: 12 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Txt variant="bodyBold" numberOfLines={1}>{project.repoOwner}/{project.repoName}</Txt>
                      <Txt variant="monoSm" color={C.faint}>{project.visibility?.toUpperCase() ?? "UNKNOWN"} / {project.deliveries} DELIVERIES</Txt>
                    </View>
                    <Chip label={`${project.cards} CARDS`} />
                  </View>
                  <Button title="Open Kanban board" variant="lime" icon="trello" onPress={() => router.push(`/project/${project.slug}/kanban`)} style={{ marginTop: 12 }} />
                </Card>

                <SectionHeader label="ACTIVITY" title="Repository" />
                {activity.isLoading ? <LoadingView label="Loading repository activity" /> : activity.isError ? (
                  <Txt variant="caption" color={C.muted}>{getUserMessage(activity.error)}</Txt>
                ) : activity.data ? (
                  <Card style={{ padding: 12, gap: 8 }}>
                    <Txt variant="bodyBold">{activity.data.repository.fullName}</Txt>
                    {activity.data.repository.description ? (
                      <Txt variant="caption" color={C.muted}>{activity.data.repository.description}</Txt>
                    ) : null}
                    <Txt variant="caption" color={C.faint}>
                      {activity.data.repository.visibility.toUpperCase()} / {activity.data.repository.stars} STARS / {activity.data.repository.openIssues} OPEN ISSUES / DEFAULT {activity.data.repository.defaultBranch ?? "?"}
                    </Txt>
                    <Txt variant="caption" color={C.muted}>Recent commits</Txt>
                    {activity.data.commits.length === 0 ? (
                      <Txt variant="caption" color={C.faint}>No commits returned.</Txt>
                    ) : (
                      activity.data.commits.map((commit) => (
                        <View key={commit.sha} style={{ gap: 1 }}>
                          <Txt variant="body" numberOfLines={1}>{commit.message || "(no message)"}</Txt>
                          <Txt variant="monoSm" color={C.faint}>{commit.sha} / {commit.author}{commit.date ? ` / ${formatWhen(commit.date)}` : ""}</Txt>
                        </View>
                      ))
                    )}
                    <Txt variant="caption" color={C.muted}>Branches ({activity.data.branches.length})</Txt>
                    <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                      {activity.data.branches.map((branch) => (
                        <Chip key={branch.name} label={branch.protected ? `${branch.name} (protected)` : branch.name} />
                      ))}
                    </View>
                  </Card>
                ) : null}

                <SectionHeader label="PULL REQUESTS" title="Recent" />
                {pullRequests.isLoading ? <LoadingView label="Loading pull requests" /> : pullRequests.isError ? (
                  <ErrorView message={getUserMessage(pullRequests.error)} onRetry={() => pullRequests.refetch()} />
                ) : !pullRequests.data?.length ? (
                  <Txt variant="caption" color={C.faint}>No pull requests yet. The webhook adds them when GitHub sends an event.</Txt>
                ) : (
                  <View style={{ gap: 7 }}>
                    {pullRequests.data.map((pull) => (
                      <Card key={pull.id} style={{ padding: 12 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                          <Txt variant="monoSm" color={C.faint}>#{pull.number}</Txt>
                          <Txt variant="bodyBold" numberOfLines={1} style={{ flex: 1 }}>{pull.title}</Txt>
                          <Chip label={pull.state.toUpperCase()} tone={PR_STATE_TONE[pull.state] ?? "default"} />
                        </View>
                        <Txt variant="monoSm" color={C.faint} style={{ marginTop: 5 }}>
                          @{pull.author ?? "unknown"} / {pull.headRef ?? "?"} → {pull.baseRef ?? "?"} / {formatWhen(pull.githubUpdatedAt)}
                        </Txt>
                      </Card>
                    ))}
                  </View>
                )}

                <SectionHeader label="ISSUES" title="Recent" />
                {issues.isLoading ? <LoadingView label="Loading issues" /> : issues.isError ? (
                  <ErrorView message={getUserMessage(issues.error)} onRetry={() => issues.refetch()} />
                ) : !issues.data?.length ? (
                  <Txt variant="caption" color={C.faint}>No issues yet.</Txt>
                ) : (
                  <View style={{ gap: 7 }}>
                    {issues.data.map((issue) => (
                      <Card key={issue.id} style={{ padding: 12 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                          <Txt variant="monoSm" color={C.faint}>#{issue.number}</Txt>
                          <Txt variant="bodyBold" numberOfLines={1} style={{ flex: 1 }}>{issue.title}</Txt>
                          <Chip label={issue.state.toUpperCase()} tone={issue.state === "open" ? "success" : "default"} />
                        </View>
                        <Txt variant="monoSm" color={C.faint} style={{ marginTop: 5 }}>
                          @{issue.author ?? "unknown"}{issue.labels ? ` / ${issue.labels}` : ""} / {formatWhen(issue.githubUpdatedAt)}
                        </Txt>
                      </Card>
                    ))}
                  </View>
                )}

                <SectionHeader label="WEBHOOK LOG" title="Recent deliveries" />
                {deliveries.isLoading ? <LoadingView label="Loading deliveries" /> : deliveries.isError ? (
                  <ErrorView message={getUserMessage(deliveries.error)} onRetry={() => deliveries.refetch()} />
                ) : !deliveries.data?.length ? (
                  <Txt variant="caption" color={C.faint}>
                    No deliveries yet. Add a webhook in the GitHub App settings: URL /api/github/webhook, events Pull requests and Issues, and the same secret as GITHUB_WEBHOOK_SECRET.
                  </Txt>
                ) : (
                  <View style={{ gap: 6 }}>
                    {deliveries.data.map((delivery) => (
                      <Card key={delivery.id} style={{ padding: 11 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                          <Txt variant="monoSm" color={C.ink}>{delivery.event}{delivery.action ? `.${delivery.action}` : ""}</Txt>
                          <View style={{ flex: 1 }} />
                          <Chip label={delivery.status.toUpperCase()} tone={delivery.status === "processed" ? "success" : delivery.status === "failed" ? "danger" : "default"} />
                        </View>
                        <Txt variant="monoSm" color={C.faint} style={{ marginTop: 4 }} numberOfLines={2}>
                          {delivery.detail ?? delivery.repoFullName ?? ""} / {formatWhen(delivery.createdAt)}
                        </Txt>
                      </Card>
                    ))}
                  </View>
                )}
              </>
            ) : null}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
