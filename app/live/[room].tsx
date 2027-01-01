import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, EmptyState, ErrorView, Field, LoadingView, Screen, Txt } from "@/components/kit";
import { RoomShell } from "@/components/live/room-shell";
import { RADIUS, SPACE } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { useColors } from "@/hooks/use-colors";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";
import { listLiveDevices, liveErrorMessage, mediaPermissionBlocked, openCameraPreview, openMicrophone, stopStream, watchMicLevel, type LiveDeviceLists } from "@/lib/live-devices";

/* LiveKit is loaded per platform so a browser bundle never pulls native code. */
let webLk: any = null;
if (Platform.OS === "web") {
  try { webLk = require("@livekit/components-react"); } catch { webLk = null; }
}
if (Platform.OS === "web" && webLk) {
  try { require("@livekit/components-styles"); } catch { /* styles are optional */ }
}
let lkClient: any = null;
if (Platform.OS === "web") {
  try { lkClient = require("livekit-client"); } catch { lkClient = null; }
}

let nativeLk: any = null;
if (Platform.OS !== "web") {
  try {
    nativeLk = require("@livekit/react-native");
    nativeLk?.registerGlobals?.();
  } catch {
    nativeLk = null;
  }
}
let nativeClient: any = null;
if (Platform.OS !== "web") {
  try { nativeClient = require("livekit-client"); } catch { nativeClient = null; }
}

type Participant = { userId: number; role: string; muted: boolean; cameraOn: boolean; handRaised: boolean; name?: string | null; joinedAt?: string | Date };
type JoinInfo = { token: string; url: string; room: string; roomId: string; name: string; conversationId: number | null; role: string };
type Mode = "meeting" | "presentation" | "code";
type RoomKind = "meeting" | "voice" | "study" | "pair";

function kindLabel(kind?: string | null) {
  if (kind === "voice") return "Voice room";
  if (kind === "study") return "Study room";
  if (kind === "pair") return "Pair programming";
  return "Meeting room";
}
type Layout = "gallery" | "speaker" | "focus";
type JoinDevices = { cameraId?: string; microphoneId?: string; speakerId?: string };

/** LiveKit capture and output options for the devices picked in the lobby. */
function liveMediaProps(
  info: JoinInfo,
  initialMedia: { muted: boolean; cameraOn: boolean },
  devices: JoinDevices,
) {
  const canPublish = info.role !== "audience";
  const audio = canPublish && !initialMedia.muted
    ? (devices.microphoneId ? { deviceId: devices.microphoneId } : true)
    : false;
  const video = canPublish && initialMedia.cameraOn
    ? (devices.cameraId ? { deviceId: devices.cameraId } : true)
    : false;
  const options: Record<string, unknown> = {};
  if (devices.microphoneId) options.audioCaptureDefaults = { deviceId: devices.microphoneId };
  if (devices.cameraId) options.videoCaptureDefaults = { deviceId: devices.cameraId };
  if (devices.speakerId) options.audioOutput = { deviceId: devices.speakerId };
  return { audio, video, options: Object.keys(options).length ? options : undefined };
}

function initials(name?: string | null) {
  return (name ?? "?").trim().slice(0, 2).toUpperCase();
}

function CardButton({ label, icon, active, danger, onPress, disabled, accessibilityLabel }: { label: string; icon: keyof typeof Feather.glyphMap; active?: boolean; danger?: boolean; onPress: () => void; disabled?: boolean; accessibilityLabel?: string }) {
  const C = useDesignColors();
  const responsive = useResponsive();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: !!active, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minWidth: responsive.isMobile ? 48 : 58,
        paddingVertical: 6,
        paddingHorizontal: responsive.isMobile ? 4 : 8,
        borderRadius: RADIUS.md,
        alignItems: "center",
        justifyContent: "center",
        gap: 3,
        borderWidth: 1,
        borderColor: danger ? C.error : active ? C.primary : C.line,
        backgroundColor: danger ? C.error : active ? C.accentSurface : pressed ? C.hover : C.surface,
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <Feather name={icon} size={18} color={danger ? C.onPrimary : active ? C.primary : C.ink} />
      <Txt variant="caption" color={danger ? C.onPrimary : active ? C.primary : C.ink}>{label}</Txt>
    </Pressable>
  );
}

/* ---------------------------------- Pre-join ---------------------------------- */

function Lobby({
  room,
  joining,
  error,
  onJoin,
}: {
  room: { name: string; topic?: string | null; visibility: string; kind?: string | null; participants: Participant[]; role: string };
  joining: boolean;
  error: string | null;
  onJoin: (options: { muted: boolean; cameraOn: boolean; passcode?: string; cameraId?: string; microphoneId?: string; speakerId?: string }) => void;
}) {
  const C = useDesignColors();
  const dark = useColors("dark");
  const responsive = useResponsive();
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(room.kind !== "voice" && Platform.OS === "web" && room.role !== "audience");
  const [devices, setDevices] = useState<LiveDeviceLists>({ cameras: [], microphones: [], speakers: [] });
  const [cameraId, setCameraId] = useState<string | undefined>();
  const [microphoneId, setMicrophoneId] = useState<string | undefined>();
  const [speakerId, setSpeakerId] = useState<string | undefined>();
  const [passcode, setPasscode] = useState("");
  const [level, setLevel] = useState(0);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const previewRef = useRef<MediaStream | null>(null);
  const micRef = useRef<MediaStream | null>(null);
  const videoEl = useRef<any>(null);
  const needsPasscode = room.visibility === "private";
  const canPublish = room.role !== "audience";

  const startCamera = useCallback(async (deviceId?: string) => {
    setPermissionError(null);
    stopStream(previewRef.current);
    previewRef.current = null;
    setCameraReady(false);
    try {
      const stream = await openCameraPreview(deviceId);
      if (!stream) {
        setCamOn(false);
        setPermissionError("No camera is available. You can join with audio only.");
        return;
      }
      previewRef.current = stream;
      if (videoEl.current && "srcObject" in videoEl.current) videoEl.current.srcObject = stream;
      setCameraReady(true);
      listLiveDevices().then(setDevices).catch(() => {});
    } catch (err) {
      setCamOn(false);
      setPermissionError(liveErrorMessage(err));
    }
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    listLiveDevices().then(setDevices).catch(() => {});
    mediaPermissionBlocked().then((blocked) => { if (blocked) setPermissionBlocked(true); }).catch(() => {});
    // An audience member cannot publish, so the page does not ask for the camera.
    if (room.role === "audience") return;
    const timer = setTimeout(() => { startCamera(); }, 0);
    return () => { clearTimeout(timer); stopStream(previewRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.role]);

  useEffect(() => {
    if (Platform.OS !== "web" || !micOn) {
      stopStream(micRef.current);
      micRef.current = null;
      return;
    }
    let stopMeter: (() => void) | undefined;
    let cancelled = false;
    openMicrophone(microphoneId).then((stream) => {
      if (cancelled) { stopStream(stream); return; }
      if (!stream) { setPermissionError("No microphone is available. You can still watch and type."); setMicOn(false); return; }
      micRef.current = stream;
      listLiveDevices().then(setDevices).catch(() => {});
      stopMeter = watchMicLevel(stream, setLevel);
    }).catch((err) => {
      setMicOn(false);
      setPermissionError(liveErrorMessage(err));
    });
    return () => { cancelled = true; stopMeter?.(); stopStream(micRef.current); micRef.current = null; };
  }, [micOn, microphoneId]);

  useEffect(() => {
    if (Platform.OS === "web" && previewRef.current && videoEl.current && "srcObject" in videoEl.current) {
      videoEl.current.srcObject = previewRef.current;
    }
  }, [cameraReady]);

  const toggleCamera = () => {
    if (Platform.OS !== "web") {
      setCamOn((value) => !value);
      return;
    }
    if (camOn) {
      setCamOn(false);
      stopStream(previewRef.current);
      previewRef.current = null;
      setCameraReady(false);
    } else {
      setCamOn(true);
      startCamera(cameraId);
    }
  };

  const join = () => {
    stopStream(previewRef.current);
    previewRef.current = null;
    stopStream(micRef.current);
    micRef.current = null;
    onJoin({ muted: !micOn, cameraOn: camOn && canPublish, passcode: needsPasscode ? passcode.trim() : undefined, cameraId, microphoneId, speakerId });
  };

  const preview = Platform.OS === "web" && camOn && cameraReady
    ? React.createElement("video" as any, {
        ref: videoEl,
        autoPlay: true,
        muted: true,
        playsInline: true,
        style: { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", transform: "scaleX(-1)" },
      })
    : (
      <View style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center" }}>
        <View style={{ width: 92, height: 92, borderRadius: 46, backgroundColor: C.accentSurface, alignItems: "center", justifyContent: "center" }}>
          <Txt variant="heading" color={C.primary}>{initials("You")}</Txt>
        </View>
        <Txt variant="caption" color={C.muted} style={{ marginTop: 10 }}>
          {Platform.OS !== "web" ? (camOn ? "Camera will start when you join." : "Camera is off. You can turn it on after joining.") : camOn ? "Starting camera…" : "Camera is off. You can turn it on after joining."}
        </Txt>
      </View>
    );

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: responsive.isMobile ? 16 : 28, paddingBottom: 40 }}>
        <View style={{ maxWidth: 780, width: "100%", alignSelf: "center" }}>
          <Txt variant="label" color={C.primary}>PRE-JOIN</Txt>
          <Txt variant="heading" style={{ marginTop: 4 }}>Ready to join?</Txt>
          <Txt variant="body" color={C.muted} style={{ marginTop: 4 }}>
            {room.name}{room.topic ? ` / ${room.topic}` : ""} / {kindLabel(room.kind)} / {room.participants.length} in the room
          </Txt>

          <View style={{ marginTop: 16, gap: 16 }}>
            <View style={{ aspectRatio: 16 / 10, borderRadius: RADIUS.lg, overflow: "hidden", backgroundColor: C.code, borderWidth: 1, borderColor: C.line }}>
              {preview}
              <View style={{ position: "absolute", left: 9, bottom: 9, backgroundColor: C.scrim, paddingHorizontal: 7, paddingVertical: 4, borderRadius: RADIUS.sm }}>
                <Txt variant="caption" color={C.onScrim}>You</Txt>
              </View>
              <View style={{ position: "absolute", left: 9, top: 9, backgroundColor: C.scrim, paddingHorizontal: 7, paddingVertical: 3, borderRadius: RADIUS.sm }}>
                <Txt variant="caption" color={dark.success}>{camOn ? "CAMERA PREVIEW" : "CAMERA OFF"}</Txt>
              </View>
            </View>

            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <CardButton label={micOn ? "Mic on" : "Mic off"} icon={micOn ? "mic" : "mic-off"} active={micOn} onPress={() => setMicOn((value) => !value)} />
              </View>
              <View style={{ flex: 1 }}>
                <CardButton label={camOn ? "Camera on" : "Camera off"} icon={camOn ? "video" : "video-off"} active={camOn} onPress={toggleCamera} />
              </View>
            </View>

            <View style={{ gap: 6 }}>
              <Txt variant="caption" color={C.muted}>MICROPHONE LEVEL</Txt>
              <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 3, height: 34, padding: 5, borderRadius: RADIUS.sm, backgroundColor: C.subtle, borderWidth: 1, borderColor: C.line }}>
                {Array.from({ length: 18 }, (_, index) => (
                  <View key={index} style={{ flex: 1, height: `${Math.max(6, Math.min(100, level * 100 * (0.5 + ((index % 5) / 5))))}%`, borderRadius: 2, backgroundColor: micOn && level > 0.02 ? C.green : C.line }} />
                ))}
              </View>
              <Txt variant="caption" color={C.muted}>{micOn ? "Speak to check your level." : "Microphone is muted."}</Txt>
            </View>

            {devices.cameras.length > 1 ? (
              <View style={{ gap: 5 }}>
                <Txt variant="caption" color={C.muted}>CAMERA</Txt>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {devices.cameras.map((device) => (
                    <Pressable key={device.deviceId} accessibilityRole="radio" accessibilityState={{ selected: cameraId === device.deviceId }} onPress={() => { setCameraId(device.deviceId); if (camOn) startCamera(device.deviceId); }} style={{ paddingHorizontal: 9, paddingVertical: 6, borderRadius: RADIUS.sm, borderWidth: 1, borderColor: cameraId === device.deviceId ? C.primary : C.line }}>
                      <Txt variant="caption" color={cameraId === device.deviceId ? C.primary : C.ink}>{device.label}</Txt>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            {devices.microphones.length > 1 ? (
              <View style={{ gap: 5 }}>
                <Txt variant="caption" color={C.muted}>MICROPHONE</Txt>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {devices.microphones.map((device) => (
                    <Pressable key={device.deviceId} accessibilityRole="radio" accessibilityState={{ selected: microphoneId === device.deviceId }} onPress={() => setMicrophoneId(device.deviceId)} style={{ paddingHorizontal: 9, paddingVertical: 6, borderRadius: RADIUS.sm, borderWidth: 1, borderColor: microphoneId === device.deviceId ? C.primary : C.line }}>
                      <Txt variant="caption" color={microphoneId === device.deviceId ? C.primary : C.ink}>{device.label}</Txt>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            {devices.speakers.length > 1 ? (
              <View style={{ gap: 5 }}>
                <Txt variant="caption" color={C.muted}>SPEAKER</Txt>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {devices.speakers.map((device) => (
                    <Pressable key={device.deviceId} accessibilityRole="radio" accessibilityState={{ selected: speakerId === device.deviceId }} onPress={() => setSpeakerId(device.deviceId)} style={{ paddingHorizontal: 9, paddingVertical: 6, borderRadius: RADIUS.sm, borderWidth: 1, borderColor: speakerId === device.deviceId ? C.primary : C.line }}>
                      <Txt variant="caption" color={speakerId === device.deviceId ? C.primary : C.ink}>{device.label}</Txt>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            {needsPasscode ? (
              <Field
                label="Room passcode"
                value={passcode}
                onChangeText={setPasscode}
                secureTextEntry
                placeholder="Enter the room passcode"
              />
            ) : null}

            {permissionBlocked ? (
              <View style={{ gap: SPACE.xs, borderWidth: 1, borderColor: C.amber, borderRadius: RADIUS.md, padding: SPACE.sm }}>
                <Txt variant="caption" color={C.ink}>
                  This site is blocked from using the camera and microphone. Open the site settings (lock icon) in the browser, allow Camera and Microphone, then reload the page.
                </Txt>
                {Platform.OS === "web" ? (
                  <Button title="Reload page" variant="outline" small onPress={() => { if (typeof window !== "undefined") window.location.reload(); }} />
                ) : null}
              </View>
            ) : permissionError ? (
              <Txt variant="caption" color={C.amber}>{permissionError}</Txt>
            ) : null}
            {error ? <Txt variant="caption" color={C.red}>{error}</Txt> : null}

            <Button title={joining ? "Joining…" : "Join room"} loading={joining} disabled={joining} onPress={join} />
            <Txt variant="caption" color={C.faint} style={{ textAlign: "center" }}>
              {canPublish ? "Your camera and microphone stay under your control." : "You are joining as audience. You can watch, chat and read notes."}
            </Txt>
          </View>
        </View>
      </ScrollView>
    </Screen>
  );
}

/* ------------------------------- Native room ------------------------------- */

function useRoomSession(
  info: JoinInfo,
  initialMedia: { muted: boolean; cameraOn: boolean },
  onLeave: () => void,
) {
  const [micOn, setMicOn] = useState(info.role !== "audience" && !initialMedia.muted);
  const [camOn, setCamOn] = useState(info.role !== "audience" && initialMedia.cameraOn);
  const [sharing, setSharing] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const heartbeat = trpc.live.heartbeat.useMutation();
  const leave = trpc.live.leave.useMutation();
  const roomQuery = trpc.live.get.useQuery({ roomId: info.roomId }, { refetchInterval: 15000 });
  const [heartbeatParticipants, setHeartbeatParticipants] = useState<Participant[] | null>(null);
  const participants = heartbeatParticipants ?? ((roomQuery.data?.participants as Participant[] | undefined) ?? []);
  const heartbeatRef = useRef(heartbeat);
  const mediaRef = useRef({ micOn, camOn, handRaised });

  useEffect(() => { heartbeatRef.current = heartbeat; }, [heartbeat]);
  useEffect(() => { mediaRef.current = { micOn, camOn, handRaised }; }, [micOn, camOn, handRaised]);

  useEffect(() => {
    const tick = () => {
      heartbeatRef.current.mutate(
        { roomId: info.roomId, muted: !mediaRef.current.micOn, cameraOn: mediaRef.current.camOn, handRaised: mediaRef.current.handRaised },
        { onSuccess: (data) => setHeartbeatParticipants(data.participants as Participant[]) },
      );
    };
    tick();
    const timer = setInterval(tick, 15000);
    return () => clearInterval(timer);
  }, [info.roomId]);

  const onHeartbeat = (state: { muted?: boolean; cameraOn?: boolean; handRaised?: boolean }) => {
    heartbeat.mutate({ roomId: info.roomId, ...state }, { onSuccess: (data) => setHeartbeatParticipants(data.participants as Participant[]) });
  };

  const cleanup = useCallback(() => {
    leave.mutate({ roomId: info.roomId });
    onLeave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info.roomId, onLeave]);

  return {
    micOn, setMicOn, camOn, setCamOn, sharing, setSharing, handRaised, setHandRaised,
    mediaError, setMediaError, participants, setParticipants: setHeartbeatParticipants,
    onHeartbeat, cleanup,
  };
}

function NativeInner(props: {
  info: JoinInfo;
  room: { name: string; topic?: string | null; communityId?: number | null; status: string; kind?: string | null };
  meId: number;
  participants: Participant[];
  setParticipants: (list: Participant[]) => void;
  micOn: boolean;
  setMicOn: (value: boolean) => void;
  camOn: boolean;
  setCamOn: (value: boolean) => void;
  handRaised: boolean;
  setHandRaised: (value: boolean) => void;
  sharing: boolean;
  setSharing: (value: boolean) => void;
  mediaError: string | null;
  setMediaError: (value: string | null) => void;
  onLeave: () => void;
  onHeartbeat: (state: { muted?: boolean; cameraOn?: boolean; handRaised?: boolean }) => void;
  microphoneId?: string;
  cameraId?: string;
}) {
  const {
    info, room, meId, participants, micOn, setMicOn, camOn, setCamOn,
    handRaised, setHandRaised, sharing, setSharing, mediaError, setMediaError, onLeave, onHeartbeat,
    microphoneId, cameraId,
  } = props;
  const hooks: any = nativeLk;
  const useTracks = hooks?.useTracks ?? (() => []);
  const useLocalParticipant = hooks?.useLocalParticipant ?? (() => null);
  const useConnectionState = hooks?.useConnectionState ?? (() => "connected");
  const Track = nativeClient?.Track;
  const tracks = useTracks(Track ? [Track.Source.Camera, Track.Source.ScreenShare] : []);
  const connectionState = useConnectionState();
  const local = useLocalParticipant();
  const localParticipant = local?.localParticipant;

  const toggleMic = (enabled: boolean) => {
    if (!localParticipant) {
      setMicOn(enabled);
      onHeartbeat({ muted: !enabled });
      return;
    }
    localParticipant
      .setMicrophoneEnabled(enabled, microphoneId ? { deviceId: microphoneId } : undefined)
      .then(() => { setMicOn(enabled); onHeartbeat({ muted: !enabled }); setMediaError(null); })
      .catch((error: unknown) => setMediaError(liveErrorMessage(error)));
  };

  const toggleCamera = (enabled: boolean) => {
    if (!localParticipant) {
      setCamOn(enabled);
      onHeartbeat({ cameraOn: enabled });
      return;
    }
    localParticipant
      .setCameraEnabled(enabled, cameraId ? { deviceId: cameraId } : undefined)
      .then(() => { setCamOn(enabled); onHeartbeat({ cameraOn: enabled }); setMediaError(null); })
      .catch((error: unknown) => setMediaError(liveErrorMessage(error)));
  };

  const toggleShare = (enabled: boolean) => {
    if (!localParticipant) {
      setMediaError("Screen sharing is not available on this device build.");
      return;
    }
    localParticipant.setScreenShareEnabled(enabled)
      .then(() => { setSharing(enabled); setMediaError(null); })
      .catch(() => setMediaError("Screen sharing needs a screen-capture build on Android. Audio and video still work."));
  };

  return (
    <RoomShell
      info={info}
      room={room}
      meId={meId}
      participants={participants}
      heartbeat={(state) => {
        if (state.muted !== undefined) setMicOn(!state.muted);
        if (state.cameraOn !== undefined) setCamOn(state.cameraOn);
        if (state.handRaised !== undefined) setHandRaised(state.handRaised);
        onHeartbeat(state);
      }}
      connectionState={connectionState}
      onLeave={onLeave}
      onToggleMic={toggleMic}
      onToggleCamera={toggleCamera}
      onToggleShare={toggleShare}
      micOn={micOn}
      camOn={camOn}
      handRaised={handRaised}
      sharing={sharing}
      canPublish={info.role !== "audience"}
      tracks={tracks}
      VideoTrack={nativeLk?.VideoTrack}
      mediaError={mediaError}
    />
  );
}

function NativeRoom({ info, room, meId, initialMedia, devices, onLeave }: { info: JoinInfo; room: { name: string; topic?: string | null; communityId?: number | null; status: string; kind?: string | null }; meId: number; initialMedia: { muted: boolean; cameraOn: boolean }; devices: JoinDevices; onLeave: () => void }) {
  const C = useDesignColors();
  const LiveKitRoom = nativeLk?.LiveKitRoom;
  const session = useRoomSession(info, initialMedia, onLeave);
  const media = liveMediaProps(info, initialMedia, devices);

  useEffect(() => {
    nativeLk?.AudioSession?.startAudioSession?.().catch?.(() => {});
    return () => {
      nativeLk?.AudioSession?.stopAudioSession?.().catch?.(() => {});
    };
  }, []);

  if (!LiveKitRoom || !nativeLk?.VideoTrack) {
    return (
      <Screen responsive={{ isMobile: true } as any}>
        <BackBar />
        <EmptyState icon="radio" title="Live video needs a development build." body="Install the app with the LiveKit native SDK to use audio and video on this device." action="Go back" onAction={onLeave} />
      </Screen>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <LiveKitRoom
        serverUrl={info.url}
        token={info.token}
        connect
        audio={media.audio}
        video={media.video}
        options={media.options}
        onDisconnected={session.cleanup}
        onError={(error: any) => session.setMediaError(error?.message ? liveErrorMessage(error) : "The media connection stopped. Try to reconnect.")}
        style={{ flex: 1 }}
      >
        <NativeInner {...session} info={info} room={room} meId={meId} onLeave={session.cleanup} microphoneId={devices.microphoneId} cameraId={devices.cameraId} />
      </LiveKitRoom>
    </View>
  );
}

/* -------------------------------- Web room shell ------------------------------- */

function WebInner({
  info, room, meId, participants, setParticipants, micOn, setMicOn, camOn, setCamOn,
  handRaised, setHandRaised, sharing, setSharing, mediaError, setMediaError, onLeave, onHeartbeat,
  microphoneId, cameraId,
}: {
  info: JoinInfo;
  room: { name: string; topic?: string | null; communityId?: number | null; status: string; kind?: string | null };
  meId: number;
  participants: Participant[];
  setParticipants: (list: Participant[]) => void;
  micOn: boolean;
  setMicOn: (value: boolean) => void;
  camOn: boolean;
  setCamOn: (value: boolean) => void;
  handRaised: boolean;
  setHandRaised: (value: boolean) => void;
  sharing: boolean;
  setSharing: (value: boolean) => void;
  mediaError: string | null;
  setMediaError: (value: string | null) => void;
  onLeave: () => void;
  onHeartbeat: (state: { muted?: boolean; cameraOn?: boolean; handRaised?: boolean }) => void;
  microphoneId?: string;
  cameraId?: string;
}) {
  const webLkHooks: any = webLk;
  const useTracks = webLkHooks?.useTracks ?? (() => []);
  const useLocalParticipant = webLkHooks?.useLocalParticipant ?? (() => null);
  const useConnectionState = webLkHooks?.useConnectionState ?? (() => "connected");
  const Track = lkClient?.Track;
  const tracks = useTracks(Track ? [Track.Source.Camera, Track.Source.ScreenShare] : [], { onlySubscribed: false });
  const connectionState = useConnectionState();
  const local = useLocalParticipant();
  const localParticipant = local?.localParticipant;
  const lkRoom = webLkHooks?.useRoomContext ? webLkHooks.useRoomContext() : null;
  const [audioBlocked, setAudioBlocked] = useState(false);

  useEffect(() => {
    if (!lkRoom) return;
    const update = () => setAudioBlocked(lkRoom.canPlaybackAudio === false);
    update();
    const event = lkClient?.RoomEvent?.AudioPlaybackStatusChanged;
    if (event) lkRoom.on?.(event, update);
    return () => { if (event) lkRoom.off?.(event, update); };
  }, [lkRoom]);

  const startAudio = () => {
    lkRoom?.startAudio?.().then(() => setAudioBlocked(false)).catch(() => {});
  };

  const toggleMic = (enabled: boolean) => {
    if (!localParticipant) {
      setMicOn(enabled);
      onHeartbeat({ muted: !enabled });
      return;
    }
    localParticipant
      .setMicrophoneEnabled(enabled, microphoneId ? { deviceId: microphoneId } : undefined)
      .then(() => { setMicOn(enabled); onHeartbeat({ muted: !enabled }); setMediaError(null); })
      .catch((error: unknown) => setMediaError(liveErrorMessage(error)));
  };

  const toggleCamera = (enabled: boolean) => {
    if (!localParticipant) {
      setCamOn(enabled);
      onHeartbeat({ cameraOn: enabled });
      return;
    }
    localParticipant
      .setCameraEnabled(enabled, cameraId ? { deviceId: cameraId } : undefined)
      .then(() => { setCamOn(enabled); onHeartbeat({ cameraOn: enabled }); setMediaError(null); })
      .catch((error: unknown) => setMediaError(liveErrorMessage(error)));
  };

  const toggleShare = (enabled: boolean) => {
    if (!localParticipant) return;
    localParticipant.setScreenShareEnabled(enabled)
      .then(() => { setSharing(enabled); setMediaError(null); })
      .catch((error: unknown) => setMediaError(liveErrorMessage(error)));
  };

  return (
    <RoomShell
      info={info}
      room={room}
      meId={meId}
      participants={participants}
      heartbeat={(state) => {
        if (state.muted !== undefined) setMicOn(!state.muted);
        if (state.cameraOn !== undefined) setCamOn(state.cameraOn);
        if (state.handRaised !== undefined) setHandRaised(state.handRaised);
        onHeartbeat(state);
      }}
      connectionState={connectionState}
      onLeave={onLeave}
      onToggleMic={toggleMic}
      onToggleCamera={toggleCamera}
      onToggleShare={toggleShare}
      micOn={micOn}
      camOn={camOn}
      handRaised={handRaised}
      sharing={sharing}
      canPublish={info.role !== "audience"}
      tracks={tracks}
      VideoTrack={webLk?.VideoTrack}
      mediaError={mediaError}
      audioBlocked={audioBlocked}
      onStartAudio={startAudio}
    />
  );
}

function WebRoom({ info, room, meId, initialMedia, devices, onLeave }: { info: JoinInfo; room: { name: string; topic?: string | null; communityId?: number | null; status: string; kind?: string | null }; meId: number; initialMedia: { muted: boolean; cameraOn: boolean }; devices: JoinDevices; onLeave: () => void }) {
  const C = useDesignColors();
  const LiveKitRoom = webLk?.LiveKitRoom;
  const RoomAudioRenderer = webLk?.RoomAudioRenderer;
  const session = useRoomSession(info, initialMedia, onLeave);
  const media = liveMediaProps(info, initialMedia, devices);

  if (!LiveKitRoom) {
    return <ErrorView message="The web media client could not load. Reload the page and try again." />;
  }

  return (
    <View style={{ flex: 1, minHeight: 0, backgroundColor: C.paper }}>
      <LiveKitRoom
        serverUrl={info.url}
        token={info.token}
        connect
        audio={media.audio}
        video={media.video}
        options={media.options}
        onDisconnected={session.cleanup}
        onError={(error: any) => session.setMediaError(error?.message ? liveErrorMessage(error) : "The media connection stopped. Try to reconnect.")}
        style={{ flex: 1, minHeight: 0 }}
      >
        {RoomAudioRenderer ? <RoomAudioRenderer /> : null}
        <WebInner {...session} info={info} room={room} meId={meId} onLeave={session.cleanup} microphoneId={devices.microphoneId} cameraId={devices.cameraId} />
      </LiveKitRoom>
    </View>
  );
}

/* ---------------------------------- Route ---------------------------------- */

export default function LiveRoomScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const params = useLocalSearchParams<{ room?: string }>();
  const roomId = Array.isArray(params.room) ? params.room[0] : params.room;
  const roomQuery = trpc.live.get.useQuery({ roomId: roomId ?? "" }, { enabled: Boolean(user && roomId), retry: 1 });
  const joinRoom = trpc.live.join.useMutation();
  const [joinInfo, setJoinInfo] = useState<JoinInfo | null>(null);
  const [initialMedia, setInitialMedia] = useState({ muted: true, cameraOn: false });
  const [joinDevices, setJoinDevices] = useState<JoinDevices>({});
  const [joinError, setJoinError] = useState<string | null>(null);
  const [left, setLeft] = useState(false);

  if (!user) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <EmptyState icon="lock" title="Sign in to join this room." action="Sign in" onAction={() => router.push("/welcome")} />
      </Screen>
    );
  }

  if (!roomId) {
    return <Screen responsive={responsive}><BackBar /><ErrorView message="This room link is not valid." /></Screen>;
  }

  if (roomQuery.isLoading) {
    return <Screen responsive={responsive}><BackBar /><LoadingView label="Loading room" /></Screen>;
  }

  if (roomQuery.isError) {
    const code = (roomQuery.error as any)?.data?.code;
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <ErrorView
          message={code === "FORBIDDEN" ? "You do not have access to this room." : code === "NOT_FOUND" ? "This room does not exist or was deleted." : "Could not load this room. Check your connection and try again."}
          onRetry={code === "FORBIDDEN" || code === "NOT_FOUND" ? undefined : () => roomQuery.refetch()}
        />
      </Screen>
    );
  }

  const room = roomQuery.data!;
  if (room.status !== "open") {
    return <Screen responsive={responsive}><BackBar /><EmptyState icon="slash" title="This room has ended." body="The host closed the room." action="Open Live Rooms" onAction={() => router.replace("/live")} /></Screen>;
  }

  if (joinInfo) {
    return (
      <View style={{ flex: 1, backgroundColor: C.paper }}>
        {Platform.OS === "web" ? (
          <WebRoom
            initialMedia={initialMedia}
            devices={joinDevices}
            info={joinInfo}
            room={{ name: room.name, topic: room.topic, communityId: room.communityId, status: room.status, kind: room.kind }}
            meId={user.id}
            onLeave={() => { setJoinInfo(null); setLeft(true); }}
          />
        ) : (
          <NativeRoom
            info={joinInfo}
            room={{ name: room.name, topic: room.topic, communityId: room.communityId, status: room.status, kind: room.kind }}
            meId={user.id}
            initialMedia={initialMedia}
            devices={joinDevices}
            onLeave={() => { setJoinInfo(null); setLeft(true); }}
          />
        )}
      </View>
    );
  }

  if (left) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 20, gap: 10 }}>
          <EmptyState icon="log-out" title={`You left ${room.name}.`} body="You can join again while the room is open." />
          <Button title="Rejoin room" onPress={() => { setLeft(false); roomQuery.refetch(); }} />
          <Button title="Open Live Rooms" variant="outline" onPress={() => router.replace("/live")} />
        </View>
      </Screen>
    );
  }

  return (
    <Lobby
      room={{ name: room.name, topic: room.topic, visibility: room.visibility, kind: room.kind, participants: room.participants as Participant[], role: room.role }}
      joining={joinRoom.isPending}
      error={joinError}
      onJoin={async ({ muted, cameraOn, passcode, cameraId, microphoneId, speakerId }) => {
        setJoinError(null);
        try {
          const result = await joinRoom.mutateAsync({ roomId: room.roomId, muted, cameraOn, passcode });
          setInitialMedia({ muted, cameraOn });
          setJoinDevices({ cameraId, microphoneId, speakerId });
          setJoinInfo(result as JoinInfo);
        } catch (error: any) {
          const code = error?.data?.code;
          setJoinError(
            code === "FORBIDDEN" ? "The passcode is not correct for this room." : code === "PRECONDITION_FAILED" ? error.message : "Could not join the room. Check your connection and try again.",
          );
        }
      }}
    />
  );
}
