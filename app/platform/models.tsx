import React from "react";
import { getUserMessage } from "@/lib/userError";
import { View } from "react-native";

import { Button, Card, ErrorView, LoadingView, Txt } from "@/components/kit";
import { AdminGate, Notice, PlatformPage, Row, StatusPill } from "@/components/platform/bits";
import { useDesignColors } from "@/hooks/use-design-colors";
import { timeAgo } from "@/lib/format";
import { trpc } from "@/lib/trpc";

export default function PlatformModelsScreen() {
  const C = useDesignColors();
  const utils = trpc.useUtils();
  const models = trpc.platform.models.useQuery();
  const providers = trpc.platform.providers.useQuery();
  const toggle = trpc.platform.modelToggle.useMutation({ onSuccess: () => void utils.platform.models.invalidate() });

  return (
    <AdminGate>
      <PlatformPage
        eyebrow="MODELS AND PROVIDERS"
        title="What the system may call."
        subtitle="Models come from the server registry. The browser cannot pick an unregistered model."
      >
        {models.isLoading || providers.isLoading ? <LoadingView label="Reading the registry" /> : null}
        {models.isError ? <ErrorView message={getUserMessage(models.error)} onRetry={() => models.refetch()} /> : null}

        {providers.data ? (
          <Card>
            <Txt variant="heading">Providers</Txt>
            <View style={{ gap: 8, marginTop: 8 }}>
              {providers.data.map((provider) => (
                <View key={provider.provider} style={{ gap: 4 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Txt variant="body">{provider.label}</Txt>
                    <StatusPill
                      label={provider.configured ? "CONFIGURED" : "NOT CONFIGURED"}
                      tone={provider.configured ? "ok" : "bad"}
                    />
                  </View>
                  <Txt variant="caption" color={C.muted}>
                    Connectivity test: not run. The label reports key presence only.
                  </Txt>
                </View>
              ))}
            </View>
          </Card>
        ) : null}

        {models.data ? (
          <>
            <Notice tone="warn">
              Credentials stay on the server. This screen never shows a key, and no procedure below can read one.
            </Notice>

            <Card>
              <Txt variant="heading">Model registry</Txt>
              <View style={{ gap: 10, marginTop: 10 }}>
                {models.data.registry.map((model) => (
                  <View key={`${model.id}-${model.role}`} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 8, gap: 4 }}>
                    <Txt variant="mono" >{model.id}</Txt>
                    <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                      <StatusPill label={model.provider.toUpperCase()} tone="info" />
                      <StatusPill label={model.role.toUpperCase()} tone="info" />
                      <StatusPill label={model.enabled ? "ENABLED" : "DISABLED"} tone={model.enabled ? "ok" : "warn"} />
                      <StatusPill label={model.providerConfigured ? "KEY PRESENT" : "NO KEY"} tone={model.providerConfigured ? "ok" : "bad"} />
                    </View>
                    <Txt variant="caption" color={C.muted}>
                      Max {model.maxTokens.toLocaleString()} output tokens · context {model.contextWindow.toLocaleString()} · {model.requestsPerMinute}/min · timeout {model.timeoutMs / 1000}s
                    </Txt>
                    <Button
                      title={model.enabled ? "Disable" : "Enable"}
                      variant={model.enabled ? "outline" : "primary"}
                      small
                      loading={toggle.isPending && toggle.variables?.id === model.id}
                      onPress={() => toggle.mutate({ id: model.id, enabled: !model.enabled })}
                    />
                  </View>
                ))}
              </View>
            </Card>

            <Card>
              <Txt variant="heading">Registered versions</Txt>
              <Txt variant="caption" color={C.muted} style={{ marginBottom: 6 }}>
                Stored rows only. A version marked active does not change routing; routing reads the registry above.
              </Txt>
              {models.data.versions.length === 0 ? (
                <Txt variant="body" color={C.muted}>No model versions are registered.</Txt>
              ) : (
                models.data.versions.map((version) => (
                  <Row
                    key={version.id}
                    label={`${version.name} · ${version.provider}${version.active ? " · active" : ""}`}
                    value={timeAgo(version.createdAt)}
                  />
                ))
              )}
            </Card>
          </>
        ) : null}
      </PlatformPage>
    </AdminGate>
  );
}
