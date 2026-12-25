import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { Feather } from "@expo/vector-icons";
import { useRouter, useLocalSearchParams } from "expo-router";
import React, { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { BackBar, Button, Card, LoadingView, Screen, Segmented, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";

function presenceColor(p: string | undefined, C: any): string {
  switch (p) {
    case "online": return C.green ?? "#168B69";
    case "away": return C.amber ?? "#B77932";
    case "busy": return C.red ?? "#D34F5C";
    case "dnd": return C.red ?? "#D34F5C";
    default: return C.muted ?? "#8490A3";
  }
}

export default function CommonsProfileScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const targetId = params.id ? Number(params.id) : user?.id;
  const profile = trpc.commons.profiles.get.useQuery({ userId: targetId as number }, { enabled: Boolean(targetId) });
  const upsert = trpc.commons.profiles.upsert.useMutation({ onSuccess: () => profile.refetch() });
  const followMut = trpc.social.follow.useMutation();
  const createDirectMut = trpc.commons.conversations.createDirect.useMutation();
  const [messageError, setMessageError] = useState("");

  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [skills, setSkills] = useState("");
  const [presence, setPresence] = useState("online");
  const [editing, setEditing] = useState(false);

  const startEditing = () => {
    if (!profile.data) return;
    setUsername(profile.data.username);
    setBio(profile.data.bio ?? "");
    setSkills(profile.data.skills ?? "");
    setPresence(profile.data.presence ?? "online");
    setEditing(true);
  };

  if (profile.isLoading) return <Screen responsive={responsive}><BackBar /><LoadingView label="Loading profile" /></Screen>;

  const isSelf = user?.id === targetId;

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 36 }}>
        <Txt variant="label" color={C.cobalt}>COMMONS</Txt>
        <Txt variant="display" level={1} style={{ marginTop: 4 }}>Profile.</Txt>

        {profile.data ? (
          <Card style={{ marginTop: 16, padding: 16 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ width: 48, height: 48, borderRadius: 12, backgroundColor: C.cobaltSoft, alignItems: "center", justifyContent: "center" }}><Feather name="user" size={22} color={C.cobalt} /></View>
              <View style={{ flex: 1 }}>
                <Txt variant="heading">{profile.data.username}</Txt>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: presenceColor(profile.data.presence, C) }} />
                  <Txt variant="caption" color={C.muted}>{profile.data.presence}</Txt>
                </View>
              </View>
            </View>
            {profile.data.bio ? <Txt variant="body" style={{ marginTop: 12 }}>{profile.data.bio}</Txt> : null}
            {profile.data.skills ? <Txt variant="caption" color={C.muted} style={{ marginTop: 8 }}>Skills: {profile.data.skills}</Txt> : null}
          </Card>
        ) : (
          <Card style={{ marginTop: 16 }}><Txt variant="bodyBold">No Commons profile yet.</Txt></Card>
        )}

        {!isSelf && profile.data ? (
          <Card style={{ marginTop: 16, padding: 16 }}>
            <Txt variant="bodyBold">Connect</Txt>
            <View style={{ flexDirection: "row", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              <Button title="Follow" small variant="outline" icon="user-plus" onPress={async () => {
                try { await followMut.mutateAsync({ username: profile.data!.username }); } catch { /* ignore */ }
              }} />
              <Button title="Message" small icon="message-square" loading={createDirectMut.isPending} onPress={async () => {
                setMessageError("");
                try {
                  const res: any = await createDirectMut.mutateAsync({ userId: targetId as number });
                  if (res?.id) router.push(`/chat?id=${res.id}`);
                } catch (e: any) {
                  setMessageError(e?.message ?? "Could not start the conversation.");
                }
              }} />
              {messageError ? <Txt variant="caption" color={C.red} style={{ marginTop: 6 }}>{messageError}</Txt> : null}
            </View>
          </Card>
        ) : null}

        {isSelf ? (
          <Card style={{ marginTop: 16, padding: 16 }}>
            <Pressable onPress={editing ? () => setEditing(false) : startEditing}><Txt variant="bodyBold">{editing ? "Cancel" : "Edit profile"}</Txt></Pressable>
            {editing ? (
              <View style={{ gap: 8, marginTop: 10 }}>
                <TextInput value={username} onChangeText={setUsername} placeholder="Username" placeholderTextColor={C.faint} style={{ borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: C.white }} />
                <TextInput value={bio} onChangeText={setBio} placeholder="Bio" placeholderTextColor={C.faint} style={{ borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: C.white }} />
                <TextInput value={skills} onChangeText={setSkills} placeholder="Skills (comma-separated)" placeholderTextColor={C.faint} style={{ borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: C.white }} />
                <Segmented options={[{ value: "online", label: "Online" }, { value: "away", label: "Away" }, { value: "busy", label: "Busy" }, { value: "dnd", label: "DND" }, { value: "invisible", label: "Invisible" }]} value={presence} onChange={(v) => setPresence(v)} />
                <Button title="Save" small onPress={() => { if (username.trim()) upsert.mutate({ username: username.trim(), bio, skills, presence: presence as any }); setEditing(false); }} loading={upsert.isPending} />
              </View>
            ) : null}
          </Card>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
