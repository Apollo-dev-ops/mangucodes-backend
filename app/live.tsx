import React, { useEffect, useState } from "react";
import { Platform, ScrollView, TextInput, View } from "react-native";

import { BackBar, Button, Card, EmptyState, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";
import { CommonsRail } from "@/components/commons-rail";
import { loadLiveRooms, recordLiveRoom, removeLiveRoom, clearLiveRooms, type LiveRoomEntry } from "@/lib/live-rooms";

// Web LiveKit (browser). Guarded so native bundles do not crash.
let LiveKitRoomWeb: any = null;
let VideoConferenceWeb: any = null;
if (Platform.OS === "web") {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const lk = require("@livekit/components-react");
    LiveKitRoomWeb = lk.LiveKitRoom;
    VideoConferenceWeb = lk.VideoConference;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("@livekit/components-styles");
  } catch {
    LiveKitRoomWeb = null;
    VideoConferenceWeb = null;
  }
}

// Native LiveKit (React Native). Guarded so web bundles do not crash.
let registerGlobalsNative: any = null;
let AudioSessionNative: any = null;
let LiveKitRoomNative: any = null;
let useTracksNative: any = null;
let VideoTrackNative: any = null;
let TrackNative: any = null;
let isTrackReferenceNative: any = null;
if (Platform.OS !== "web") {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const lk = require("@livekit/react-native");
    registerGlobalsNative = lk.registerGlobals;
    AudioSessionNative = lk.AudioSession;
    LiveKitRoomNative = lk.LiveKitRoom;
    useTracksNative = lk.useTracks;
    VideoTrackNative = lk.VideoTrack;
    isTrackReferenceNative = lk.isTrackReference;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const lc = require("livekit-client");
    TrackNative = lc.Track;
    try {
      if (typeof registerGlobalsNative === "function") registerGlobalsNative();
    } catch {
      // Ignore: registerGlobals is best-effort at module load.
    }
  } catch {
    registerGlobalsNative = null;
    AudioSessionNative = null;
    LiveKitRoomNative = null;
    useTracksNative = null;
    VideoTrackNative = null;
    TrackNative = null;
    isTrackReferenceNative = null;
  }
}

function NativeRoomView() {
  let tracks: any[] = [];
  if (useTracksNative) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    tracks = useTracksNative([TrackNative?.Source?.Camera, TrackNative?.Source?.ScreenShare].filter(Boolean));
  }
  return (
    <View style={{ flex: 1, gap: 8 }}>
      {tracks && tracks.length > 0 ? (
        tracks.map((track: any, index: number) =>
          isTrackReferenceNative && isTrackReferenceNative(track) ? (
            <VideoTrackNative key={track?.publication?.trackSid ?? index} trackRef={track} style={{ flex: 1, minHeight: 200, borderRadius: 12, overflow: "hidden" }} />
          ) : (
            <View key={index} style={{ flex: 1, minHeight: 200, borderRadius: 12, backgroundColor: "#000" }} />
          )
        )
      ) : (
        <View style={{ flex: 1, minHeight: 200, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: "#000" }}>
          <Txt variant="body" color="#fff">Connecting to room media…</Txt>
        </View>
      )}
    </View>
  );
}

function NativeRoom({ url, token, onDisconnected }: { url: string; token: string; onDisconnected: () => void }) {
  useEffect(() => {
    (async () => {
      try {
        if (AudioSessionNative && typeof AudioSessionNative.startAudioSession === "function") {
          await AudioSessionNative.startAudioSession();
        }
      } catch {
        // Audio session is best-effort; the room can still connect.
      }
    })();
    return () => {
      try {
        if (AudioSessionNative && typeof AudioSessionNative.stopAudioSession === "function") {
          AudioSessionNative.stopAudioSession();
        }
      } catch {
        // Ignore cleanup errors.
      }
    };
  }, []);

  if (!LiveKitRoomNative) {
    return (
      <EmptyState icon="radio" title="LiveKit client is not available." body="The native client could not be loaded." />
    );
  }

  return (
    <View style={{ flex: 1, minHeight: 480 }}>
      <LiveKitRoomNative
        serverUrl={url}
        token={token}
        connect={true}
        audio={true}
        video={true}
        onDisconnected={onDisconnected}
        onError={(e: any) => {
          // Surface native connection errors through the parent via onDisconnected fallback.
          console.warn("LiveKit native error", e?.message ?? e);
        }}
        style={{ flex: 1, minHeight: 480, borderRadius: 12, overflow: "hidden" }}
      >
        <NativeRoomView />
      </LiveKitRoomNative>
      <View style={{ marginTop: 12 }}>
        <Button title="Leave room" variant="outline" onPress={onDisconnected} />
      </View>
    </View>
  );
}

export default function LiveScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const status = trpc.voice.status.useQuery();
  const tokenMutation = trpc.voice.token.useMutation();
  const createMutation = trpc.liveRooms.create.useMutation();
  const joinMutation = trpc.liveRooms.join.useMutation();

  const [roomName, setRoomName] = useState("");
  const [mode, setMode] = useState<"join" | "create">("join");
  const [joinId, setJoinId] = useState("");
  const [joinPasscode, setJoinPasscode] = useState("");
  const [createName, setCreateName] = useState("");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [createPasscode, setCreatePasscode] = useState("");
  const [createdRoomId, setCreatedRoomId] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recentRooms, setRecentRooms] = useState<LiveRoomEntry[]>([]);

  useEffect(() => {
    let active = true;
    loadLiveRooms()
      .then((rooms) => {
        if (active) setRecentRooms(rooms);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const join = async (nameOverride?: string) => {
    const name = (nameOverride ?? roomName).trim();
    if (!name) return;
    setError(null);
    try {
      const res = await tokenMutation.mutateAsync({ room: name });
      setToken(res.token);
      setUrl(res.url);
      setJoined(true);
      setRoomName(res.room ?? name);
      const updated = await recordLiveRoom(res.room ?? name);
      setRecentRooms(updated);
    } catch (e: any) {
      setError(e?.message ?? "Could not join the room.");
    }
  };

  const leave = () => {
    setJoined(false);
    setToken(null);
    setUrl(null);
    setError(null);
  };

  const joinById = async (idOverride?: string) => {
    const id = (idOverride ?? joinId).trim();
    if (!id) return;
    setError(null);
    try {
      const res = await joinMutation.mutateAsync({ roomId: id, passcode: joinPasscode.trim() || undefined });
      setToken(res.token);
      setUrl(res.url);
      setJoined(true);
      setRoomName(res.room);
      const updated = await recordLiveRoom(res.room);
      setRecentRooms(updated);
    } catch (e: any) {
      setError(e?.message ?? "Could not join the room.");
    }
  };

  const createRoom = async () => {
    const name = createName.trim();
    if (!name) return;
    setError(null);
    setCreatedRoomId(null);
    try {
      const created = await createMutation.mutateAsync({
        name,
        visibility,
        passcode: visibility === "private" ? createPasscode.trim() || undefined : undefined,
      });
      setCreatedRoomId(created.roomId);
      const res = await joinMutation.mutateAsync({
        roomId: created.roomId,
        passcode: visibility === "private" ? createPasscode.trim() || undefined : undefined,
      });
      setToken(res.token);
      setUrl(res.url);
      setJoined(true);
      setRoomName(res.room);
      const updated = await recordLiveRoom(res.room);
      setRecentRooms(updated);
    } catch (e: any) {
      setError(e?.message ?? "Could not create the room.");
    }
  };

  const removeRecent = async (name: string) => {
    const updated = await removeLiveRoom(name);
    setRecentRooms(updated);
  };

  if (!user) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24, alignItems: "center" }}>
          <Txt variant="heading">Sign in to join live rooms</Txt>
        </View>
      </Screen>
    );
  }

  if (status.isLoading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <LoadingView label="Checking LiveKit" />
      </Screen>
    );
  }

  if (!status.data?.configured) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24 }}>
          <EmptyState
            icon="radio"
            title="Live rooms are not configured."
            body="Set LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET to enable voice and video rooms."
          />
        </View>
      </Screen>
    );
  }

  const nativeUnsupported = Platform.OS !== "web" && !LiveKitRoomNative;
  if (nativeUnsupported) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24 }}>
          <EmptyState
            icon="radio"
            title="Live rooms need a development build."
            body="Install the LiveKit native SDK in a development build to use audio and video on this device. Web is fully supported."
          />
        </View>
      </Screen>
    );
  }

  const webUnsupported = Platform.OS === "web" && (!LiveKitRoomWeb || !VideoConferenceWeb);
  if (webUnsupported) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24 }}>
          <EmptyState icon="radio" title="LiveKit client is not available." body="The web client could not be loaded." />
        </View>
      </Screen>
    );
  }

  const body = joined && token && url ? (
    Platform.OS === "web" ? (
      <View style={{ flex: 1, minHeight: 480 }}>
        <LiveKitRoomWeb
          serverUrl={url}
          token={token}
          connect={true}
          audio={true}
          video={true}
          onDisconnected={() => leave()}
          onError={(e: any) => setError(e?.message ?? "Connection failed.")}
          style={{ flex: 1, minHeight: 480, borderRadius: 12, overflow: "hidden" }}
        >
          <VideoConferenceWeb />
        </LiveKitRoomWeb>
        <View style={{ marginTop: 12 }}>
          <Button title="Leave room" variant="outline" onPress={leave} />
        </View>
      </View>
    ) : (
      <NativeRoom url={url} token={token} onDisconnected={leave} />
    )
  ) : (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 36 }}>
      <Txt variant="label" color={C.cobalt}>COMMONS</Txt>
      <Txt variant="display" level={1} style={{ marginTop: 4 }}>Live rooms.</Txt>
      <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>
        Join or create a voice and video room. Share the room name with others to meet there.
      </Txt>

      <Card style={{ marginTop: 16, padding: 14 }}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button title="Join room" variant={mode === "join" ? "primary" : "outline"} small onPress={() => setMode("join")} />
          <Button title="Create room" variant={mode === "create" ? "primary" : "outline"} small onPress={() => setMode("create")} />
        </View>

        {mode === "join" ? (
          <View style={{ marginTop: 12 }}>
            <Txt variant="bodyBold">Room ID</Txt>
            <TextInput
              value={joinId}
              onChangeText={setJoinId}
              placeholder="e.g. lr_a1b2c3d4"
              placeholderTextColor={C.faint}
              autoCapitalize="none"
              style={{ borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: C.white, marginTop: 8 }}
            />
            <Txt variant="bodyBold" style={{ marginTop: 10 }}>Passcode (if private)</Txt>
            <TextInput
              value={joinPasscode}
              onChangeText={setJoinPasscode}
              placeholder="Enter passcode"
              placeholderTextColor={C.faint}
              secureTextEntry
              style={{ borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: C.white, marginTop: 8 }}
            />
            <View style={{ marginTop: 10 }}>
              <Button title="Join" onPress={() => joinById()} loading={joinMutation.isPending} />
            </View>
          </View>
        ) : (
          <View style={{ marginTop: 12 }}>
            <Txt variant="bodyBold">Room name</Txt>
            <TextInput
              value={createName}
              onChangeText={setCreateName}
              placeholder="e.g. study-session-1"
              placeholderTextColor={C.faint}
              autoCapitalize="none"
              style={{ borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: C.white, marginTop: 8 }}
            />
            <Txt variant="bodyBold" style={{ marginTop: 10 }}>Visibility</Txt>
            <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
              <Button title="Public" variant={visibility === "public" ? "primary" : "outline"} small onPress={() => setVisibility("public")} />
              <Button title="Private" variant={visibility === "private" ? "primary" : "outline"} small onPress={() => setVisibility("private")} />
            </View>
            {visibility === "private" ? (
              <View style={{ marginTop: 10 }}>
                <Txt variant="bodyBold">Passcode</Txt>
                <TextInput
                  value={createPasscode}
                  onChangeText={setCreatePasscode}
                  placeholder="Choose a passcode"
                  placeholderTextColor={C.faint}
                  secureTextEntry
                  style={{ borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: C.ink, backgroundColor: C.white, marginTop: 8 }}
                />
              </View>
            ) : null}
            <View style={{ marginTop: 10 }}>
              <Button title="Create and join" onPress={() => createRoom()} loading={createMutation.isPending || joinMutation.isPending} />
            </View>
            {createdRoomId ? (
              <Txt variant="caption" color={C.cobalt} style={{ marginTop: 8 }}>
                Room created. Share this ID: {createdRoomId}
              </Txt>
            ) : null}
          </View>
        )}

        {error ? <Txt variant="caption" color={C.red} style={{ marginTop: 8 }}>{error}</Txt> : null}
      </Card>

      {recentRooms.length > 0 ? (
        <Card style={{ marginTop: 12, padding: 14 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Txt variant="bodyBold">Recent rooms</Txt>
            <Button title="Clear" variant="outline" small onPress={() => { clearLiveRooms().catch(() => {}); setRecentRooms([]); }} />
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
            {recentRooms.map((room) => (
              <View key={room.name} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Button
                  title={room.name}
                  variant="outline"
                  small
                  onPress={() => {
                    setRoomName(room.name);
                    join(room.name);
                  }}
                />
                <Button title="×" variant="outline" small onPress={() => removeRecent(room.name)} />
              </View>
            ))}
          </View>
          <Txt variant="caption" color={C.faint} style={{ marginTop: 8 }}>
            Tap a room to rejoin. Last joined dates are stored on this device.
          </Txt>
        </Card>
      ) : null}

      <Card style={{ marginTop: 12, padding: 14 }}>
        <Txt variant="bodyBold">How it works</Txt>
        <Txt variant="body" color={C.inkSoft} style={{ marginTop: 6 }}>
          Enter a room name and join. Anyone who uses the same name joins the same room. Use the controls to mute, toggle camera, share your screen or leave.
        </Txt>
      </Card>
    </ScrollView>
  );

  return (
    <Screen responsive={responsive}>
      <BackBar />
      {responsive.isDesktop ? (
        <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start", paddingHorizontal: 20, paddingTop: 8, flex: 1 }}>
          <View style={{ width: 240 }}>
            <CommonsRail />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>{body}</View>
        </View>
      ) : (
        body
      )}
    </Screen>
  );
}
