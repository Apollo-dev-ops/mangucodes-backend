import { Feather } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, TextInput, View } from "react-native";

import { Button, Txt } from "@/components/kit";
import { RADIUS } from "@/constants/design";
import { useDesignColors } from "@/hooks/use-design-colors";
import { trpc } from "@/lib/trpc";

type Participant = { userId: number; name?: string | null; role?: string };

export type WorkspaceTab = "editor" | "notes" | "files";

/**
 * Shared room workspace. The editor and notes use one versioned document, so a
 * stale tab cannot silently overwrite a newer save.
 */
export function SharedWorkspace({
  roomId,
  tab,
  onChangeTab,
  participants,
  tall = false,
  readOnly = false,
}: {
  roomId: string;
  tab: WorkspaceTab;
  onChangeTab?: (tab: WorkspaceTab) => void;
  participants: Participant[];
  tall?: boolean;
  readOnly?: boolean;
}) {
  const C = useDesignColors();
  const note = trpc.live.notes.get.useQuery({ roomId }, { refetchInterval: 5000 });
  const save = trpc.live.notes.save.useMutation();
  const files = trpc.live.files.list.useQuery({ roomId }, { refetchInterval: 8000 });
  const addFile = trpc.live.files.add.useMutation({ onSuccess: () => { setFileName(""); setFileContent(""); setFileError(null); files.refetch(); } });
  const removeFile = trpc.live.files.remove.useMutation({ onSuccess: () => files.refetch() });
  const [draft, setDraft] = useState("");
  const [version, setVersion] = useState(0);
  const [savedContent, setSavedContent] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "conflict" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [fileContent, setFileContent] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedVersion = useRef(-1);

  useEffect(() => {
    if (!note.data) return;
    if (note.data.version === loadedVersion.current) return;
    loadedVersion.current = note.data.version;
    setDraft(note.data.content);
    setSavedContent(note.data.content);
    setVersion(note.data.version);
    setStatus("idle");
  }, [note.data]);

  useEffect(() => {
    if (draft === savedContent || readOnly) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setStatus("saving");
      setError(null);
      try {
        const result = await save.mutateAsync({ roomId, content: draft, version });
        loadedVersion.current = result.version;
        setVersion(result.version);
        setSavedContent(result.content);
        setStatus("saved");
      } catch (err: any) {
        const conflict = err?.data?.code === "CONFLICT" || err?.shape?.data?.code === "CONFLICT" || /changed|newer notes/i.test(err?.message ?? "");
        setStatus(conflict ? "conflict" : "error");
        if (!conflict) setError(err?.message ?? "Could not save. Check your connection.");
      }
    }, 1200);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [draft, savedContent, version, readOnly, roomId, save]);

  const reload = () => {
    note.refetch().then((res) => {
      if (!res.data) return;
      loadedVersion.current = res.data.version;
      setDraft(res.data.content);
      setSavedContent(res.data.content);
      setVersion(res.data.version);
      setStatus("idle");
    }).catch(() => setStatus("error"));
  };

  const lines = draft ? draft.split("\n").length : 0;
  const editors = participants.filter((p) => p.role !== "audience").slice(0, 4);

  const codeEditor = (
    <View style={{ flex: 1, minHeight: tall ? 320 : 120, flexDirection: "row", backgroundColor: C.code, borderRadius: RADIUS.md, overflow: "hidden" }}>
      <ScrollView style={{ maxWidth: 46 }} contentContainerStyle={{ paddingVertical: 10, paddingHorizontal: 8, alignItems: "flex-end" }}>
        {Array.from({ length: Math.max(lines, 1) }, (_, index) => (
          <Txt key={index} variant="caption" color={C.faint} style={{ lineHeight: 22, fontFamily: "JetBrainsMono_400Regular" }}>{index + 1}</Txt>
        ))}
      </ScrollView>
      <TextInput
        value={draft}
        onChangeText={setDraft}
        editable={!readOnly}
        multiline
        textAlignVertical="top"
        accessibilityLabel="Shared room editor"
        placeholder={readOnly ? "Audience members can view this document." : "Write shared notes or code here…"}
        placeholderTextColor={C.faint}
        style={{ flex: 1, padding: 10, color: C.codeText, fontFamily: "JetBrainsMono_400Regular", fontSize: 13, lineHeight: 22, minHeight: 120 }}
      />
    </View>
  );

  const statusLine = status === "saving" ? "Saving…" : status === "saved" ? "Saved" : status === "conflict" ? "Newer changes exist" : status === "error" ? "Save failed" : "Autosave on";

  const notesView = (
    <View style={{ flex: 1, gap: 8, minHeight: tall ? 320 : 120 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Txt variant="bodyBold" style={{ flex: 1 }}>Session notes</Txt>
        <Txt variant="caption" color={status === "conflict" || status === "error" ? C.red : C.muted}>{statusLine}</Txt>
      </View>
      {status === "conflict" ? (
        <View style={{ padding: 10, borderRadius: RADIUS.sm, backgroundColor: C.amberSoft, gap: 6 }}>
          <Txt variant="caption" color={C.ink}>Someone saved newer notes. Reload to see their changes. Your local text is kept until you reload.</Txt>
          <Button title="Reload notes" variant="outline" small onPress={reload} />
        </View>
      ) : null}
      {error ? <Txt variant="caption" color={C.red}>{error}</Txt> : null}
      <TextInput
        value={draft}
        onChangeText={setDraft}
        editable={!readOnly}
        multiline
        textAlignVertical="top"
        accessibilityLabel="Shared session notes"
        placeholder="Agree on decisions and next steps…"
        placeholderTextColor={C.faint}
        style={{ flex: 1, minHeight: tall ? 300 : 100, borderWidth: 1, borderColor: C.line, borderRadius: RADIUS.md, padding: 10, color: C.ink, backgroundColor: C.subtle, lineHeight: 21 }}
      />
      <Txt variant="caption" color={C.faint}>
        Version {version} · editors: {editors.map((p) => p.name ?? `#${p.userId}`).join(", ") || "only you"}
      </Txt>
    </View>
  );

  const filesView = (
    <View style={{ flex: 1, gap: 10, minHeight: tall ? 320 : 120 }}>
      <Txt variant="bodyBold">Shared files</Txt>
      {files.isLoading ? <Txt variant="caption" color={C.muted}>Loading files…</Txt> : null}
      {files.isError ? (
        <Pressable onPress={() => files.refetch()} accessibilityRole="button">
          <Txt variant="caption" color={C.red}>Could not load files. Tap to retry.</Txt>
        </Pressable>
      ) : null}
      <ScrollView style={{ maxHeight: tall ? 260 : 150 }} contentContainerStyle={{ gap: 8 }}>
        {(files.data ?? []).map((file) => (
          <View key={file.id} style={{ padding: 10, borderRadius: RADIUS.sm, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface, gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Feather name="file-text" size={14} color={C.cobalt} />
              <Txt variant="caption" style={{ flex: 1, fontWeight: "700" }} numberOfLines={1}>{file.fileName}</Txt>
              <Txt variant="caption" color={C.faint} numberOfLines={1}>{file.uploaderName ?? `Member #${file.uploadedBy}`}</Txt>
            </View>
            {file.externalUrl ? (
              <Pressable accessibilityRole="link" onPress={() => Linking.openURL(file.externalUrl!).catch(() => {})}>
                <Txt variant="caption" color={C.cobalt} numberOfLines={1}>{file.externalUrl}</Txt>
              </Pressable>
            ) : (
              <Txt variant="caption" color={C.inkSoft} numberOfLines={2}>{file.content}</Txt>
            )}
            <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${file.fileName}`} onPress={() => removeFile.mutate({ roomId, fileId: file.id })} hitSlop={6}>
              <Txt variant="caption" color={C.red}>Remove</Txt>
            </Pressable>
          </View>
        ))}
        {!files.isLoading && (files.data ?? []).length === 0 ? <Txt variant="caption" color={C.muted}>No shared files yet.</Txt> : null}
      </ScrollView>
      {!readOnly ? (
        <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 8 }}>
          <TextInput
            value={fileName}
            onChangeText={setFileName}
            placeholder="File name, for example room-lifecycle.md"
            placeholderTextColor={C.faint}
            accessibilityLabel="Shared file name"
            style={{ borderWidth: 1, borderColor: C.line, borderRadius: RADIUS.sm, paddingHorizontal: 9, paddingVertical: 7, color: C.ink, backgroundColor: C.subtle }}
          />
          <TextInput
            value={fileContent}
            onChangeText={setFileContent}
            placeholder="File text"
            placeholderTextColor={C.faint}
            multiline
            accessibilityLabel="Shared file text"
            style={{ minHeight: 54, borderWidth: 1, borderColor: C.line, borderRadius: RADIUS.sm, paddingHorizontal: 9, paddingVertical: 7, color: C.ink, backgroundColor: C.subtle }}
          />
          {fileError ? <Txt variant="caption" color={C.red}>{fileError}</Txt> : null}
          <Button
            title="Share file"
            variant="outline"
            small
            loading={addFile.isPending}
            disabled={!fileName.trim() || !fileContent.trim()}
            onPress={() => {
              if (!fileName.trim() || !fileContent.trim()) { setFileError("Enter a file name and text."); return; }
              addFile.mutate({ roomId, fileName: fileName.trim(), content: fileContent });
            }}
          />
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, minHeight: 0, gap: 8 }}>
      {onChangeTab ? (
        <View style={{ flexDirection: "row", gap: 4 }}>
          {([
            ["editor", "Editor"],
            ["notes", "Notes"],
            ["files", "Files"],
          ] as const).map(([value, label]) => (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === value }}
              onPress={() => onChangeTab(value)}
              style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: RADIUS.sm, backgroundColor: tab === value ? C.cobaltSoft : "transparent" }}
            >
              <Txt variant="caption" color={tab === value ? C.cobalt : C.muted}>{label}</Txt>
            </Pressable>
          ))}
          <View style={{ flex: 1 }} />
          <Txt variant="caption" color={C.faint}>{lines} lines</Txt>
        </View>
      ) : null}
      {tab === "editor" ? (
        <View style={{ flex: 1, gap: 6, minHeight: 0 }}>
          <View style={{ flexDirection: "row", gap: 4 }}>
            {editors.map((p) => (
              <View key={p.userId} style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: C.cobaltSoft, alignItems: "center", justifyContent: "center" }}>
                <Txt variant="caption" color={C.cobalt}>{(p.name ?? "?").slice(0, 1).toUpperCase()}</Txt>
              </View>
            ))}
            <Txt variant="caption" color={status === "conflict" || status === "error" ? C.red : C.muted} style={{ marginLeft: "auto" }}>{statusLine}</Txt>
          </View>
          {codeEditor}
          {status === "conflict" ? <Button title="Reload shared document" variant="outline" small onPress={reload} /> : null}
        </View>
      ) : tab === "notes" ? notesView : filesView}
    </View>
  );
}
