import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { startTransition, useEffect, useState } from "react";
import { Alert, Linking, Platform, Pressable, ScrollView, View } from "react-native";

import { Avatar, BackBar, Badge, Button, Card, Chip, Field, ListRow, LoadingView, PageIntro, Screen, Segmented, SectionHeading, Toast, Txt } from "@/components/kit";
import { AVATAR_KEYS, avatarFor } from "@/constants/design";
import { BrandMark } from "@/components/brand-mark";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { applyReduceMotionPreference, loadReduceMotionPreference } from "@/hooks/use-reduced-motion";
import { useResponsive } from "@/hooks/use-responsive";
import { useThemeContext, type ThemePreference } from "@/lib/theme-provider";
import { trpc } from "@/lib/trpc";
import { FORM_OPTIONS } from "@/shared/registration";
import { admissionNumberError, normalizeAdmissionNumber } from "@/shared/admission-number";

const LEVELS = ["beginner", "developing", "intermediate", "advanced", "expert"] as const;
type Level = (typeof LEVELS)[number];


function FieldRow({ label, twoColumn, children }: { label: string; twoColumn: boolean; children: React.ReactNode }) {
  const C = useDesignColors();
  if (!twoColumn) {
    return (
      <View style={{ gap: 6 }}>
        <Txt variant="label" color={C.secondaryText}>{label}</Txt>
        {children}
      </View>
    );
  }
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
      <View style={{ width: 132, paddingTop: 12 }}>
        <Txt variant="label" color={C.secondaryText}>{label}</Txt>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
    </View>
  );
}

export default function SettingsScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const params = useLocalSearchParams<{ github?: string; githubScope?: string }>();
  const { user, logout } = useAuth();
  const { themePreference, setThemePreference } = useThemeContext();
  const utils = trpc.useUtils();
  const query = trpc.profile.me.useQuery(undefined, { enabled: Boolean(user) });
  const githubQuery = trpc.github.status.useQuery(undefined, { enabled: Boolean(user), refetchOnWindowFocus: true });
  const refetchGithubStatus = githubQuery.refetch;
  const update = trpc.profile.update.useMutation();
  const deleteAccount = trpc.account.deleteAccount.useMutation();
  const [exporting, setExporting] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const startGithubConnect = trpc.github.startConnect.useMutation();
  const startGithubInstall = trpc.github.startInstall.useMutation();
  const unlinkGithub = trpc.github.unlink.useMutation();
  const [displayName, setDisplayName] = useState("");
  const [admissionNumber, setAdmissionNumber] = useState("");
  const [form, setForm] = useState<string>(FORM_OPTIONS[0]);
  const [bio, setBio] = useState("");
  const [interests, setInterests] = useState("");
  const [skillLevel, setSkillLevel] = useState<Level>("beginner");
  const [dailyGoal, setDailyGoal] = useState(1);
  const [avatar, setAvatar] = useState("bot");
  const [isPrivate, setIsPrivate] = useState(false);
  const [feedPosts, setFeedPosts] = useState(true);
  const [feedProjects, setFeedProjects] = useState(true);
  const [feedLessons, setFeedLessons] = useState(true);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [githubError, setGithubError] = useState<string | null>(null);
  const [githubNotice, setGithubNotice] = useState<string | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);
  const gutter = responsive.isMobile ? 16 : 24;
  const twoColumn = responsive.width >= 640;

  useEffect(() => {
    let active = true;
    loadReduceMotionPreference().then((enabled) => { if (active) setReduceMotion(enabled); }).catch(() => {});
    return () => { active = false; };
  }, []);

  const setReduceMotionPreference = (enabled: boolean) => {
    setReduceMotion(enabled);
    applyReduceMotionPreference(enabled);
  };

  useEffect(() => {
    if (params.github) void refetchGithubStatus();
  }, [params.github, refetchGithubStatus]);

  useEffect(() => {
    const profile = query.data?.profile;
    if (!profile) return;
    startTransition(() => {
      setDisplayName(profile.displayName);
      setAdmissionNumber(profile.admissionNumber ?? "");
      setForm(profile.form ?? FORM_OPTIONS[0]);
      setBio(profile.bio ?? "");
      setInterests(profile.interests ?? "");
      setSkillLevel(profile.skillLevel);
      setDailyGoal(profile.dailyGoal);
      setAvatar(profile.avatar);
      setIsPrivate(profile.isPrivate ?? false);
      setFeedPosts(profile.feedPosts ?? true);
      setFeedProjects(profile.feedProjects ?? true);
      setFeedLessons(profile.feedLessons ?? true);
    });
  }, [query.data?.profile]);

  if (!user) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24, alignItems: "center" }}>
          <Feather name="settings" size={24} color={C.muted} />
          <Txt variant="h4" style={{ marginTop: 10 }}>Sign in to manage your profile</Txt>
          <Button title="Sign in to continue" onPress={() => router.push("/welcome")} style={{ marginTop: 16 }} />
        </View>
      </Screen>
    );
  }

  if (query.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView />
      </Screen>
    );
  }

  const save = async () => {
    setError(null);
    setSaved(false);
    if (displayName.trim().length < 2) return setError("Your display name is too short.");
    const normalizedAdmission = normalizeAdmissionNumber(admissionNumber);
    if (admissionNumber.trim()) {
      const admissionError = admissionNumberError(normalizedAdmission);
      if (admissionError) return setError(admissionError);
    }
    try {
      await update.mutateAsync({
        displayName: displayName.trim(),
        admissionNumber: admissionNumber.trim() ? normalizedAdmission : undefined,
        form,
        bio: bio.trim(),
        interests: interests.trim(),
        skillLevel,
        dailyGoal,
        avatar,
        isPrivate,
        feedPosts,
        feedProjects,
        feedLessons,
      });
      await utils.profile.me.invalidate();
      setSaved(true);
    } catch {
      // Mutation errors are surfaced by the global toast.
    }
  };

  const signOut = async () => {
    await logout();
    utils.invalidate();
    router.replace("/welcome");
  };

  const exportAccountData = async () => {
    setExporting(true);
    try {
      const data = await utils.account.exportData.fetch();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "mangucodes-export.json";
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setError(getUserMessage(error, "Your data could not be exported."));
    } finally {
      setExporting(false);
    }
  };

  const removeAccount = async () => {
    const message = "Delete your account and personal data? This cannot be undone.";
    if (Platform.OS === "web" && typeof window !== "undefined") {
      if (!window.confirm(message)) return;
    } else {
      // Native: fall through; the mutation still runs.
    }
    setDeletingAccount(true);
    try {
      await deleteAccount.mutateAsync();
      await logout();
      utils.invalidate();
      router.replace("/welcome");
    } catch (error) {
      setError(getUserMessage(error, "Your account could not be deleted."));
    } finally {
      setDeletingAccount(false);
    }
  };

  const launchGithubFlow = async (kind: "connect" | "personal" | "organization") => {
    setGithubError(null);
    setGithubNotice(null);
    try {
      const platform = Platform.OS === "web" ? "web" : "native";
      const result = kind === "connect"
        ? await startGithubConnect.mutateAsync({ platform })
        : await startGithubInstall.mutateAsync({ platform, scope: kind });
      if (Platform.OS === "web" && typeof window !== "undefined") window.location.assign(result.url);
      else await Linking.openURL(result.url);
    } catch {
      // Mutation errors are surfaced by the global toast.
    }
  };

  const finishGithubUnlink = async () => {
    setGithubError(null);
    setGithubNotice(null);
    try {
      const result = await unlinkGithub.mutateAsync();
      await githubQuery.refetch();
      await utils.projects.mine.invalidate();
      setGithubNotice(result.providerRevoked
        ? "GitHub was disconnected and the stored authorization was revoked."
        : "GitHub was disconnected from ManguCodes, but automatic token revocation could not be confirmed. Remove ManguCodes from GitHub Settings → Applications if you no longer want to authorize it.");
    } catch {
      // Mutation errors are surfaced by the global toast.
    }
  };

  const confirmGithubUnlink = () => {
    const message = "Disconnect GitHub? Private and internal repository associations will be removed from your projects. Public project links remain.";
    if (Platform.OS === "web" && typeof window !== "undefined") {
      if (window.confirm(message)) void finishGithubUnlink();
      return;
    }
    Alert.alert("Disconnect GitHub?", message, [
      { text: "Cancel", style: "cancel" },
      { text: "Disconnect", style: "destructive", onPress: () => void finishGithubUnlink() },
    ]);
  };

  const githubReturnMessages: Record<string, string> = {
    connected: "GitHub is connected to this ManguCodes account.",
    cancelled: "GitHub connection was cancelled.",
    unlink_first: "Disconnect the currently linked GitHub account before connecting another one.",
    already_linked: "That GitHub account is already linked to another ManguCodes account.",
    installed: params.githubScope === "organization"
      ? "The organization installation was verified for your GitHub account."
      : "The personal-account installation was verified for your GitHub account.",
    approval_pending: "GitHub has not confirmed an installation yet. An owner or administrator may need to approve it.",
    reconnect: "Reconnect GitHub, then retry the installation check.",
    error: "GitHub could not complete that request. Check the App setup and try again.",
  };

  const toggleRow = (label: string, description: string | undefined, value: boolean, onToggle: () => void) => (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      onPress={onToggle}
      style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 }, pressed && { opacity: 0.75 }]}
    >
      <View style={{ flex: 1 }}>
        <Txt variant="bodyBold">{label}</Txt>
        {description ? <Txt variant="caption" color={C.muted} style={{ marginTop: 2 }}>{description}</Txt> : null}
      </View>
      <Badge label={value ? "On" : "Off"} tone={value ? "success" : "default"} dot />
    </Pressable>
  );

  return (
    <Screen responsive={responsive}>
      <BackBar right={saved ? <Txt variant="caption" color={C.green}>Saved</Txt> : undefined} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 48, width: "100%", maxWidth: 760, alignSelf: "center" }} keyboardShouldPersistTaps="handled">
        <PageIntro eyebrow="Your account" title="Settings." description="Four small decisions. Changes save to your profile when you press Save changes." />
        {saved ? <View style={{ marginTop: 14 }}><Toast message="Your changes are saved." tone="success" /></View> : null}

        <View style={{ marginTop: 20, gap: 20 }}>
          <View>
            <SectionHeading eyebrow="Account" title="Identity — your details" style={{ marginTop: 0 }} />
            <Card>
              <View style={{ alignItems: "center" }}>
                <Avatar avatar={avatar} size={64} />
                <Txt variant="caption" color={C.muted} style={{ marginTop: 6 }}>@{query.data?.profile.username}</Txt>
              </View>
              <View style={{ gap: 14, marginTop: 16 }}>
                <FieldRow label="Display name" twoColumn={twoColumn}>
                  <Field value={displayName} onChangeText={setDisplayName} accessibilityLabel="Display name" />
                </FieldRow>
                <FieldRow label="Admission number" twoColumn={twoColumn}>
                  <Field value={admissionNumber} onChangeText={setAdmissionNumber} placeholder="e.g. 27+1138" autoCapitalize="none" autoCorrect={false} accessibilityLabel="Admission number" hint="Use the form YY+NNNN. Leave blank to keep the current value." />
                </FieldRow>
                <View style={{ gap: 6 }}><Txt variant="label" color={C.muted}>Form</Txt><View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>{FORM_OPTIONS.map((option) => <Chip key={option} label={option} active={form === option} onPress={() => setForm(option)} />)}</View></View>
                <FieldRow label="Bio" twoColumn={twoColumn}>
                  <Field value={bio} onChangeText={setBio} placeholder="A line about what you build" multiline style={{ height: 90 }} hint={`${bio.length}/240 characters`} accessibilityLabel="Bio" />
                </FieldRow>
                <FieldRow label="Interests" twoColumn={twoColumn}>
                  <Field value={interests} onChangeText={setInterests} placeholder="Python, robotics, design" hint="Comma-separated" accessibilityLabel="Interests" />
                </FieldRow>
              </View>

              <Txt variant="label" color={C.secondaryText} style={{ marginTop: 18 }}>Skill level</Txt>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                {LEVELS.map((level) => (
                  <Chip key={level} label={level} active={skillLevel === level} onPress={() => setSkillLevel(level)} />
                ))}
              </View>

              <Txt variant="label" color={C.secondaryText} style={{ marginTop: 18 }}>Daily goal</Txt>
              <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
                {[1, 2, 3, 4, 5].map((goal) => {
                  const active = dailyGoal === goal;
                  return (
                    <Pressable
                      key={goal}
                      accessibilityRole="button"
                      accessibilityLabel={`${goal} activities per day`}
                      accessibilityState={{ selected: active }}
                      onPress={() => setDailyGoal(goal)}
                      style={({ pressed }) => [
                        { flex: 1, minHeight: 44, borderWidth: 1.5, borderColor: active ? C.primary : C.line, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: active ? C.accentSurface : C.surface },
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      <Txt variant="bodyBold" color={active ? C.primary : C.ink}>{goal}</Txt>
                      <Txt variant="label" color={C.muted}>/ day</Txt>
                    </Pressable>
                  );
                })}
              </View>

              <Txt variant="label" color={C.secondaryText} style={{ marginTop: 18 }}>Avatar</Txt>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                {AVATAR_KEYS.map((key) => {
                  const spec = avatarFor(key);
                  return (
                    <Pressable
                      key={key}
                      accessibilityRole="button"
                      accessibilityLabel={`Choose avatar ${key}`}
                      accessibilityState={{ selected: avatar === key }}
                      onPress={() => setAvatar(key)}
                      style={({ pressed }) => [
                        { width: 48, height: 48, borderRadius: 10, backgroundColor: spec.bg, alignItems: "center", justifyContent: "center", borderWidth: avatar === key ? 2 : 1, borderColor: avatar === key ? C.primary : C.line },
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      <Txt style={{ fontSize: 22 }}>{spec.emoji}</Txt>
                    </Pressable>
                  );
                })}
              </View>
            </Card>
          </View>

          <View>
            <SectionHeading eyebrow="Appearance" title="How it looks" />
            <Card>
              <Txt variant="bodyBold">Theme</Txt>
              <Txt variant="caption" color={C.muted} style={{ marginTop: 2, marginBottom: 10 }}>
                Paper is the default. Ink suits low light. Device follows your device setting. ManguCodes remembers your choice.
              </Txt>
              <Segmented
                options={[
                  { value: "light", label: "Paper" },
                  { value: "dark", label: "Ink" },
                  { value: "system", label: "Device" },
                ]}
                value={themePreference}
                onChange={(value) => void setThemePreference(value as ThemePreference)}
                style={{ alignSelf: "stretch" }}
              />
              <View style={{ height: 1, backgroundColor: C.line, marginVertical: 14 }} />
              <View style={{ flexDirection: twoColumn ? "row" : "column", alignItems: twoColumn ? "center" : "stretch", justifyContent: "space-between", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyBold">Reduce motion</Txt>
                  <Txt variant="caption" color={C.muted} style={{ marginTop: 2 }}>
                    Respects your device setting. Turn this on to stop page and control transitions.
                  </Txt>
                </View>
                <Pressable
                  accessibilityRole="switch"
                  accessibilityLabel="Reduce motion"
                  accessibilityState={{ checked: reduceMotion }}
                  onPress={() => setReduceMotionPreference(!reduceMotion)}
                  style={{ minHeight: 44, justifyContent: "center" }}
                >
                  <Badge label={reduceMotion ? "On" : "Off"} tone={reduceMotion ? "success" : "default"} dot />
                </Pressable>
              </View>
            </Card>
          </View>

          <View>
            <SectionHeading eyebrow="Privacy" title="What the room sees" />
            <Card>
              {toggleRow("Private profile", "Only accepted followers see your posts, projects and learning activity. New followers need your approval.", isPrivate, () => setIsPrivate((value) => !value))}
              <View style={{ height: 1, backgroundColor: C.line, marginVertical: 4 }} />
              <Txt variant="label" color={C.secondaryText} style={{ marginTop: 8, marginBottom: 4 }}>What appears in the follow feed</Txt>
              {toggleRow("Posts", undefined, feedPosts, () => setFeedPosts((value) => !value))}
              <View style={{ height: 1, backgroundColor: C.line }} />
              {toggleRow("New projects", undefined, feedProjects, () => setFeedProjects((value) => !value))}
              <View style={{ height: 1, backgroundColor: C.line }} />
              {toggleRow("Finished lessons", undefined, feedLessons, () => setFeedLessons((value) => !value))}
            </Card>
          </View>

          {error ? <Txt variant="caption" color={C.red}>{error}</Txt> : null}
          <Button title="Save changes" icon="check" onPress={save} loading={update.isPending} fullWidth />

          <View>
            <SectionHeading eyebrow="Connections" title="Linked accounts" />
            <Card>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
                <Feather name="github" size={18} color={C.ink} />
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyBold">GitHub repository access</Txt>
                  <Txt variant="caption" color={C.muted} style={{ marginTop: 2 }}>
                    Separate from ManguCodes sign-in. Repository access stays governed by GitHub.
                  </Txt>
                </View>
              </View>

              {githubQuery.isLoading ? (
                <Txt variant="caption" color={C.muted} style={{ marginTop: 14 }}>Checking GitHub connection…</Txt>
              ) : githubQuery.isError ? (
                <Txt variant="caption" color={C.red} style={{ marginTop: 14 }}>
                  {getUserMessage(githubQuery.error, "GitHub status is unavailable.")}
                </Txt>
              ) : githubQuery.data?.connected ? (
                <>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 14, gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Txt variant="bodyBold">Connected as @{githubQuery.data.githubLogin}</Txt>
                      {githubQuery.data.needsReconnect ? <Txt variant="caption" color={C.red} style={{ marginTop: 3 }}>Authorization needs to be renewed.</Txt> : null}
                      {githubQuery.data.providerUnavailable ? <Txt variant="caption" color={C.muted} style={{ marginTop: 3 }}>GitHub could not verify installations right now. Try again shortly.</Txt> : null}
                    </View>
                    <Badge label="Connected" tone="success" dot />
                  </View>

                  {githubQuery.data.configured ? (
                    <View style={{ gap: 10, marginTop: 14 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                        <Txt variant="body" color={C.inkSoft}>Personal repositories</Txt>
                        <Badge label={githubQuery.data.personalInstallation ? "Installed" : "Not installed"} tone={githubQuery.data.personalInstallation ? "success" : "default"} />
                      </View>
                      <Button
                        title={githubQuery.data.personalInstallation ? "Manage personal repositories" : "Install for my personal account"}
                        variant="outline"
                        icon="user"
                        onPress={() => void launchGithubFlow("personal")}
                        loading={startGithubInstall.isPending}
                      />
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                        <Txt variant="body" color={C.inkSoft}>{githubQuery.data.organizationLogin} organization</Txt>
                        <Badge label={githubQuery.data.organizationInstallation ? "Installed" : "Not installed"} tone={githubQuery.data.organizationInstallation ? "success" : "default"} />
                      </View>
                      <Button
                        title={githubQuery.data.organizationInstallation ? "Manage organization repositories" : "Request organization access"}
                        variant="outline"
                        icon="users"
                        onPress={() => void launchGithubFlow("organization")}
                        loading={startGithubInstall.isPending}
                      />
                    </View>
                  ) : (
                    <Txt variant="caption" color={C.muted} style={{ marginTop: 10 }}>
                      GitHub App setup is incomplete. An administrator must finish configuration before repositories can be browsed.
                    </Txt>
                  )}

                  <Button title="Disconnect GitHub" variant="outline" icon="link-2" onPress={confirmGithubUnlink} loading={unlinkGithub.isPending} style={{ marginTop: 14 }} />
                </>
              ) : (
                <>
                  <Txt variant="caption" color={C.muted} style={{ marginTop: 12 }}>
                    Connect GitHub explicitly to choose repositories you can access. This does not change how you sign in to ManguCodes.
                  </Txt>
                  <Button
                    title="Connect GitHub"
                    icon="github"
                    onPress={() => void launchGithubFlow("connect")}
                    loading={startGithubConnect.isPending}
                    disabled={!githubQuery.data?.configured}
                    style={{ marginTop: 12 }}
                  />
                  {!githubQuery.data?.configured ? (
                    <Txt variant="caption" color={C.muted} style={{ marginTop: 8 }}>
                      GitHub App setup is not available yet. An administrator must configure it first.
                    </Txt>
                  ) : null}
                </>
              )}

              {params.github && githubReturnMessages[params.github] ? (
                <Txt variant="caption" color={params.github === "error" || params.github === "already_linked" ? C.red : C.green} style={{ marginTop: 12 }}>
                  {githubReturnMessages[params.github]}
                </Txt>
              ) : null}
              {githubNotice ? <Txt variant="caption" color={C.muted} style={{ marginTop: 10 }}>{githubNotice}</Txt> : null}
              {githubError ? <Txt variant="caption" color={C.red} style={{ marginTop: 10 }}>{githubError}</Txt> : null}
            </Card>
          </View>

          <View>
            <SectionHeading eyebrow="Data" title="Your data" />
            <Card>
              <Txt variant="bodyBold">Download your data</Txt>
              <Txt variant="caption" color={C.muted} style={{ marginTop: 2, marginBottom: 10 }}>
                Get a copy of your profile, posts, projects, messages and activity as a JSON file.
              </Txt>
              <Button title="Export my data" icon="download" variant="outline" onPress={() => void exportAccountData()} loading={exporting} fullWidth />
              <View style={{ height: 1, backgroundColor: C.line, marginVertical: 12 }} />
              <Txt variant="bodyBold" color={C.red}>Delete account</Txt>
              <Txt variant="caption" color={C.muted} style={{ marginTop: 2, marginBottom: 10 }}>
                Removes your profile and personal data. Your posts and projects stay, without your name.
              </Txt>
              <Button title="Delete my account" icon="trash-2" variant="destructive" onPress={() => void removeAccount()} loading={deletingAccount} fullWidth />
            </Card>
          </View>

          <View>
            <SectionHeading eyebrow="Session" title="This device" />
            <Card>
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 6 }}>
                <Txt variant="body" color={C.muted}>Email</Txt>
                <Txt variant="body" style={{ flexShrink: 1, textAlign: "right" }}>{user.email ?? "Not shared"}</Txt>
              </View>
              <View style={{ height: 1, backgroundColor: C.line }} />
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 6 }}>
                <Txt variant="body" color={C.muted}>Sign-in method</Txt>
                <Txt variant="body">{user.loginMethod ?? "Email + password"}</Txt>
              </View>
              <View style={{ height: 1, backgroundColor: C.line }} />
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 6 }}>
                <Txt variant="body" color={C.muted}>Member since</Txt>
                <Txt variant="body">{new Date(user.lastSignedIn).toLocaleDateString(undefined, { month: "short", year: "numeric" })}</Txt>
              </View>
            </Card>
          </View>

          <View>
            <SectionHeading eyebrow="More" title="Resources" />
            <Card padded={false}>
              {[
                { icon: "link" as const, title: "Connected services", subtitle: "GitHub, Discord, storage and AI health", route: "/connected-services" },
                { icon: "git-branch" as const, title: "Developer Hub", subtitle: "Pull requests, issues and the Kanban board", route: "/developer" },
                { icon: "zap" as const, title: "Flashcards", subtitle: "Build a deck and review it", route: "/study" },
                { icon: "award" as const, title: "Courses", subtitle: "Build or join a full programme", route: "/courses" },
                { icon: "book-open" as const, title: "Private library", subtitle: "Open approved app-controlled files", route: "/library" },
                { icon: "bell" as const, title: "Notification preferences", subtitle: "Mentions, replies and direct messages", route: "/notification-settings" },
                { icon: "file-text" as const, title: "Terms and privacy", subtitle: "Review the current policies", route: "/legal" },
              ].map((item, index) => (
                <View key={item.title} style={index > 0 ? { borderTopWidth: 1, borderTopColor: C.line } : undefined}>
                  <ListRow icon={item.icon} title={item.title} subtitle={item.subtitle} onPress={() => router.push(item.route as never)} style={{ borderRadius: 0 }} />
                </View>
              ))}
            </Card>
          </View>

          <Button title="Sign out" variant="outline" icon="log-out" onPress={signOut} fullWidth />

          <View style={{ alignItems: "center", gap: 4 }}>
            <BrandMark size={24} />
            <Txt variant="caption" color={C.muted}>ManguCodes · Version 1.0.0</Txt>
          </View>
        </View>
      </ScrollView>
    </Screen>
  );
}
