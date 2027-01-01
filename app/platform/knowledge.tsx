import React, { useState } from "react";
import { getUserMessage } from "@/lib/userError";
import { View } from "react-native";

import { Button, Card, Dialog, ErrorView, LoadingView, SearchField, Txt } from "@/components/kit";
import { AdminGate, Notice, PlatformPage, Row, StatusPill } from "@/components/platform/bits";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useToast } from "@/components/toast-provider";
import { timeAgo } from "@/lib/format";
import { trpc } from "@/lib/trpc";

export default function PlatformKnowledgeScreen() {
  const C = useDesignColors();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [removing, setRemoving] = useState<{ id: number; title: string } | null>(null);
  const list = trpc.platform.knowledge.list.useQuery();
  const embedding = trpc.platform.knowledge.embeddingInfo.useQuery();
  const utils = trpc.useUtils();

  const verify = trpc.platform.knowledge.verify.useMutation({ onSuccess: () => { void utils.platform.knowledge.list.invalidate(); toast.show("Verification updated", "success"); } });
  const remove = trpc.platform.knowledge.remove.useMutation({
    onSuccess: () => {
      setRemoving(null);
      void utils.platform.knowledge.list.invalidate();
      toast.show("Document removed", "success");
    },
  });

  const rows = (list.data ?? []).filter(
    (row) => search.trim().length === 0 || row.title.toLowerCase().includes(search.trim().toLowerCase()) || (row.source ?? "").toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <AdminGate>
      <PlatformPage
        eyebrow="KNOWLEDGE"
        title="Approved knowledge."
        subtitle="Miko and Judge search verified documents. The producing embedding model is shown for every row."
      >
        {list.isLoading ? <LoadingView label="Reading knowledge documents" /> : null}
        {list.isError ? <ErrorView message={getUserMessage(list.error)} onRetry={() => list.refetch()} /> : null}

        <Notice>
          Vectors are stored as JSONB and ranked in the application over up to 200 verified rows. There is no vector index.
        </Notice>

        {embedding.data ? (
          <Card>
            <Txt variant="heading">Embeddings</Txt>
            <Row label="Model" value={embedding.data.nvidiaModel} mono />
            <Row label="Fallback model" value={embedding.data.localFallbackModel} mono />
            <Row label="Provider key" value={embedding.data.nvidiaConfigured ? "configured" : "not configured"} />
            <Row label="Storage" value={embedding.data.storage} mono />
            <Txt variant="caption" color={C.muted} style={{ marginTop: 8 }}>
              A fallback vector is labelled {embedding.data.localFallbackModel}. It is never labelled as an NVIDIA vector.
            </Txt>
          </Card>
        ) : null}

        <SearchField placeholder="Filter by title or source" value={search} onChangeText={setSearch} />

        {rows.length === 0 && !list.isLoading ? (
          <Card>
            <Txt variant="body" color={C.muted}>No document matches this filter.</Txt>
          </Card>
        ) : null}

        {rows.map((row) => (
          <Card key={row.id}>
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Txt variant="heading" numberOfLines={2}>{row.title}</Txt>
                <Txt variant="caption" color={C.muted}>{row.source ?? "No source recorded"} · {timeAgo(row.createdAt)}</Txt>
              </View>
              <StatusPill label={row.verified ? "VERIFIED" : "UNVERIFIED"} tone={row.verified ? "ok" : "warn"} />
            </View>
            <Txt variant="body" color={C.muted} style={{ marginTop: 8 }} numberOfLines={3}>{row.excerpt}</Txt>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", marginTop: 10, alignItems: "center" }}>
              <StatusPill
                label={
                  row.embedState === "missing"
                    ? "NO VECTOR"
                    : row.embedState === "local_fallback"
                      ? `LOCAL FALLBACK · ${row.dimensions}D`
                      : `${row.embeddingModel ?? "unknown"} · ${row.dimensions}D`
                }
                tone={row.embedState === "missing" ? "bad" : row.embedState === "local_fallback" ? "warn" : "ok"}
              />
              <Button
                title={row.verified ? "Unverify" : "Verify"}
                small
                variant="ghost"
                loading={verify.isPending}
                onPress={() => verify.mutate({ id: row.id, verified: !row.verified })}
              />
              <Button title="Delete" small variant="destructive" onPress={() => setRemoving({ id: row.id, title: row.title })} />
            </View>
          </Card>
        ))}

        <Dialog
          visible={Boolean(removing)}
          title="Delete document?"
          onClose={() => setRemoving(null)}
          footer={
            <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
              <Button title="Keep" small variant="ghost" onPress={() => setRemoving(null)} />
              <Button title="Delete" small variant="destructive" loading={remove.isPending} onPress={() => removing && remove.mutate({ id: removing.id })} />
            </View>
          }
        >
          <Txt variant="body" color={C.muted}>
            &quot;{removing?.title}&quot; leaves the knowledge base. Retrieval stops using it at once.
          </Txt>
        </Dialog>
      </PlatformPage>
    </AdminGate>
  );
}
