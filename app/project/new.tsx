import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { startTransition, useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Switch, View } from "react-native";

import { BackBar, Button, Chip, Field, Screen, Txt } from "@/components/kit";
import { PROJECT_STATUS, RADIUS } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";

type RepositoryScope = "personal" | "organization";
type SelectedGithubRepository = {
  scope: RepositoryScope;
  installationId: string;
  repositoryId: string;
  fullName: string;
  visibility: "public" | "private" | "internal";
  description: string | null;
  language: string | null;
  htmlUrl: string;
};

export default function ProjectFormScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const styles = createStyles(C);
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const communities = trpc.community.communities.useQuery();
  const editingId = id ? Number(id) : null;
  const mine = trpc.projects.mine.useQuery(undefined, { enabled: Boolean(user) && Boolean(editingId) });
  const githubStatus = trpc.github.status.useQuery(undefined, { enabled: Boolean(user) });
  const [githubScope, setGithubScope] = useState<RepositoryScope>("personal");
  const [repositoryPage, setRepositoryPage] = useState(1);
  const [repositoryPickerOpen, setRepositoryPickerOpen] = useState(false);
  const [selectedGithubRepository, setSelectedGithubRepository] = useState<SelectedGithubRepository | null>(null);
  const githubRepositories = trpc.github.repositories.useQuery(
    { scope: githubScope, page: repositoryPage },
    { enabled: Boolean(user) && Boolean(githubStatus.data?.connected) && repositoryPickerOpen },
  );
  const existing = mine.data?.find((project) => project.id === editingId);

  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [techStack, setTechStack] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [demoUrl, setDemoUrl] = useState("");
  const [status, setStatus] = useState<"idea" | "recruiting" | "in_progress" | "paused" | "completed">("idea");
  const [openToCollab, setOpenToCollab] = useState(true);
  const [communityId, setCommunityId] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!existing) return;
    startTransition(() => {
    setTitle(existing.title);
    setSummary(existing.summary);
    setDescription(existing.description ?? "");
    setTechStack(existing.techStack ?? "");
    setRepoUrl(existing.repoUrl ?? "");
    setSelectedGithubRepository(existing.githubRepoId && existing.githubRepoSource && existing.githubInstallationId && existing.githubRepoOwner && existing.githubRepoName
      ? {
        scope: existing.githubRepoSource,
        installationId: existing.githubInstallationId,
        repositoryId: existing.githubRepoId,
        fullName: `${existing.githubRepoOwner}/${existing.githubRepoName}`,
        visibility: existing.githubRepoVisibility ?? "public",
        description: existing.githubRepoDescription,
        language: existing.githubRepoLanguage,
        htmlUrl: existing.githubRepoHtmlUrl ?? existing.repoUrl ?? "",
      }
      : null);
    setDemoUrl(existing.demoUrl ?? "");
    setStatus(existing.status);
    setOpenToCollab(existing.openToCollab);
    setCommunityId(existing.communityId ?? undefined);
    });
  }, [existing]);

  const create = trpc.projects.create.useMutation();
  const update = trpc.projects.update.useMutation();

  const save = async () => {
    setError(null);
    if (title.trim().length < 3) return setError("Give your project a title.");
    if (summary.trim().length < 10) return setError("Write a short summary (at least 10 characters).");
    if (repoUrl && !/^https?:\/\//.test(repoUrl)) return setError("Repository links should start with https://");
    if (demoUrl && !/^https?:\/\//.test(demoUrl)) return setError("Demo links should start with https://");
    try {
      if (editingId) {
        await update.mutateAsync({
          id: editingId,
          title: title.trim(),
          summary: summary.trim(),
          description: description.trim() || undefined,
          techStack: techStack.trim() || undefined,
          repoUrl: repoUrl.trim() || "",
          githubRepository: selectedGithubRepository
            ? { scope: selectedGithubRepository.scope, installationId: selectedGithubRepository.installationId, repositoryId: selectedGithubRepository.repositoryId }
            : existing?.githubRepoId ? null : undefined,
          demoUrl: demoUrl.trim() || "",
          status,
          openToCollab,
          communityId,
        });
        utils.projects.detail.invalidate();
        utils.projects.list.invalidate();
        router.back();
      } else {
        const result = await create.mutateAsync({
          title: title.trim(),
          summary: summary.trim(),
          description: description.trim() || undefined,
          techStack: techStack.trim() || undefined,
          repoUrl: repoUrl.trim() || "",
          githubRepository: selectedGithubRepository
            ? { scope: selectedGithubRepository.scope, installationId: selectedGithubRepository.installationId, repositoryId: selectedGithubRepository.repositoryId }
            : null,
          demoUrl: demoUrl.trim() || "",
          status,
          openToCollab,
          communityId,
        });
        utils.projects.list.invalidate();
        router.replace(`/project/${result.slug}`);
      }
    } catch (mutationError) {
      setError(getUserMessage(mutationError, "Could not save the project."));
    }
  };

  if (!user) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24, alignItems: "center" }}>
          <Feather name="lock" size={24} color={C.faint} />
          <Txt variant="heading" style={{ marginTop: 10 }}>Sign in to publish a project</Txt>
          <Button title="Sign in to continue" onPress={() => router.push("/welcome")} style={{ marginTop: 16 }} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen responsive={responsive}>
      <BackBar right={<Txt variant="monoSm" color={C.faint}>{editingId ? "EDIT PROJECT" : "NEW PROJECT"}</Txt>} />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <Txt variant="label" color={C.cobalt}>{editingId ? "KEEP IT CURRENT" : "SHOW YOUR WORK"}</Txt>
          <Txt variant="display" style={{ marginTop: 4 }}>{editingId ? "Edit project." : "New project."}</Txt>
          <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>
            Small and finished beats big and imaginary. Add links so people can try it.
          </Txt>

          <View style={{ gap: 16, marginTop: 22 }}>
            <Field label="Title" value={title} onChangeText={setTitle} placeholder="e.g. RoboFarm soil monitor" />
            <Field label="One-line summary" value={summary} onChangeText={setSummary} placeholder="What it does and who it helps" />
            <Field
              label="The build (markdown supported)"
              value={description}
              onChangeText={setDescription}
              placeholder="The problem, your approach, what works, what is next…"
              multiline
            />
            <Field label="Tech stack" value={techStack} onChangeText={setTechStack} placeholder="React Native, ESP32, Python" hint="Comma-separated" />
            <View style={{ gap: 8 }}>
              <Txt variant="label" color={C.muted}>GITHUB REPOSITORY</Txt>
              {selectedGithubRepository ? (
                <View style={{ padding: 12, borderWidth: 1, borderColor: C.lineDark, borderRadius: RADIUS.md, backgroundColor: C.cream }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Feather name="github" size={16} color={C.ink} />
                    <Txt variant="bodyBold" style={{ flex: 1 }}>{selectedGithubRepository.fullName}</Txt>
                    <Chip label={selectedGithubRepository.visibility.toUpperCase()} tone={selectedGithubRepository.visibility === "public" ? "success" : "default"} />
                  </View>
                  {selectedGithubRepository.language ? <Txt variant="caption" color={C.muted} style={{ marginTop: 5 }}>{selectedGithubRepository.language}</Txt> : null}
                  {selectedGithubRepository.description ? <Txt variant="caption" color={C.muted} style={{ marginTop: 5 }}>{selectedGithubRepository.description}</Txt> : null}
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => { setSelectedGithubRepository(null); setRepoUrl(""); }}
                    style={{ alignSelf: "flex-start", paddingVertical: 8, marginTop: 4 }}
                  >
                    <Txt variant="label" color={C.red}>REMOVE REPOSITORY</Txt>
                  </Pressable>
                </View>
              ) : null}

              {!githubStatus.data?.connected ? (
                <View style={{ gap: 7 }}>
                  <Txt variant="caption" color={C.muted}>
                    Connect GitHub in Settings to select a repository and verify its visibility. Do not paste private GitHub URLs here.
                  </Txt>
                  <Button title="Connect GitHub in Settings" variant="outline" icon="github" onPress={() => router.push("/settings")} />
                </View>
              ) : (
                <>
                  <Button
                    title={repositoryPickerOpen ? "Close repository browser" : "Browse repositories you can access"}
                    variant="outline"
                    icon="search"
                    onPress={() => setRepositoryPickerOpen((open) => !open)}
                  />
                  {repositoryPickerOpen ? (
                    <View style={{ gap: 10, padding: 12, borderWidth: 1, borderColor: C.line, borderRadius: RADIUS.md, backgroundColor: C.cream }}>
                      <View style={{ flexDirection: "row", gap: 8 }}>
                        <Chip label="PERSONAL" active={githubScope === "personal"} onPress={() => { setGithubScope("personal"); setRepositoryPage(1); }} />
                        <Chip label="MANG-U-CODES" active={githubScope === "organization"} onPress={() => { setGithubScope("organization"); setRepositoryPage(1); }} />
                      </View>

                      {githubRepositories.isLoading ? <Txt variant="caption" color={C.muted}>Loading repositories from GitHub…</Txt> : null}
                      {githubRepositories.isError ? <Txt variant="caption" color={C.red}>{getUserMessage(githubRepositories.error)}</Txt> : null}

                      {githubRepositories.data?.installationRequired ? (
                        <View style={{ gap: 7 }}>
                          <Txt variant="caption" color={C.muted}>
                            {githubScope === "organization"
                              ? "Only public organization links are shown until an organization administrator installs the App. Install status is verified by GitHub; it does not grant ManguCodes users access they do not already have."
                              : "Install the ManguCodes GitHub App on your personal account to select repositories."}
                          </Txt>
                          <Button title="Manage GitHub App installation" variant="outline" icon="settings" onPress={() => router.push("/settings")} />
                        </View>
                      ) : null}

                      {githubRepositories.data?.items.map((repository) => {
                        const canSelect = Boolean(repository.installationId) && repository.permission !== "none";
                        return (
                          <Pressable
                            key={`${repository.source}-${repository.id}`}
                            accessibilityRole="button"
                            accessibilityState={{ disabled: !canSelect }}
                            onPress={() => {
                              if (!canSelect) return;
                              setSelectedGithubRepository({
                                scope: repository.source,
                                installationId: repository.installationId,
                                repositoryId: repository.id,
                                fullName: repository.fullName,
                                visibility: repository.visibility,
                                description: repository.description,
                                language: repository.language,
                                htmlUrl: repository.htmlUrl,
                              });
                              setRepoUrl(repository.htmlUrl);
                              setRepositoryPickerOpen(false);
                            }}
                            style={({ pressed }) => ({ padding: 10, borderWidth: 1, borderColor: C.line, borderRadius: 9, opacity: pressed ? 0.78 : canSelect ? 1 : 0.55 })}
                          >
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                              <Txt variant="bodyBold" style={{ flex: 1 }}>{repository.fullName}</Txt>
                              <Chip label={repository.visibility.toUpperCase()} tone={repository.visibility === "public" ? "success" : "default"} />
                            </View>
                            {repository.description ? <Txt variant="caption" color={C.muted} style={{ marginTop: 4 }}>{repository.description}</Txt> : null}
                            <Txt variant="monoSm" color={C.faint} style={{ marginTop: 4 }}>
                              {[repository.language, `GitHub permission: ${repository.permission}`, !canSelect ? "Install to associate" : ""].filter(Boolean).join(" · ")}
                            </Txt>
                          </Pressable>
                        );
                      })}

                      {githubRepositories.data && githubRepositories.data.items.length === 0 && !githubRepositories.isLoading ? (
                        <Txt variant="caption" color={C.muted}>No repositories are available through this installation yet.</Txt>
                      ) : null}

                      {githubRepositories.data && githubRepositories.data.hasMore ? (
                        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                          <Button title="Previous" variant="outline" small disabled={repositoryPage <= 1} onPress={() => setRepositoryPage((page) => Math.max(1, page - 1))} />
                          <Txt variant="monoSm" color={C.muted}>PAGE {repositoryPage}</Txt>
                          <Button title="Next" variant="outline" small onPress={() => setRepositoryPage((page) => Math.min(20, page + 1))} disabled={repositoryPage >= 20} />
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </>
              )}
            </View>
            <Field
              label="Other repository URL (optional)"
              value={repoUrl}
              onChangeText={(value) => { setRepoUrl(value); if (selectedGithubRepository) setSelectedGithubRepository(null); }}
              placeholder="https://gitlab.com/owner/repository"
              autoCapitalize="none"
              keyboardType="url"
              hint="GitHub repositories must be selected above so access and visibility can be verified."
            />
            <Field label="Demo URL" value={demoUrl} onChangeText={setDemoUrl} placeholder="https://…" autoCapitalize="none" keyboardType="url" />
          </View>

          <Txt variant="label" color={C.muted} style={{ marginTop: 20 }}>STATUS</Txt>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 8 }}>
            {Object.entries(PROJECT_STATUS).map(([value, label]) => (
              <Chip key={value} label={label} active={status === value} onPress={() => setStatus(value as typeof status)} />
            ))}
          </View>

          <Txt variant="label" color={C.muted} style={{ marginTop: 20 }}>SPACE</Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, paddingVertical: 8, paddingRight: 20 }}>
            <Chip label="General" active={communityId === undefined} onPress={() => setCommunityId(undefined)} />
            {(communities.data ?? []).map((community: any) => (
              <Chip key={community.id} label={`${community.icon} ${community.name}`} active={communityId === community.id} onPress={() => setCommunityId(community.id)} />
            ))}
          </ScrollView>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyBold">Open to collaborators</Txt>
              <Txt variant="caption" color={C.muted}>Members can offer to help with design, code or testing.</Txt>
            </View>
            <Switch
              value={openToCollab}
              onValueChange={setOpenToCollab}
              trackColor={{ true: C.lime, false: C.line }}
              thumbColor={C.ink}
            />
          </View>

          {error ? (
            <View style={{ marginTop: 14, backgroundColor: C.redSoft, borderRadius: RADIUS.md, padding: 12 }}>
              <Txt variant="caption" color={C.red}>{error}</Txt>
            </View>
          ) : null}

          <Button
            title={editingId ? "Save changes" : "Publish project"}
            variant="lime"
            icon="send"
            onPress={save}
            loading={create.isPending || update.isPending}
            style={{ marginTop: 22 }}
          />
          <Txt variant="monoSm" color={C.faint} center style={{ marginTop: 10 }}>
            PUBLISHED PROJECTS EARN 100 XP
          </Txt>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const createStyles = (C: ReturnType<typeof useDesignColors>) => ({
  switchRow: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 12,
    marginTop: 20,
    padding: 14,
    backgroundColor: C.cream,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: RADIUS.md,
  },
});
