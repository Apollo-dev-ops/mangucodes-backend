import { useResponsive } from "@/hooks/use-responsive";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Chip, Field, Screen, Txt } from "@/components/kit";
import { F, RADIUS } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { LANGUAGES } from "@/lib/starters";
import { trpc } from "@/lib/trpc";

const KINDS = [
  { value: "text", label: "Discussion" },
  { value: "question", label: "Question" },
  { value: "code", label: "Code" },
  { value: "project", label: "Project" },
] as const;

export default function NewPostScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const communities = trpc.community.communities.useQuery();
  const [kind, setKind] = useState<(typeof KINDS)[number]["value"]>("text");
  const [communityId, setCommunityId] = useState<number | undefined>(undefined);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tags, setTags] = useState("");
  const [code, setCode] = useState("");
  const [language, setLanguage] = useState("python");
  const [error, setError] = useState<string | null>(null);
  const create = trpc.community.createPost.useMutation();
  const attachmentsConfig = trpc.attachments.config.useQuery();
  const uploadAttachment = trpc.attachments.upload.useMutation();
  const [file, setFile] = useState<{ name: string; mimeType: string; size: number; base64: string } | null>(null);

  const pickFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["image/*", "video/*", "audio/*", "application/pdf", "text/plain", "text/markdown", "application/json", "application/zip"],
        copyToCacheDirectory: true,
        base64: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset?.base64) return setError("That file could not be read. Try another file.");
      const maxBytes = asset.mimeType?.startsWith("video/") || asset.mimeType?.startsWith("audio/") ? (attachmentsConfig.data?.maxMediaBytes ?? 30 * 1024 * 1024) : (attachmentsConfig.data?.maxBytes ?? 20 * 1024 * 1024);
      if (asset.size && asset.size > maxBytes) return setError(`Choose a file smaller than ${Math.round(maxBytes / (1024 * 1024))} MB.`);
      setFile({ name: asset.name, mimeType: asset.mimeType ?? "application/octet-stream", size: asset.size ?? 0, base64: asset.base64 });
    } catch {
      setError("The file picker is not available on this device.");
    }
  };

  const submit = async () => {
    setError(null);
    if (title.trim().length < 4) return setError("Give your post a clear title.");
    if (body.trim().length < 10) return setError("Add a little detail so people can help (at least 10 characters).");
    try {
      const result = await create.mutateAsync({
        title: title.trim(),
        body: body.trim(),
        kind,
        communityId,
        tags: tags.trim() || undefined,
        code: code.trim() || undefined,
        language: code.trim() ? language : undefined,
      });
      if (file) {
        try {
          await uploadAttachment.mutateAsync({
            targetType: "post",
            targetId: result.id,
            fileName: file.name,
            contentType: file.mimeType,
            dataBase64: file.base64,
          });
        } catch (uploadError) {
          setError(`Post published, but the file was not attached: ${uploadError instanceof Error ? uploadError.message : "upload failed"}`);
        }
      }
      utils.community.feed.invalidate();
      router.replace(`/post/${result.id}`);
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : "Could not publish your post.");
    }
  };

  if (!user) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24, alignItems: "center" }}>
          <Feather name="edit-3" size={24} color={C.faint} />
          <Txt variant="heading" style={{ marginTop: 10 }}>Sign in to post in The Lab</Txt>
          <Button title="Sign in to continue" onPress={() => router.push("/welcome")} style={{ marginTop: 16 }} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen responsive={responsive}>
      <BackBar right={<Txt variant="monoSm" color={C.faint}>NEW POST</Txt>} />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <Txt variant="label" color={C.cobalt}>THE LAB</Txt>
          <Txt variant="display" level={1} style={{ marginTop: 4 }}>Say something useful.</Txt>
          <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>
            Share a bug, a build log, a question or a resource. Include what you already tried.
          </Txt>

          <Txt variant="label" color={C.muted} style={{ marginTop: 22 }}>POST TYPE</Txt>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 8 }}>
            {KINDS.map((item) => (
              <Chip key={item.value} label={item.label} active={kind === item.value} onPress={() => setKind(item.value)} />
            ))}
          </View>

          <Txt variant="label" color={C.muted} style={{ marginTop: 18 }}>SPACE</Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, paddingVertical: 8, paddingRight: 20 }}>
            <Chip label="General" active={communityId === undefined} onPress={() => setCommunityId(undefined)} />
            {(communities.data ?? []).map((community) => (
              <Chip key={community.id} label={`${community.icon} ${community.name}`} active={communityId === community.id} onPress={() => setCommunityId(community.id)} />
            ))}
          </ScrollView>

          <View style={{ gap: 15, marginTop: 8 }}>
            <Field label="Title" value={title} onChangeText={setTitle} placeholder={kind === "question" ? "e.g. Why does my loop skip the last item?" : "What are you sharing?"} />
            <Field label="Body" value={body} onChangeText={setBody} placeholder="Context, what you tried, what happened. Markdown supported." multiline style={{ height: 160 }} />
            <Field label="Tags" value={tags} onChangeText={setTags} placeholder="python, robotics, beginner" hint="Comma-separated, up to three works best" />
          </View>

          <View style={{ marginTop: 18, padding: 13, borderWidth: 1, borderColor: C.line, borderRadius: RADIUS.md, backgroundColor: C.cream }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
              <Feather name="code" size={15} color={C.ink} />
              <Txt variant="bodyBold" style={{ flex: 1 }}>Attach a code snippet</Txt>
              <Txt variant="monoSm" color={C.faint}>OPTIONAL</Txt>
            </View>
            <Field label="Language" value={language} onChangeText={setLanguage} placeholder="python" autoCapitalize="none" style={{ marginTop: 8 }} hint={`Try: ${LANGUAGES.slice(0, 5).map((item) => item.value).join(", ")}`} />
            <Field label="Code" value={code} onChangeText={setCode} placeholder="Paste the smallest snippet that shows the problem" multiline style={{ height: 140, fontFamily: F.mono, fontSize: 12.5 }} />
          </View>

          <View style={{ marginTop: 18, padding: 13, borderWidth: 1, borderColor: C.line, borderRadius: RADIUS.md, backgroundColor: C.cream }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
              <Feather name="paperclip" size={15} color={C.ink} />
              <Txt variant="bodyBold" style={{ flex: 1 }}>Attach a file</Txt>
              <Txt variant="monoSm" color={C.faint}>OPTIONAL</Txt>
            </View>
            {attachmentsConfig.data && !attachmentsConfig.data.configured ? (
              <Txt variant="caption" color={C.muted} style={{ marginTop: 6 }}>
                File uploads are not switched on yet. An administrator must set the storage keys.
              </Txt>
            ) : (
              <>
                <Pressable onPress={pickFile} style={{ marginTop: 8, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: C.line, borderRadius: RADIUS.pill, paddingHorizontal: 12, paddingVertical: 8 }}>
                  <Feather name="upload" size={14} color={C.cobalt} />
                  <Txt variant="caption" color={C.ink}>{file ? "Change file" : "Choose file"}</Txt>
                </Pressable>
                {file ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 }}>
                    <Feather name="file" size={14} color={C.muted} />
                    <Txt variant="caption" color={C.ink} numberOfLines={1} style={{ flex: 1 }}>{file.name}</Txt>
                    <Pressable onPress={() => setFile(null)} hitSlop={8}>
                      <Feather name="x" size={14} color={C.red} />
                    </Pressable>
                  </View>
                ) : (
                  <Txt variant="caption" color={C.muted} style={{ marginTop: 6 }}>
                    Images, video, audio, PDF, text, JSON or ZIP. Images and documents up to 20 MB, video and audio up to 30 MB. Files wait for review before others can open them.
                  </Txt>
                )}
              </>
            )}
          </View>

          {error ? (
            <View style={{ marginTop: 14, backgroundColor: C.redSoft, borderRadius: RADIUS.md, padding: 12 }}>
              <Txt variant="caption" color={C.red}>{error}</Txt>
            </View>
          ) : null}

          <Button title="Publish to The Lab" variant="lime" icon="send" onPress={submit} loading={create.isPending} style={{ marginTop: 20 }} />
          <Txt variant="monoSm" color={C.faint} center style={{ marginTop: 10 }}>BE KIND. NO LEAKED EXAMS. NO SPAM.</Txt>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
