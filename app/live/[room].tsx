import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Share, TextInput, View } from "react-native";

import { BackBar, Button, EmptyState, ErrorView, Field, LoadingView, Screen, Txt } from "@/components/kit";
import { SharedWorkspace, type WorkspaceTab } from "@/components/live/shared-workspace";
import { RoomChat } from "@/components/live/room-chat";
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
        borderColor: danger ? C.error : active ? C.cobalt : C.line,
        backgroundColor: danger ? C.error : active ? C.cobaltSoft : pressed ? C.hover : C.surface,
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <Feather name={icon} size={18} color={danger ? C.onPrimary : active ? C.cobalt : C.ink} />
      <Txt variant="caption" color={danger ? C.onPrimary : active ? C.cobalt : C.ink}>{label}</Txt>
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
        <View style={{ width: 92, height: 92, borderRadius: 46, backgroundColor: C.cobaltSoft, alignItems: "center", justifyContent: "center" }}>
          <Txt variant="heading" color={C.cobalt}>{initials("You")}</Txt>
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
          <Txt variant="label" color={C.cobalt}>PRE-JOIN</Txt>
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
                    <Pressable key={device.deviceId} accessibilityRole="radio" accessibilityState={{ selected: cameraId === device.deviceId }} onPress={() => { setCameraId(device.deviceId); if (camOn) startCamera(device.deviceId); }} style={{ paddingHorizontal: 9, paddingVertical: 6, borderRadius: RADIUS.sm, borderWidth: 1, borderColor: cameraId === device.deviceId ? C.cobalt : C.line }}>
                      <Txt variant="caption" color={cameraId === device.deviceId ? C.cobalt : C.ink}>{device.label}</Txt>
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
                    <Pressable key={device.deviceId} accessibilityRole="radio" accessibilityState={{ selected: microphoneId === device.deviceId }} onPress={() => setMicrophoneId(device.deviceId)} style={{ paddingHorizontal: 9, paddingVertical: 6, borderRadius: RADIUS.sm, borderWidth: 1, borderColor: microphoneId === device.deviceId ? C.cobalt : C.line }}>
                      <Txt variant="caption" color={microphoneId === device.deviceId ? C.cobalt : C.ink}>{device.label}</Txt>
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
                    <Pressable key={device.deviceId} accessibilityRole="radio" accessibilityState={{ selected: speakerId === device.deviceId }} onPress={() => setSpeakerId(device.deviceId)} style={{ paddingHorizontal: 9, paddingVertical: 6, borderRadius: RADIUS.sm, borderWidth: 1, borderColor: speakerId === device.deviceId ? C.cobalt : C.line }}>
                      <Txt variant="caption" color={speakerId === device.deviceId ? C.cobalt : C.ink}>{device.label}</Txt>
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

type ShellProps = {
  info: JoinInfo;
  room: { name: string; topic?: string | null; communityId?: number | null; status: string; kind?: string | null };
  meId: number;
  participants: Participant[];
  heartbeat: (state: { muted?: boolean; cameraOn?: boolean; handRaised?: boolean }) => void;
  connectionState: string;
  onLeave: () => void;
  onToggleMic: (enabled: boolean) => void;
  onToggleCamera: (enabled: boolean) => void;
  onToggleShare: (enabled: boolean) => void;
  micOn: boolean;
  camOn: boolean;
  handRaised: boolean;
  sharing: boolean;
  canPublish: boolean;
  tracks: any[];
  VideoTrack: any;
  mediaError: string | null;
  audioBlocked?: boolean;
  onStartAudio?: () => void;
};

function RoomShell(props: ShellProps) {
  const C = useDesignColors();
  const dark = useColors("dark");
  const responsive = useResponsive();
  const router = useRouter();
  const {
    info, room, meId, participants, heartbeat, connectionState, onLeave, onToggleMic, onToggleCamera,
    onToggleShare, micOn, camOn, handRaised, sharing, canPublish, tracks, VideoTrack, mediaError,
  } = props;
  const roomKind = (room.kind ?? "meeting") as RoomKind;
  const [mode, setMode] = useState<Mode>(roomKind === "pair" ? "code" : "meeting");
  const [layout, setLayout] = useState<Layout>(roomKind === "meeting" ? "gallery" : "speaker");
  const [tab, setTab] = useState<WorkspaceTab>(roomKind === "study" ? "notes" : "editor");
  const [focusSeconds, setFocusSeconds] = useState(25 * 60);
  const [focusRunning, setFocusRunning] = useState(false);
  const [chatOpen, setChatOpen] = useState(!responsive.isMobile);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const channelList = trpc.commons.channels.list.useQuery(
    { communityId: room.communityId ?? undefined },
    { enabled: Boolean(room.communityId) },
  );

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!focusRunning) return;
    const timer = setInterval(() => setFocusSeconds((value) => (value > 0 ? value - 1 : 0)), 1000);
    return () => clearInterval(timer);
  }, [focusRunning]);

  useEffect(() => {
    if (focusSeconds === 0 && focusRunning) setFocusRunning(false);
  }, [focusSeconds, focusRunning]);

  const byIdentity = useMemo(() => {
    const map = new Map<string, any>();
    for (const track of tracks) {
      const identity = track?.participant?.identity;
      const source = track?.source;
      const key = `${identity}:${source}`;
      if (!map.has(key)) map.set(key, track);
    }
    return map;
  }, [tracks]);

  const screenTrack = tracks.find((track: any) => track?.source === (lkClient?.Track?.Source?.ScreenShare));
  const activeSpeaker = participants.find((p) => {
    const ref = byIdentity.get(`${p.userId}:${lkClient?.Track?.Source?.Camera}`);
    return ref?.participant?.isSpeaking;
  });

  const stageParticipants = participants.length > 0
    ? participants
    : [{ userId: meId, role: info.role, muted: !micOn, cameraOn: camOn, handRaised, name: "You" }];

  const stageFor = (participant: Participant) => {
    const camera = byIdentity.get(`${participant.userId}:${lkClient?.Track?.Source?.Camera}`);
    const speaking = camera?.participant?.isSpeaking;
    return (
      <View
        key={participant.userId}
        style={{
          position: "relative",
          flex: 1,
          minWidth: responsive.isMobile ? 130 : 180,
          minHeight: responsive.isMobile ? 100 : 150,
          borderRadius: RADIUS.lg,
          overflow: "hidden",
          backgroundColor: C.code,
          borderWidth: 2,
          borderColor: speaking ? C.green : C.line,
        }}
      >
        {camera && VideoTrack ? (
          <VideoTrack trackRef={camera} style={{ width: "100%", height: "100%" } as any} />
        ) : (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
            <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: C.cobaltSoft, alignItems: "center", justifyContent: "center" }}>
              <Txt variant="bodyBold" color={C.cobalt}>{initials(participant.name)}</Txt>
            </View>
          </View>
        )}
        <View style={{ position: "absolute", left: 7, bottom: 7, flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: C.scrim, paddingHorizontal: 6, paddingVertical: 3, borderRadius: RADIUS.sm, maxWidth: "85%" }}>
          <Txt variant="caption" color={C.onScrim} numberOfLines={1}>{participant.userId === meId ? "You" : participant.name ?? `Member #${participant.userId}`}</Txt>
          {participant.role === "host" ? <Txt variant="caption" color={dark.warning}>HOST</Txt> : null}
          {participant.handRaised ? <Txt variant="caption" color={dark.warning}>RAISED</Txt> : null}
          <Feather name={participant.muted ? "mic-off" : "mic"} size={11} color={participant.muted ? dark.error : dark.success} />
        </View>
      </View>
    );
  };

  const stageTiles = useMemo(() => {
    let list = stageParticipants;
    if (layout === "focus" && activeSpeaker) list = [activeSpeaker];
    const sorted = activeSpeaker ? [activeSpeaker, ...list.filter((p) => p.userId !== activeSpeaker.userId)] : list;
    if (layout === "focus") return sorted.slice(0, 1);
    if (layout === "speaker") return sorted;
    return sorted;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageParticipants, layout, activeSpeaker?.userId]);

  const galleryColumns = responsive.isMobile ? 2 : layout === "speaker" ? 3 : stageParticipants.length <= 2 ? 2 : stageParticipants.length <= 4 ? 2 : 3;

  const meetingView = (
    <View style={{ flex: 1, minHeight: 0, gap: 8 }}>
      <View style={{ flex: 1, minHeight: 160 }}>
        {layout === "speaker" && stageTiles.length > 1 ? (
          <View style={{ flex: 1, gap: 8 }}>
            <View style={{ flex: 1, minHeight: 140 }}>{stageFor(stageTiles[0])}</View>
            <ScrollView horizontal contentContainerStyle={{ gap: 8 }} style={{ maxHeight: 92 }}>
              {stageTiles.slice(1).map((participant) => (
                <View key={participant.userId} style={{ width: 130, height: 84 }}>{stageFor(participant)}</View>
              ))}
            </ScrollView>
          </View>
        ) : (
          <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", gap: 8, alignContent: "stretch" }}>
            {stageTiles.map((participant) => (
              <View key={participant.userId} style={{ width: `${100 / galleryColumns - 1.5}%`, minHeight: 100, flexGrow: 1 }}>{stageFor(participant)}</View>
            ))}
          </View>
        )}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 4 }}>
        <Txt variant="caption" color={C.muted}>
          {layout === "gallery" ? "Gallery" : layout === "speaker" ? "Speaker" : "Focus"} view / {participants.length} participant{participants.length === 1 ? "" : "s"}
        </Txt>
        <Txt variant="caption" color={connectionState === "connected" ? C.green : connectionState === "reconnecting" ? C.amber : C.red}>
          {connectionState === "connected" ? "Connected" : connectionState === "reconnecting" ? "Reconnecting… controls stay available" : connectionState === "disconnected" ? "Disconnected" : "Connecting…"}
        </Txt>
      </View>

      <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: RADIUS.md, backgroundColor: C.surface, padding: 8, height: responsive.isMobile ? 148 : 176 }}>
        <SharedWorkspace roomId={info.roomId} tab={tab} onChangeTab={setTab} participants={participants} readOnly={info.role === "audience"} />
      </View>
    </View>
  );

  const screenPresenter = screenTrack?.participant?.name ?? "Someone";
  const presentationView = (
    <View style={{ flex: 1, minHeight: 0, flexDirection: responsive.isMobile ? "column" : "row", gap: 8 }}>
      <View style={{ flex: 1, minHeight: 160, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: C.line, overflow: "hidden", backgroundColor: C.code }}>
        <View style={{ paddingHorizontal: 10, paddingVertical: 7, flexDirection: "row", justifyContent: "space-between", gap: 8, borderBottomWidth: 1, borderBottomColor: C.line }}>
          <Txt variant="caption" color={C.ink} numberOfLines={1}>{screenTrack ? `${screenPresenter} is sharing a screen` : "No one is sharing"}</Txt>
          <Txt variant="caption" color={C.muted}>{sharing ? "You are sharing" : ""}</Txt>
        </View>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 8 }}>
          {screenTrack && VideoTrack ? (
            <VideoTrack trackRef={screenTrack} style={{ width: "100%", height: "100%" } as any} />
          ) : (
            <View style={{ alignItems: "center", gap: 10 }}>
              <Feather name="monitor" size={34} color={C.muted} />
              <Txt variant="caption" color={C.muted}>Start sharing to present your screen to the room.</Txt>
              <Button title={sharing ? "Stop sharing" : "Share screen"} variant="outline" small onPress={() => onToggleShare(!sharing)} disabled={!canPublish} />
            </View>
          )}
        </View>
      </View>
      <ScrollView horizontal={responsive.isMobile} style={responsive.isMobile ? { maxHeight: 84 } : { width: 140 }} contentContainerStyle={{ gap: 8, flexDirection: responsive.isMobile ? "row" : "column" }}>
        {stageParticipants.map((participant) => (
          <View key={participant.userId} style={{ width: responsive.isMobile ? 118 : 140, height: 78 }}>{stageFor(participant)}</View>
        ))}
      </ScrollView>
    </View>
  );

  const codeView = (
    <View style={{ flex: 1, minHeight: 0, borderWidth: 1, borderColor: C.line, borderRadius: RADIUS.md, backgroundColor: C.surface, padding: 10 }}>
      <SharedWorkspace roomId={info.roomId} tab={tab} onChangeTab={setTab} participants={participants} tall readOnly={info.role === "audience"} />
    </View>
  );

  const sidebar = (
    <View style={{ width: responsive.isMobile ? 260 : 214, gap: 12 }}>
      <View style={{ paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
        <Txt variant="caption" color={C.muted}>COMMUNITY ROOM</Txt>
        <Txt variant="bodyBold" style={{ marginTop: 3 }} numberOfLines={1}>{room.name}</Txt>
        <Txt variant="caption" color={C.muted} numberOfLines={1}>{room.topic ?? `Hosted by participant ${info.role === "host" ? "you" : ""}`}</Txt>
      </View>
      <View style={{ gap: 4 }}>
        <Txt variant="caption" color={C.muted}>IN THIS ROOM / {participants.length}</Txt>
        {participants.map((participant) => (
          <View key={participant.userId} style={{ flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 4 }}>
            <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: C.cobaltSoft, alignItems: "center", justifyContent: "center" }}>
              <Txt variant="caption" color={C.cobalt}>{initials(participant.name)}</Txt>
            </View>
            <Txt variant="caption" color={C.inkSoft} numberOfLines={1} style={{ flex: 1 }}>
              {participant.userId === meId ? "You" : participant.name ?? `Member #${participant.userId}`}
            </Txt>
            <Txt variant="caption" color={C.faint}>{participant.role === "host" ? "host" : participant.handRaised ? "raised" : participant.muted ? "muted" : ""}</Txt>
          </View>
        ))}
      </View>
      <View style={{ gap: 4 }}>
        <Txt variant="caption" color={C.muted}>ROOM RESOURCES</Txt>
        {([
          ["editor", "Shared editor", "code"],
          ["notes", "Session notes", "file-text"],
          ["files", "Shared files", "folder"],
        ] as const).map(([value, label, icon]) => (
          <Pressable key={value} accessibilityRole="button" onPress={() => { setMode("code"); setTab(value as WorkspaceTab); setSidebarOpen(false); }} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 7, paddingHorizontal: 6, borderRadius: RADIUS.sm }}>
            <Feather name={icon} size={14} color={C.muted} />
            <Txt variant="caption" color={C.inkSoft}>{label}</Txt>
          </Pressable>
        ))}
      </View>
      {room.communityId ? (
        <View style={{ gap: 4 }}>
          <Txt variant="caption" color={C.muted}>ROOM CHANNELS</Txt>
          {channelList.isLoading ? <Txt variant="caption" color={C.faint}>Loading…</Txt> : null}
          {(channelList.data ?? []).slice(0, 8).map((channel) => (
            <Pressable
              key={channel.id}
              accessibilityRole="button"
              onPress={() => { setSidebarOpen(false); router.push(`/channel?id=${channel.id}`); }}
              style={{ flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 5, paddingHorizontal: 6 }}
            >
              <Txt variant="caption" color={C.muted}>#</Txt>
              <Txt variant="caption" color={C.inkSoft} numberOfLines={1} style={{ flex: 1 }}>{channel.name}</Txt>
              {channel.visibility === "private" ? <Feather name="lock" size={10} color={C.muted} /> : null}
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: C.paper, minHeight: Platform.OS === "web" ? ("100dvh" as any) : 0 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: responsive.isMobile ? 12 : 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Room menu" onPress={() => setSidebarOpen((open) => !open)} style={{ padding: 4 }}>
          <Feather name="menu" size={20} color={C.ink} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="bodyBold" numberOfLines={1}>{room.name}</Txt>
          <Txt variant="caption" color={C.muted} numberOfLines={1}>{participants.length} participant{participants.length === 1 ? "" : "s"} / {info.role}</Txt>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: C.green }} />
          <Txt variant="caption" color={C.green}>LIVE</Txt>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Copy invite link"
          onPress={() => Share.share({ message: `Join ${room.name} on ManguCodes: /live/${info.roomId}` }).catch(() => {})}
          hitSlop={6}
        >
          <Feather name="link" size={18} color={C.inkSoft} />
        </Pressable>
      </View>

      <View style={{ flex: 1, flexDirection: "row", minHeight: 0 }}>
        {!responsive.isMobile && sidebarOpen ? <View style={{ padding: 12 }}>{sidebar}</View> : null}
        <View style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: "hidden", padding: responsive.isMobile ? 8 : 12, gap: 8 }}>
          {mediaError ? (
            <View style={{ padding: 8, borderRadius: RADIUS.sm, backgroundColor: C.errorSurface, flexDirection: "row", gap: 8, alignItems: "center" }}>
              <Txt variant="caption" color={C.red} style={{ flex: 1 }}>{mediaError}</Txt>
            </View>
          ) : null}
          {props.audioBlocked ? (
            <View style={{ padding: 8, borderRadius: RADIUS.sm, backgroundColor: C.subtle, borderWidth: 1, borderColor: C.line, flexDirection: "row", gap: 8, alignItems: "center" }}>
              <Txt variant="caption" color={C.ink} style={{ flex: 1 }}>The browser blocked room sound.</Txt>
              <Button title="Start audio" small onPress={() => props.onStartAudio?.()} />
            </View>
          ) : null}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <Txt variant="caption" color={C.muted}>{kindLabel(roomKind)}</Txt>
            <View style={{ flexDirection: "row", gap: 3, padding: 3, borderRadius: RADIUS.sm, backgroundColor: C.subtle }}>
              {(["meeting", "presentation", "code"] as const).map((value) => (
                <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: mode === value }} onPress={() => setMode(value)} style={{ paddingHorizontal: 9, paddingVertical: 6, borderRadius: 6, backgroundColor: mode === value ? C.surface : "transparent" }}>
                  <Txt variant="caption" color={mode === value ? C.ink : C.muted}>{value === "code" ? "Code" : value === "presentation" ? "Presentation" : "Meeting"}</Txt>
                </Pressable>
              ))}
            </View>
            {mode === "meeting" ? (
              <View style={{ flexDirection: "row", gap: 2 }}>
                {(["gallery", "speaker", "focus"] as const).map((value) => (
                  <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: layout === value }} onPress={() => setLayout(value)} style={{ paddingHorizontal: 7, paddingVertical: 5, borderRadius: 6, backgroundColor: layout === value ? C.cobaltSoft : "transparent" }}>
                    <Txt variant="caption" color={layout === value ? C.cobalt : C.muted}>{value}</Txt>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <View style={{ flex: 1 }} />
            <Pressable accessibilityRole="button" accessibilityLabel="Open room resources" onPress={() => setSidebarOpen((open) => !open)} style={{ padding: 5 }}>
              <Feather name="users" size={18} color={sidebarOpen ? C.cobalt : C.inkSoft} />
            </Pressable>
          </View>

          {roomKind === "study" ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, padding: 8, borderRadius: RADIUS.sm, backgroundColor: C.subtle, borderWidth: 1, borderColor: C.line }}>
              <Txt variant="bodyBold">{String(Math.floor(focusSeconds / 60)).padStart(2, "0")}:{String(focusSeconds % 60).padStart(2, "0")}</Txt>
              <Txt variant="caption" color={C.muted} style={{ flex: 1 }}>Focus session (25 minutes)</Txt>
              <Button title={focusRunning ? "Pause" : "Start"} small onPress={() => setFocusRunning((value) => !value)} accessibilityLabel={focusRunning ? "Pause focus timer" : "Start focus timer"} />
              <Button title="Reset" variant="outline" small onPress={() => { setFocusRunning(false); setFocusSeconds(25 * 60); }} accessibilityLabel="Reset focus timer" />
            </View>
          ) : null}
          {roomKind === "pair" ? (
            <Txt variant="caption" color={C.muted}>Pair mode opens the shared code editor and room chat by default.</Txt>
          ) : null}

          {mode === "meeting" ? meetingView : mode === "presentation" ? presentationView : codeView}
        </View>

        {chatOpen && !responsive.isMobile ? (
          <View style={{ width: 300, borderLeftWidth: 1, borderLeftColor: C.line, minHeight: 0 }}>
            <RoomChat conversationId={info.conversationId} participants={participants} meId={meId} onClose={() => setChatOpen(false)} />
          </View>
        ) : null}
      </View>

      {chatOpen && responsive.isMobile ? (
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: "70%", zIndex: 60, elevation: 12, borderTopLeftRadius: 16, borderTopRightRadius: 16, overflow: "hidden", borderWidth: 1, borderColor: C.line, backgroundColor: C.surface }}>
          <RoomChat conversationId={info.conversationId} participants={participants} meId={meId} onClose={() => setChatOpen(false)} />
        </View>
      ) : null}

      {sidebarOpen && responsive.isMobile ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close room menu"
          onPress={() => setSidebarOpen(false)}
          style={{ position: "absolute", inset: 0, zIndex: 55, elevation: 11, backgroundColor: C.scrimSoft }}
        >
          <View style={{ width: 270, height: "100%", backgroundColor: C.surface, padding: 12 }}>{sidebar}</View>
        </Pressable>
      ) : null}

      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 8, paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.surface, flexWrap: "wrap" }}>
        <CardButton label={micOn ? "Mute" : "Unmute"} icon={micOn ? "mic" : "mic-off"} active={micOn} disabled={!canPublish} onPress={() => onToggleMic(!micOn)} />
        <CardButton label={camOn ? "Camera" : "Start video"} icon={camOn ? "video" : "video-off"} active={camOn} disabled={!canPublish} onPress={() => onToggleCamera(!camOn)} />
        <CardButton label={sharing ? "Stop share" : "Share"} icon="monitor" active={sharing} disabled={!canPublish} onPress={() => onToggleShare(!sharing)} />
        <CardButton label={handRaised ? "Lower hand" : "Raise hand"} icon="thumbs-up" active={handRaised} onPress={() => { heartbeat({ handRaised: !handRaised }); setToast(handRaised ? "Hand lowered" : "Hand raised"); }} />
        <CardButton label="People" icon="users" active={sidebarOpen} onPress={() => setSidebarOpen((open) => !open)} />
        <CardButton label="Chat" icon="message-square" active={chatOpen} onPress={() => setChatOpen((open) => !open)} />
        <CardButton label="Leave" icon="log-out" danger onPress={onLeave} />
      </View>

      {toast ? (
        <View style={{ position: "absolute", bottom: 88, alignSelf: "center", paddingHorizontal: 14, paddingVertical: 8, borderRadius: RADIUS.sm, backgroundColor: C.ink }}>
          <Txt variant="caption" color={C.paper}>{toast}</Txt>
        </View>
      ) : null}
    </View>
  );
}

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

  if (!user && typeof window === "undefined") { 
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
            meId={user?.id ?? 0}
            onLeave={() => { setJoinInfo(null); setLeft(true); }}
          />
        ) : (
          <NativeRoom
            info={joinInfo}
            room={{ name: room.name, topic: room.topic, communityId: room.communityId, status: room.status, kind: room.kind }}
            meId={user?.id ?? 0}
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
