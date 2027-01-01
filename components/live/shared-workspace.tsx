import { Feather } from "@expo/vector-icons";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, TextInput, View } from "react-native";

import { Txt } from "@/components/kit";
import { CodeEditor } from "@/components/code-editor";
import { LiveButton } from "@/components/live/live-button";
import { useLivePalette } from "@/components/live/live-theme";
import { RADIUS } from "@/constants/design";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";

type Participant = { userId: number; name?: string | null; role?: string };

export type WorkspaceTab = "editor" | "notes" | "files";

const HELP_LINE = "Commands: editor, notes, files, help.";

/**
 * Shared room workspace. The editor and notes use one versioned document, so a
 * stale tab cannot silently overwrite a newer save.
 * "compact" fits the meeting stage; "studio" is the full code mode with a file
 * explorer, tabs, minimap, command line, status bar and bottom panel.
 */
export function SharedWorkspace({
  roomId,
  tab,
  onChangeTab,
  participants,
  tall = false,
  readOnly = false,
  variant = "compact",
  connectionState = "connected",
}: {
  roomId: string;
  tab: WorkspaceTab;
  onChangeTab?: (tab: WorkspaceTab) => void;
  participants: Participant[];
  tall?: boolean;
  readOnly?: boolean;
  variant?: "compact" | "studio";
  connectionState?: string;
}) {
  const L = useLivePalette();
  const { isMobile } = useResponsive();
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
  const [command, setCommand] = useState("");
  const [commandReply, setCommandReply] = useState("");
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
  const fileList = files.data ?? [];
  const minimap = useMemo(() => {
    const rows = (draft ? draft.split("\n") : []).slice(0, 90);
    return rows.map((line, index) => ({ index, width: Math.min(100, Math.max(8, line.trim().length * 3)) }));
  }, [draft]);

  const codeEditor = (
    <CodeEditor
      value={draft}
      onChange={setDraft}
      readOnly={readOnly}
      minHeight={tall ? 320 : 120}
      accessibilityLabel="Shared room editor"
      placeholder={readOnly ? "Audience members can view this document." : "Write shared notes or code here…"}
      containerStyle={{ flex: 1, minHeight: tall ? 320 : 120, borderWidth: 0, backgroundColor: L.bg, borderRadius: RADIUS.md }}
      gutterStyle={{ color: L.muted, backgroundColor: L.bg, fontFamily: "JetBrainsMono_400Regular", fontSize: 13, lineHeight: 22 }}
      inputStyle={{ color: L.text, fontFamily: "JetBrainsMono_400Regular", fontSize: 13, lineHeight: 22 }}
    />
  );

  const statusLine = status === "saving" ? "Saving…" : status === "saved" ? "Saved" : status === "conflict" ? "Newer changes exist" : status === "error" ? "Save failed" : "Autosave on";
  const connectionText = connectionState === "connected" ? "Connected" : connectionState === "reconnecting" ? "Reconnecting" : connectionState === "disconnected" ? "Disconnected" : "Connecting";

  const runCommand = () => {
    const value = command.trim().replace(/^:/, "").toLowerCase();
    if (!value) return;
    if (value === "editor" || value === "notes" || value === "files") {
      onChangeTab?.(value as WorkspaceTab);
      setCommandReply(`Opened ${value === "editor" ? "notes.md" : value}.`);
    } else if (value === "help") {
      setCommandReply(HELP_LINE);
    } else {
      setCommandReply(`Unknown command "${value}". ${HELP_LINE}`);
    }
    setCommand("");
  };

  const notesView = (
    <View style={{ flex: 1, gap: 8, minHeight: tall ? 320 : 120 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Txt variant="bodyBold" color={L.text} style={{ flex: 1 }}>Session notes</Txt>
        <Txt variant="caption" color={status === "conflict" || status === "error" ? L.danger : L.muted}>{statusLine}</Txt>
      </View>
      {status === "conflict" ? (
        <View style={{ padding: 10, borderRadius: RADIUS.sm, backgroundColor: L.raised, gap: 6 }}>
          <Txt variant="caption" color={L.text}>Someone saved newer notes. Reload to see their changes. Your local text is kept until you reload.</Txt>
          <LiveButton title="Reload notes" small onPress={reload} />
        </View>
      ) : null}
      {error ? <Txt variant="caption" color={L.danger}>{error}</Txt> : null}
      <TextInput
        value={draft}
        onChangeText={setDraft}
        editable={!readOnly}
        multiline
        accessibilityLabel="Shared session notes"
        placeholder="Agree on decisions and next steps…"
        placeholderTextColor={L.muted}
        style={{ flex: 1, minHeight: tall ? 280 : 96, borderRadius: RADIUS.md, borderWidth: 1, borderColor: L.line, backgroundColor: L.bg, color: L.text, padding: 12, fontSize: 14, lineHeight: 21 }}
      />
      <Txt variant="caption" color={L.muted}>
        Version {version} · editors: {editors.map((p) => p.name ?? `#${p.userId}`).join(", ") || "only you"}
      </Txt>
    </View>
  );

  const filesView = (
    <View style={{ flex: 1, gap: 10, minHeight: tall ? 320 : 120 }}>
      <Txt variant="bodyBold" color={L.text}>Shared files</Txt>
      {files.isLoading ? <Txt variant="caption" color={L.muted}>Loading files…</Txt> : null}
      {files.isError ? (
        <Pressable onPress={() => files.refetch()} accessibilityRole="button">
          <Txt variant="caption" color={L.danger}>Could not load files. Tap to retry.</Txt>
        </Pressable>
      ) : null}
      <ScrollView style={{ maxHeight: tall ? 240 : 140 }} contentContainerStyle={{ gap: 8 }}>
        {fileList.map((file) => (
          <View key={file.id} style={{ padding: 10, borderRadius: RADIUS.sm, borderWidth: 1, borderColor: L.line, backgroundColor: L.raised, gap: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Feather name="file-text" size={14} color={L.accent} />
              <Txt variant="caption" color={L.text} style={{ flex: 1, fontWeight: "700" }} numberOfLines={1}>{file.fileName}</Txt>
              <Txt variant="caption" color={L.muted} numberOfLines={1}>{file.uploaderName ?? `Member #${file.uploadedBy}`}</Txt>
            </View>
            {file.externalUrl ? (
              <Pressable accessibilityRole="link" onPress={() => Linking.openURL(file.externalUrl!).catch(() => {})}>
                <Txt variant="caption" color={L.accent} numberOfLines={1}>{file.externalUrl}</Txt>
              </Pressable>
            ) : (
              <Txt variant="caption" color={L.textSoft} numberOfLines={2}>{file.content}</Txt>
            )}
            <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${file.fileName}`} onPress={() => removeFile.mutate({ roomId, fileId: file.id })} hitSlop={6} style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}>
              <Txt variant="caption" color={L.danger}>Remove</Txt>
            </Pressable>
          </View>
        ))}
        {!files.isLoading && fileList.length === 0 ? <Txt variant="caption" color={L.muted}>No shared files yet.</Txt> : null}
      </ScrollView>
      {!readOnly ? (
        <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: L.line, paddingTop: 8 }}>
          <TextInput
            value={fileName}
            onChangeText={setFileName}
            placeholder="File name, for example room-lifecycle.md"
            placeholderTextColor={L.muted}
            accessibilityLabel="Shared file name"
            style={{ minHeight: 44, borderRadius: RADIUS.md, borderWidth: 1, borderColor: L.line, backgroundColor: L.bg, color: L.text, paddingHorizontal: 12, fontSize: 14 }}
          />
          <TextInput
            value={fileContent}
            onChangeText={setFileContent}
            placeholder="File text"
            placeholderTextColor={L.muted}
            multiline
            accessibilityLabel="Shared file text"
            style={{ minHeight: 54, borderRadius: RADIUS.md, borderWidth: 1, borderColor: L.line, backgroundColor: L.bg, color: L.text, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, lineHeight: 20 }}
          />
          {fileError ? <Txt variant="caption" color={L.danger}>{fileError}</Txt> : null}
          <LiveButton
            title="Share file"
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

  if (variant === "compact") {
    return (
      <View style={{ flex: 1, minHeight: 0, gap: 8 }}>
        {onChangeTab ? (
          <View style={{ flexDirection: "row", gap: 2 }}>
            {(["editor", "notes", "files"] as const).map((value) => {
              const active = tab === value;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="tab"
                  accessibilityLabel={value === "editor" ? "Editor" : value === "notes" ? "Notes" : "Files"}
                  accessibilityState={{ selected: active }}
                  onPress={() => onChangeTab(value)}
                  style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 10, borderBottomWidth: 2, borderBottomColor: active ? L.accent : "transparent" }}
                >
                  <Txt variant="caption" color={active ? L.text : L.muted} style={{ fontWeight: "700" }}>
                    {value === "editor" ? "Editor" : value === "notes" ? "Notes" : "Files"}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
        ) : null}
        {tab === "editor" ? (
          <View style={{ flex: 1, gap: 6, minHeight: 0 }}>
            <View style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
              {editors.map((p) => (
                <View key={p.userId} style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: L.line, alignItems: "center", justifyContent: "center" }}>
                  <Txt variant="caption" color={L.text}>{(p.name ?? "?").slice(0, 1).toUpperCase()}</Txt>
                </View>
              ))}
              <Txt variant="caption" color={status === "conflict" || status === "error" ? L.danger : L.muted} style={{ marginLeft: "auto" }}>{lines} lines · {statusLine}</Txt>
            </View>
            {codeEditor}
            {status === "conflict" ? <LiveButton title="Reload shared document" small onPress={reload} /> : null}
          </View>
        ) : tab === "notes" ? notesView : filesView}
      </View>
    );
  }

  /* --------------------------- Studio (code mode) --------------------------- */

  const explorerItem = (label: string, icon: keyof typeof Feather.glyphMap, active: boolean, onPress: () => void, meta?: string) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={{ flexDirection: "row", alignItems: "center", gap: 7, minHeight: 44, paddingHorizontal: 8, borderRadius: RADIUS.sm, backgroundColor: active ? L.raised : "transparent" }}
    >
      <Feather name={icon} size={13} color={active ? L.accent : L.muted} />
      <Txt variant="caption" color={active ? L.text : L.textSoft} numberOfLines={1} style={{ flex: 1 }}>{label}</Txt>
      {meta ? <Txt variant="caption" color={L.muted}>{meta}</Txt> : null}
    </Pressable>
  );

  const editorTab = (value: WorkspaceTab, label: string) => {
    const active = tab === value;
    return (
      <Pressable
        key={value}
        accessibilityRole="tab"
        accessibilityLabel={label}
        accessibilityState={{ selected: active }}
        onPress={() => onChangeTab?.(value)}
        style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 12, borderTopWidth: 2, borderTopColor: active ? L.accent : "transparent", backgroundColor: active ? L.panel : "transparent" }}
      >
        <Feather name={value === "editor" ? "file-text" : value === "notes" ? "edit-3" : "folder"} size={12} color={active ? L.accent : L.muted} />
        <Txt variant="caption" color={active ? L.text : L.muted} style={{ fontWeight: "700" }}>{label}</Txt>
      </Pressable>
    );
  };

  const activeTabLabel = tab === "editor" ? "notes.md" : tab === "notes" ? "Session notes" : "Shared files";

  return (
    <View style={{ flex: 1, minHeight: 0, flexDirection: "row", backgroundColor: L.bg, borderRadius: RADIUS.md, borderWidth: 1, borderColor: L.line, overflow: "hidden" }}>
      {!isMobile ? (
        <View style={{ width: 190, borderRightWidth: 1, borderRightColor: L.line, backgroundColor: L.panel, paddingVertical: 8, paddingHorizontal: 6, gap: 1 }}>
          <Txt variant="label" color={L.muted} style={{ paddingHorizontal: 8, paddingBottom: 4 }}>Files</Txt>
          {explorerItem("notes.md", "file-text", tab === "editor" || tab === "notes", () => onChangeTab?.("editor"))}
          {fileList.map((file) => (
            <View key={file.id}>
              {explorerItem(file.fileName, "paperclip", tab === "files", () => onChangeTab?.("files"), file.uploaderName?.split(" ")[0])}
            </View>
          ))}
          {!files.isLoading && fileList.length === 0 ? (
            <Txt variant="caption" color={L.muted} style={{ paddingHorizontal: 8, paddingVertical: 6 }}>No shared files yet.</Txt>
          ) : null}
          <View style={{ flex: 1 }} />
          <Txt variant="label" color={L.muted} style={{ paddingHorizontal: 8, paddingBottom: 4 }}>Room</Txt>
          {explorerItem(`Participants (${participants.length})`, "users", false, () => onChangeTab?.("notes"))}
        </View>
      ) : null}

      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: L.panel, borderBottomWidth: 1, borderBottomColor: L.line, paddingRight: 8 }}>
          {editorTab("editor", "notes.md")}
          {editorTab("notes", "Notes")}
          {editorTab("files", `Files (${fileList.length})`)}
          <View style={{ flex: 1 }} />
          <Txt variant="caption" color={L.muted} numberOfLines={1}>{activeTabLabel}</Txt>
        </View>

        <View style={{ flex: 1, minHeight: 0, padding: isMobile ? 8 : 10, gap: 8 }}>
          {tab === "editor" ? (
            <View style={{ flex: 1, minHeight: 0, flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1, minWidth: 0 }}>{codeEditor}</View>
              {!isMobile ? (
                <View accessibilityElementsHidden style={{ width: 54, paddingVertical: 6, gap: 2, backgroundColor: L.panel, borderRadius: RADIUS.sm, paddingHorizontal: 5 }}>
                  {minimap.map((row) => (
                    <View key={row.index} style={{ height: 3, width: `${row.width}%`, borderRadius: 1, backgroundColor: row.width > 8 ? L.accent : L.line }} />
                  ))}
                </View>
              ) : null}
            </View>
          ) : tab === "notes" ? notesView : filesView}

          {status === "conflict" && tab === "editor" ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, padding: 8, borderRadius: RADIUS.sm, backgroundColor: L.raised }}>
              <Txt variant="caption" color={L.text} style={{ flex: 1 }}>Someone saved newer notes.</Txt>
              <LiveButton title="Reload" small onPress={reload} />
            </View>
          ) : null}
          {error ? <Txt variant="caption" color={L.danger}>{error}</Txt> : null}

          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 10, borderRadius: RADIUS.sm, borderWidth: 1, borderColor: L.line, backgroundColor: L.panel }}>
            <Txt variant="monoSm" color={L.accent}>&gt;</Txt>
            <TextInput
              value={command}
              onChangeText={setCommand}
              onSubmitEditing={runCommand}
              accessibilityLabel="Room command line"
              placeholder={commandReply || "Type a command, for example help"}
              placeholderTextColor={L.muted}
              autoCapitalize="none"
              autoCorrect={false}
              style={{ flex: 1, color: L.text, fontFamily: "JetBrainsMono_400Regular", fontSize: 12, lineHeight: 18, paddingVertical: 8 }}
            />
            <Txt variant="caption" color={L.muted} numberOfLines={1}>{commandReply ? "" : "↵"}</Txt>
          </View>
          {commandReply ? <Txt variant="caption" color={L.muted} numberOfLines={2}>{commandReply}</Txt> : null}

          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap", paddingHorizontal: 8, paddingVertical: 5, borderRadius: RADIUS.sm, backgroundColor: L.raised }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: connectionState === "connected" ? L.success : connectionState === "reconnecting" ? L.warning : L.danger }} />
              <Txt variant="monoSm" color={L.textSoft}>{connectionText}</Txt>
            </View>
            <Txt variant="monoSm" color={L.muted}>notes.md</Txt>
            <Txt variant="monoSm" color={L.muted}>{lines} lines</Txt>
            <Txt variant="monoSm" color={status === "conflict" || status === "error" ? L.danger : L.muted}>{statusLine}</Txt>
            <View style={{ flex: 1 }} />
            <Txt variant="monoSm" color={L.muted}>v{version} · {participants.length} in room</Txt>
          </View>

          <View style={{ borderTopWidth: 1, borderTopColor: L.line, paddingTop: 6 }}>
            <Txt variant="label" color={L.muted}>Shared files ({fileList.length})</Txt>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingTop: 5 }}>
              {fileList.length ? (
                fileList.slice(0, 8).map((file) => (
                  <Pressable
                    key={file.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Open shared files, ${file.fileName}`}
                    onPress={() => onChangeTab?.("files")}
                    style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 10, borderRadius: RADIUS.sm, backgroundColor: L.panel, borderWidth: 1, borderColor: L.line, flexShrink: 0 }}
                  >
                    <Feather name="paperclip" size={12} color={L.muted} />
                    <Txt variant="caption" color={L.textSoft} numberOfLines={1}>{file.fileName}</Txt>
                  </Pressable>
                ))
              ) : (
                <Txt variant="caption" color={L.muted} style={{ paddingVertical: 8 }}>No shared files yet.</Txt>
              )}
            </ScrollView>
          </View>
        </View>
      </View>
    </View>
  );
}
