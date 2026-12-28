import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { BackBar, Button, Card, EmptyState, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { CommonsRail } from "@/components/commons-rail";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";
import { clearLiveRooms, loadLiveRooms, removeLiveRoom, type LiveRoomEntry } from "@/lib/live-rooms";

type RoomSummary = {
  roomId: string;
  name: string;
  topic?: string | null;
  visibility: "public" | "private";
  status: "open" | "closed";
};

function RoomRow({ room, onOpen }: { room: RoomSummary; onOpen: () => void }) {
  const C = useDesignColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open room ${room.name}`}
      onPress={onOpen}
      style={({ pressed }) => ({
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: C.line,
        backgroundColor: pressed ? C.hover : C.surface,
        gap: 3,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Txt variant="bodyBold" style={{ flex: 1 }} numberOfLines={1}>{room.name}</Txt>
        <Txt variant="caption" color={room.visibility === "private" ? C.amber : C.green}>
          {room.visibility === "private" ? "Private" : "Open"}
        </Txt>
      </View>
      {room.topic ? <Txt variant="caption" color={C.muted} numberOfLines={1}>{room.topic}</Txt> : null}
    </Pressable>
  );
}

export default function LiveRoomsHub() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const status = trpc.voice.status.useQuery();
  const publicRooms = trpc.live.listPublic.useQuery(undefined, { enabled: Boolean(user) });
  const mine = trpc.live.listMine.useQuery(undefined, { enabled: Boolean(user) });
  const create = trpc.live.create.useMutation();

  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [passcode, setPasscode] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [recent, setRecent] = useState<LiveRoomEntry[]>([]);

  useEffect(() => {
    loadLiveRooms().then(setRecent).catch(() => {});
  }, []);

  const onCreate = async () => {
    setFormError(null);
    const trimmed = name.trim();
    if (!trimmed) {
      setFormError("Enter a room name.");
      return;
    }
    if (visibility === "private" && passcode.trim().length < 4) {
      setFormError("A private room needs a passcode of at least 4 characters.");
      return;
    }
    try {
      const room = await create.mutateAsync({
        name: trimmed,
        topic: topic.trim() || undefined,
        visibility,
        passcode: visibility === "private" ? passcode.trim() : undefined,
      });
      setName("");
      setTopic("");
      setPasscode("");
      mine.refetch();
      router.push(`/live/${room.roomId}` as any);
    } catch (error: any) {
      setFormError(error?.message ?? "Could not create the room.");
    }
  };

  if (!user) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <EmptyState icon="lock" title="Sign in to use Live Rooms." action="Sign in" onAction={() => router.push("/welcome")} />
      </Screen>
    );
  }

  const roomList = (
    <ScrollView contentContainerStyle={{ paddingHorizontal: responsive.isMobile ? 14 : 20, paddingBottom: 40, gap: 12 }}>
      <View>
        <Txt variant="label" color={C.cobalt}>COMMONS</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Live Rooms</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>
          Meet in a real room with audio, video, screen share, room chat and shared notes.
        </Txt>
      </View>

      {status.data && !status.data.configured ? (
        <Card style={{ padding: 14 }}>
          <Txt variant="bodyBold">Media server is not configured.</Txt>
          <Txt variant="body" color={C.muted} style={{ marginTop: 4 }}>
            Ask an administrator to set LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET on the server.
          </Txt>
        </Card>
      ) : null}

      <Card style={{ padding: 14, gap: 8 }}>
        <Txt variant="bodyBold">Start a room</Txt>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Room name, for example System Design Jam"
          placeholderTextColor={C.faint}
          accessibilityLabel="Room name"
          style={{ borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 9, color: C.ink, backgroundColor: C.subtle }}
        />
        <TextInput
          value={topic}
          onChangeText={setTopic}
          placeholder="Topic (optional)"
          placeholderTextColor={C.faint}
          accessibilityLabel="Room topic"
          style={{ borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 9, color: C.ink, backgroundColor: C.subtle }}
        />
        <View style={{ flexDirection: "row", gap: 8 }}>
          {(["public", "private"] as const).map((option) => (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityState={{ selected: visibility === option }}
              onPress={() => setVisibility(option)}
              style={{ flex: 1, padding: 9, borderRadius: 10, borderWidth: 1, alignItems: "center", borderColor: visibility === option ? C.cobalt : C.line, backgroundColor: visibility === option ? C.cobaltSoft : C.surface }}
            >
              <Txt variant="caption" color={visibility === option ? C.cobalt : C.ink}>{option === "public" ? "Public" : "Private (passcode)"}</Txt>
            </Pressable>
          ))}
        </View>
        {visibility === "private" ? (
          <TextInput
            value={passcode}
            onChangeText={setPasscode}
            placeholder="Room passcode (at least 4 characters)"
            placeholderTextColor={C.faint}
            secureTextEntry
            accessibilityLabel="Room passcode"
            style={{ borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 9, color: C.ink, backgroundColor: C.subtle }}
          />
        ) : null}
        {formError ? <Txt variant="caption" color={C.red}>{formError}</Txt> : null}
        <Button title="Create and open room" onPress={onCreate} loading={create.isPending} />
      </Card>

      <View style={{ gap: 8 }}>
        <Txt variant="bodyBold">Your rooms</Txt>
        {mine.isLoading ? <LoadingView label="Loading your rooms" /> : null}
        {mine.isError ? <ErrorView message="Could not load your rooms." onRetry={() => mine.refetch()} /> : null}
        {(mine.data ?? []).length === 0 && !mine.isLoading ? (
          <Txt variant="caption" color={C.muted}>You have not joined a room yet.</Txt>
        ) : (
          (mine.data ?? []).map((room) => <RoomRow key={room.roomId} room={room as RoomSummary} onOpen={() => router.push(`/live/${room.roomId}` as any)} />)
        )}
      </View>

      <View style={{ gap: 8 }}>
        <Txt variant="bodyBold">Open public rooms</Txt>
        {publicRooms.isLoading ? <LoadingView label="Loading rooms" /> : null}
        {publicRooms.isError ? <ErrorView message="Could not load public rooms." onRetry={() => publicRooms.refetch()} /> : null}
        {(publicRooms.data ?? []).length === 0 && !publicRooms.isLoading ? (
          <Txt variant="caption" color={C.muted}>No public rooms are open right now.</Txt>
        ) : (
          (publicRooms.data ?? []).map((room) => <RoomRow key={room.roomId} room={room as RoomSummary} onOpen={() => router.push(`/live/${room.roomId}` as any)} />)
        )}
      </View>

      {recent.length > 0 ? (
        <Card style={{ padding: 14, gap: 8 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Txt variant="bodyBold">Rooms on this device</Txt>
            <Button title="Clear" variant="outline" small onPress={() => { clearLiveRooms().catch(() => {}); setRecent([]); }} />
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {recent.map((entry) => (
              <View key={entry.name} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Button title={entry.name} variant="outline" small onPress={() => router.push(`/live/${entry.name}` as any)} />
                <Button title="×" variant="outline" small onPress={() => removeLiveRoom(entry.name).then(setRecent).catch(() => {})} />
              </View>
            ))}
          </View>
        </Card>
      ) : null}
    </ScrollView>
  );

  return (
    <Screen responsive={responsive}>
      <BackBar />
      {responsive.isDesktop ? (
        <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start", flex: 1, paddingTop: 8 }}>
          <View style={{ width: 240 }}><CommonsRail /></View>
          <View style={{ flex: 1, minWidth: 0 }}>{roomList}</View>
        </View>
      ) : (
        roomList
      )}
    </Screen>
  );
}
