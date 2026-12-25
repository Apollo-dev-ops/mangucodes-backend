import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import { Linking, Platform, ScrollView, View } from "react-native";

import { BackBar, Button, Card, Chip, ErrorView, Field, LoadingView, Screen, SectionHeader, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

const ICONS: Record<string, keyof typeof Feather.glyphMap> = {
  github: "github",
  discord: "message-circle",
  slack: "hash",
  storage: "hard-drive",
  ai: "cpu",
  voice: "mic",
  judge: "terminal",
};

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

export default function ConnectedServicesScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const params = useLocalSearchParams<{ discord?: string; slack?: string }>();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const services = trpc.services.status.useQuery(undefined, { enabled: Boolean(user) });
  const github = trpc.github.status.useQuery(undefined, { enabled: Boolean(user) });
  const slack = trpc.slack.status.useQuery(undefined, { enabled: Boolean(user) });
  const attachments = trpc.attachments.config.useQuery();
  const queue = trpc.attachments.reviewQueue.useQuery(undefined, { enabled: Boolean(user && slack.data?.isAdmin) });
  const storageAdmin = trpc.attachments.storageStatus.useQuery(undefined, { enabled: Boolean(user && slack.data?.isAdmin) });
  const channels = trpc.commons.channels.list.useQuery(undefined, { enabled: Boolean(user && slack.data?.isAdmin) });
  const bridges = trpc.discord.bridges.useQuery(undefined, { enabled: Boolean(user && slack.data?.isAdmin) });
  const startGithubConnect = trpc.github.startConnect.useMutation();
  const unlinkGithub = trpc.github.unlink.useMutation();
  const startSlack = trpc.slack.startConnect.useMutation();
  const unlinkSlack = trpc.slack.unlink.useMutation();
  const review = trpc.attachments.review.useMutation({ onSuccess: () => void queue.refetch() });
  const upsertBridge = trpc.discord.upsertBridge.useMutation({ onSuccess: () => void bridges.refetch() });
  const removeBridge = trpc.discord.removeBridge.useMutation({ onSuccess: () => void bridges.refetch() });
  const slackBridges = trpc.slack.bridges.useQuery(undefined, { enabled: Boolean(user && slack.data?.isAdmin) });
  const upsertSlackBridge = trpc.slack.upsertBridge.useMutation({ onSuccess: () => void slackBridges.refetch() });
  const removeSlackBridge = trpc.slack.removeBridge.useMutation({ onSuccess: () => void slackBridges.refetch() });
  const [channelId, setChannelId] = useState<number | null>(null);
  const [discordChannelId, setDiscordChannelId] = useState("");
  const [slackChannelId, setSlackChannelId] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!user) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24, alignItems: "center" }}>
          <Txt variant="heading" level={1}>Sign in to see your services</Txt>
          <Button title="Sign in to continue" onPress={() => router.push("/welcome")} style={{ marginTop: 16 }} />
        </View>
      </Screen>
    );
  }

  const launch = async (kind: "github" | "slack") => {
    setError(null);
    try {
      const result = kind === "github"
        ? await startGithubConnect.mutateAsync({ platform: Platform.OS === "web" ? "web" : "native" })
        : await startSlack.mutateAsync({ platform: Platform.OS === "web" ? "web" : "native" });
      if (Platform.OS === "web" && typeof window !== "undefined") window.location.assign(result.url);
      else await Linking.openURL(result.url);
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : "Could not start the connection.");
    }
  };

  const slackMessages: Record<string, string> = {
    connected: "Slack is linked to your workspace.",
    cancelled: "Slack connection was cancelled.",
    error: "Slack could not complete the connection.",
    already_linked: "That Slack workspace is already linked to another member.",
  };

  return (
    <Screen responsive={responsive}>
      <BackBar right={<Chip label="CONNECTED SERVICES" tone="lime" />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 44 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Txt variant="label" color={C.cobalt} style={{ marginTop: 8 }}>INTEGRATIONS</Txt>
        <Txt variant="display" level={1} style={{ marginTop: 4 }}>Connected services.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6, maxWidth: 380 }}>
          Every external service in one list. Each card shows if it is configured, who is linked, and what is missing.
        </Txt>

        {params.slack ? (
          <Txt variant="caption" color={params.slack === "connected" ? C.green : C.red} style={{ marginTop: 12 }}>
            {slackMessages[params.slack] ?? "Slack returned an unknown result."}
          </Txt>
        ) : null}
        {error ? <Txt variant="caption" color={C.red} style={{ marginTop: 12 }}>{error}</Txt> : null}

        {services.isLoading ? <LoadingView label="Checking services" /> : services.isError ? (
          <ErrorView message={services.error.message} onRetry={() => services.refetch()} />
        ) : (
          <View style={{ gap: 10, marginTop: 16 }}>
            {(services.data?.services ?? []).map((service) => (
              <Card key={service.id} style={{ padding: 14 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <View style={{ width: 36, height: 36, borderRadius: 11, backgroundColor: service.configured ? C.cobaltSoft : C.lineDark, alignItems: "center", justifyContent: "center" }}>
                    <Feather name={ICONS[service.id] ?? "link"} size={16} color={service.configured ? C.cobalt : C.faint} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyBold">{service.name}</Txt>
                    <Txt variant="monoSm" color={C.faint}>{service.connected ? service.account ?? "READY" : service.configured ? "READY TO LINK" : "NOT CONFIGURED"}</Txt>
                  </View>
                  <Chip label={service.configured ? (service.connected ? "READY" : "CONFIGURED") : "SETUP NEEDED"} tone={service.configured ? (service.connected ? "success" : "lime") : "warning"} />
                </View>
                <Txt variant="caption" color={C.muted} style={{ marginTop: 8 }}>{service.description}</Txt>
                {service.note ? <Txt variant="caption" color={C.faint} style={{ marginTop: 4 }}>{service.note}</Txt> : null}
                {service.missing.length ? (
                  <Txt variant="monoSm" color={C.amber} style={{ marginTop: 6 }}>MISSING: {service.missing.join(", ")}</Txt>
                ) : null}

                {service.id === "github" ? (
                  <View style={{ flexDirection: "row", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                    {github.data?.connected ? (
                      <Button title="Disconnect GitHub" variant="outline" small onPress={() => unlinkGithub.mutate(undefined, { onSuccess: () => { void github.refetch(); void services.refetch(); } })} loading={unlinkGithub.isPending} />
                    ) : (
                      <Button title="Connect GitHub" variant="lime" small onPress={() => void launch("github")} loading={startGithubConnect.isPending} disabled={!service.configured} />
                    )}
                    <Button title="Developer Hub" variant="outline" small onPress={() => router.push("/developer")} />
                  </View>
                ) : null}

                {service.id === "slack" ? (
                  <View style={{ flexDirection: "row", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                    {slack.data?.connected ? (
                      <Button title="Unlink Slack" variant="outline" small onPress={() => unlinkSlack.mutate(undefined, { onSuccess: () => { void slack.refetch(); void services.refetch(); } })} loading={unlinkSlack.isPending} />
                    ) : (
                      <Button title="Connect Slack" variant="lime" small onPress={() => void launch("slack")} loading={startSlack.isPending} disabled={!service.configured} />
                    )}
                  </View>
                ) : null}

                {service.id === "storage" && attachments.data ? (
                  <Txt variant="monoSm" color={C.faint} style={{ marginTop: 8 }}>
                    LIMIT {Math.round(attachments.data.maxBytes / (1024 * 1024))} MB · SCANNING: {attachments.data.scanning.toUpperCase()} · APPROVAL REQUIRED
                  </Txt>
                ) : null}
              </Card>
            ))}
          </View>
        )}

        {slack.data?.isAdmin ? (
          <>
            <SectionHeader label="ADMIN" title="Storage budgets" />
            {storageAdmin.isLoading ? <LoadingView label="Reading storage usage" /> : !storageAdmin.data ? (
              <Txt variant="caption" color={C.faint}>Storage usage is not available.</Txt>
            ) : (
              <View style={{ gap: 8 }}>
                <Card style={{ padding: 12, gap: 4 }}>
                  <Txt variant="bodyBold" numberOfLines={1}>Primary application files</Txt>
                  <Txt variant="monoSm" color={C.faint}>
                    BUCKET {storageAdmin.data.primary.bucket ?? "NOT SET"} · {formatBytes(storageAdmin.data.primary.bytesUsed)} / {formatBytes(storageAdmin.data.primary.bytesLimit)} ({storageAdmin.data.primary.percentUsed}%)
                  </Txt>
                  <Txt variant="monoSm" color={C.faint}>
                    CLASS A {storageAdmin.data.primary.classAUsed}/{storageAdmin.data.primary.classABudget} · CLASS B {storageAdmin.data.primary.classBUsed}/{storageAdmin.data.primary.classBBudget}
                  </Txt>
                  <Txt variant="monoSm" color={C.faint}>
                    UPLOADS {storageAdmin.data.primary.uploads} · DOWNLOADS {storageAdmin.data.primary.downloads} · DELETES {storageAdmin.data.primary.deletes} · BLOCKED {storageAdmin.data.primary.blocked}
                  </Txt>
                  <Txt variant="caption" color={C.muted}>{storageAdmin.data.primary.note}</Txt>
                </Card>
                <Card style={{ padding: 12, gap: 4 }}>
                  <Txt variant="bodyBold" numberOfLines={1}>Recovery backups</Txt>
                  <Txt variant="monoSm" color={C.faint}>
                    BUCKET {storageAdmin.data.recovery.bucket ?? "NOT SET IN THIS SERVICE"} · {formatBytes(storageAdmin.data.recovery.bytesUsed)} / {formatBytes(storageAdmin.data.recovery.bytesLimit)}
                  </Txt>
                  <Txt variant="caption" color={C.muted}>{storageAdmin.data.recovery.note}</Txt>
                </Card>
                <Txt variant="monoSm" color={storageAdmin.data.uploadsRestricted || storageAdmin.data.warning ? C.amber : C.green}>
                  {storageAdmin.data.uploadsRestricted ? `RESTRICTED: ${storageAdmin.data.restrictionReason ?? "uploads are paused"}` : storageAdmin.data.warning ? "WARNING: USAGE IS NEAR A BUDGET" : "COST PROTECTION: NORMAL"}
                </Txt>
                <Txt variant="caption" color={C.faint}>
                  {storageAdmin.data.estimates.application} {storageAdmin.data.estimates.cloudflareAccount}
                </Txt>
              </View>
            )}

            <SectionHeader label="ADMIN" title="File quarantine" />
            {queue.isLoading ? <LoadingView label="Loading files" /> : !queue.data?.length ? (
              <Txt variant="caption" color={C.faint}>No files are waiting for review.</Txt>
            ) : (
              <View style={{ gap: 8 }}>
                {queue.data.map((file) => (
                  <Card key={file.id} style={{ padding: 12 }}>
                    <Txt variant="bodyBold" numberOfLines={1}>{file.fileName}</Txt>
                    <Txt variant="monoSm" color={C.faint} style={{ marginTop: 3 }}>
                      {file.targetType.toUpperCase()} · {Math.round(file.byteSize / 1024)} KB · {file.contentType}
                    </Txt>
                    <View style={{ flexDirection: "row", gap: 8, marginTop: 9 }}>
                      <Button title="Approve" variant="lime" small onPress={() => review.mutate({ id: file.id, approve: true })} loading={review.isPending} style={{ flex: 1 }} />
                      <Button title="Block" variant="outline" small onPress={() => review.mutate({ id: file.id, approve: false })} loading={review.isPending} style={{ flex: 1 }} />
                    </View>
                  </Card>
                ))}
              </View>
            )}

            <SectionHeader label="ADMIN" title="Slack channel bridges" />
            <Card style={{ gap: 9 }}>
              <Txt variant="caption" color={C.muted}>
                Choose a Commons channel and paste its Slack channel ID. New messages go to a relay queue that the Slack bot reads.
              </Txt>
              <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                {(channels.data ?? []).slice(0, 12).map((channel) => (
                  <Chip key={channel.id} label={channel.name} active={channelId === channel.id} onPress={() => setChannelId(channel.id)} />
                ))}
              </View>
              <Field label="Slack channel ID" value={slackChannelId} onChangeText={setSlackChannelId} placeholder="C0123456789" />
              <Button
                title="Save bridge"
                small
                loading={upsertSlackBridge.isPending}
                disabled={!channelId}
                onPress={() => {
                  setError(null);
                  if (!channelId) return setError("Pick a Commons channel.");
                  if (!/^C[A-Z0-9]{8,12}$/.test(slackChannelId.trim())) return setError("Use a Slack channel ID like C0123456789.");
                  upsertSlackBridge.mutate({ channelId, slackChannelId: slackChannelId.trim(), enabled: true }, { onSuccess: () => setSlackChannelId(""), onError: (mutationError) => setError(mutationError.message) });
                }}
              />
              {(slackBridges.data ?? []).map((row) => (
                <View key={row.bridge.id} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 }}>
                  <Txt variant="caption" style={{ flex: 1 }} numberOfLines={1}>#{row.channel.name} → {row.bridge.slackChannelId}</Txt>
                  <Button title="Remove" variant="outline" small onPress={() => removeSlackBridge.mutate({ channelId: row.channel.id })} />
                </View>
              ))}
            </Card>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
