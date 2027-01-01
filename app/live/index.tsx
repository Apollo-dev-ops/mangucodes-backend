import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import { Txt } from "@/components/kit";
import { LiveButton } from "@/components/live/live-button";
import { useLivePalette } from "@/components/live/live-theme";
import { useAuth } from "@/hooks/use-auth";
import { useResponsive } from "@/hooks/use-responsive";
import { RADIUS } from "@/constants/design";
import { trpc } from "@/lib/trpc";
import { clearLiveRooms, loadLiveRooms, removeLiveRoom, type LiveRoomEntry } from "@/lib/live-rooms";

type RoomSummary = {
  roomId: string;
  name: string;
  topic?: string | null;
  visibility: "public" | "private";
  status: "open" | "closed";
  kind?: "meeting" | "voice" | "study" | "pair" | null;
};

const ROOM_KINDS = [
  { value: "meeting", label: "Meeting" },
  { value: "voice", label: "Voice" },
  { value: "study", label: "Study" },
  { value: "pair", label: "Pair" },
] as const;

function kindLabel(kind?: string | null) {
  if (kind === "voice") return "Voice";
  if (kind === "study") return "Study";
  if (kind === "pair") return "Pair coding";
  return "Meeting";
}

function RoomRow({ room, onOpen }: { room: RoomSummary; onOpen: () => void }) {
  const L = useLivePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open room ${room.name}`}
      onPress={onOpen}
      style={({ pressed }) => ({
        padding: 12,
        borderRadius: RADIUS.md,
        borderWidth: 1,
        borderColor: pressed ? L.accent : L.line,
        backgroundColor: pressed ? L.raised : L.panel,
        gap: 3,
        minHeight: 56,
        justifyContent: "center",
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <Txt variant="bodyBold" color={L.text} style={{ flex: 1, minWidth: 120 }} numberOfLines={1}>{room.name}</Txt>
        <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: RADIUS.sm, backgroundColor: L.raised }}>
          <Txt variant="label" color={L.textSoft}>{kindLabel(room.kind)}</Txt>
        </View>
        <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: RADIUS.sm, backgroundColor: room.visibility === "private" ? L.raised : L.accentFill }}>
          <Txt variant="label" color={room.visibility === "private" ? L.warning : L.onAccentFill}>{room.visibility === "private" ? "Private" : "Open"}</Txt>
        </View>
      </View>
      {room.topic ? <Txt variant="caption" color={L.muted} numberOfLines={1}>{room.topic}</Txt> : null}
    </Pressable>
  );
}

function PaletteButton({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const L = useLivePalette();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: active ? L.accent : L.line, backgroundColor: active ? L.raised : "transparent" }}
    >
      <Txt variant="caption" color={active ? L.text : L.muted} style={{ fontWeight: "700" }}>{label}</Txt>
    </Pressable>
  );
}

export default function LiveRoomsHub() {
  const L = useLivePalette();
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
  const [kind, setKind] = useState<"meeting" | "voice" | "study" | "pair">("meeting");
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
        kind,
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

  const inputStyle = { minHeight: 44, borderRadius: RADIUS.md, borderWidth: 1, borderColor: L.line, backgroundColor: L.bg, color: L.text, paddingHorizontal: 12, fontSize: 14, lineHeight: 20 };

  const roomList = (rooms: RoomSummary[], loading: boolean, error: unknown, empty: string, onRetry: () => void, onOpen: (room: RoomSummary) => void) => {
    if (loading) return <Txt variant="caption" color={L.muted} style={{ paddingVertical: 8 }}>Loading rooms…</Txt>;
    if (error) {
      return (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Txt variant="caption" color={L.muted}>Could not load rooms.</Txt>
          <LiveButton title="Try again" small onPress={onRetry} />
        </View>
      );
    }
    if (rooms.length === 0) return <Txt variant="caption" color={L.muted} style={{ paddingVertical: 8 }}>{empty}</Txt>;
    return (
      <View style={{ gap: 8 }}>
        {rooms.map((room) => <RoomRow key={room.roomId} room={room} onOpen={() => onOpen(room)} />)}
      </View>
    );
  };

  const openRoom = (room: RoomSummary) => router.push(`/live/${room.roomId}` as any);
  const mineRooms = (mine.data ?? []) as RoomSummary[];
  const publicList = (publicRooms.data ?? []) as RoomSummary[];

  const createCard = (
    <View style={{ padding: 16, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: L.line, backgroundColor: L.panel, gap: 10 }}>
      <Txt variant="h4" color={L.text}>Start a room</Txt>
      <TextInput value={name} onChangeText={setName} placeholder="Room name, for example System Design Jam" placeholderTextColor={L.muted} accessibilityLabel="Room name" style={inputStyle} />
      <TextInput value={topic} onChangeText={setTopic} placeholder="Topic (optional)" placeholderTextColor={L.muted} accessibilityLabel="Room topic" style={inputStyle} />
      <View style={{ gap: 5 }}>
        <Txt variant="label" color={L.muted}>Room kind</Txt>
        <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {ROOM_KINDS.map((item) => (
            <PaletteButton key={item.value} label={item.label} active={kind === item.value} onPress={() => setKind(item.value)} />
          ))}
        </View>
      </View>
      <View style={{ gap: 5 }}>
        <Txt variant="label" color={L.muted}>Visibility</Txt>
        <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          <PaletteButton label="Public" active={visibility === "public"} onPress={() => setVisibility("public")} />
          <PaletteButton label="Private (passcode)" active={visibility === "private"} onPress={() => setVisibility("private")} />
        </View>
      </View>
      {visibility === "private" ? (
        <TextInput value={passcode} onChangeText={setPasscode} placeholder="Room passcode (at least 4 characters)" placeholderTextColor={L.muted} accessibilityLabel="Room passcode" secureTextEntry style={inputStyle} />
      ) : null}
      {formError ? <Txt variant="caption" color={L.danger}>{formError}</Txt> : null}
      <LiveButton title="Create and open room" iconRight="arrow-right" variant="solid" onPress={onCreate} loading={create.isPending} />
    </View>
  );

  const mainColumn = (
    <>
      <View style={{ gap: 8 }}>
        <Txt variant="label" color={L.muted}>Open public rooms</Txt>
        {roomList(publicList, publicRooms.isLoading, publicRooms.isError, "No public rooms are open right now.", () => publicRooms.refetch(), openRoom)}
      </View>
      <View style={{ gap: 10 }}>
        <Txt variant="label" color={L.muted}>Start a room</Txt>
        {createCard}
      </View>
    </>
  );

  const asideColumn = (
    <>
      <View style={{ gap: 8 }}>
        <Txt variant="label" color={L.muted}>Your rooms</Txt>
        {roomList(mineRooms, mine.isLoading, mine.isError, "You have not joined a room yet.", () => mine.refetch(), openRoom)}
      </View>
      {recent.length > 0 ? (
        <View style={{ padding: 14, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: L.line, backgroundColor: L.panel, gap: 8 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <Txt variant="bodyBold" color={L.text}>Rooms on this device</Txt>
            <LiveButton title="Clear" small onPress={() => { clearLiveRooms().catch(() => {}); setRecent([]); }} />
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {recent.map((entry) => (
              <View key={entry.name} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <LiveButton title={entry.name} small onPress={() => router.push(`/live/${entry.name}` as any)} />
                <LiveButton title="Remove" small accessibilityLabel={`Remove ${entry.name} from this device`} onPress={() => removeLiveRoom(entry.name).then(setRecent).catch(() => {})} />
              </View>
            ))}
          </View>
        </View>
      ) : null}
      <View style={{ padding: 14, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: L.line, backgroundColor: L.panel, gap: 6 }}>
        <Txt variant="label" color={L.muted}>How live rooms work</Txt>
        <Txt variant="caption" color={L.textSoft}>
          Audio and video use LiveKit. Meeting rooms have a gallery, speaker and focus view. Presentation mode shares a screen with a filmstrip. Code mode gives the room a shared editor, files and chat. Nothing is recorded.
        </Txt>
      </View>
    </>
  );

  return (
    <View style={{ flex: 1, backgroundColor: L.bg, minHeight: responsive.isMobile ? undefined : ("100dvh" as any) }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: responsive.isMobile ? 10 : 16, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: L.line, backgroundColor: L.panel }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))}
          style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: RADIUS.md }}
        >
          <Feather name="arrow-left" size={20} color={L.text} />
        </Pressable>
        <Txt variant="bodyBold" color={L.text} style={{ flex: 1 }}>Live rooms</Txt>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, minHeight: 28, borderRadius: RADIUS.pill, backgroundColor: L.raised }}>
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: L.live }} />
          <Txt variant="label" color={L.text}>Live</Txt>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: responsive.isMobile ? 16 : 24, paddingBottom: 48, width: "100%", maxWidth: 1120, alignSelf: "center" }}>
        <View style={{ paddingTop: 18, paddingBottom: 18 }}>
          <Txt variant="label" color={L.accent}>VOICE, VIDEO AND PAIR CODING</Txt>
          <Txt variant="display" level={1} color={L.text} style={{ marginTop: 6 }}>
            Live rooms.
          </Txt>
          <Txt variant="body" color={L.textSoft} style={{ marginTop: 6, maxWidth: 560 }}>
            Pick a meeting room, a voice room, a study room with a focus timer, or a pair-programming room with the shared editor.
          </Txt>
          {user ? (
            <Txt variant="caption" color={L.muted} style={{ marginTop: 8 }}>
              {publicList.length} public room{publicList.length === 1 ? "" : "s"} open · {mineRooms.length} joined
            </Txt>
          ) : null}
        </View>

        {status.data && !status.data.configured ? (
          <View style={{ padding: 14, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: L.warning, backgroundColor: L.panel, marginBottom: 14, gap: 4 }}>
            <Txt variant="bodyBold" color={L.text}>Media server is not configured.</Txt>
            <Txt variant="caption" color={L.textSoft}>
              Ask an administrator to set LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET on the server. Rooms, notes, files and chat still work without it.
            </Txt>
          </View>
        ) : null}

        {!user ? (
          <View style={{ padding: 20, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: L.line, backgroundColor: L.panel, alignItems: "center", gap: 10 }}>
            <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: L.raised, alignItems: "center", justifyContent: "center" }}>
              <Feather name="lock" size={20} color={L.accent} />
            </View>
            <Txt variant="h4" color={L.text}>Sign in to use Live Rooms.</Txt>
            <Txt variant="caption" color={L.muted} style={{ textAlign: "center", maxWidth: 320 }}>
              Rooms are for signed-in club members.
            </Txt>
            <LiveButton title="Sign in" variant="solid" onPress={() => router.push("/welcome")} />
          </View>
        ) : responsive.isDesktop ? (
          <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start" }}>
            <View style={{ flex: 1.6, minWidth: 0, gap: 18 }}>{mainColumn}</View>
            <View style={{ flex: 1, minWidth: 280, maxWidth: 380, gap: 18 }}>{asideColumn}</View>
          </View>
        ) : (
          <View style={{ gap: 18 }}>{mainColumn}{asideColumn}</View>
        )}
      </ScrollView>
    </View>
  );
}
