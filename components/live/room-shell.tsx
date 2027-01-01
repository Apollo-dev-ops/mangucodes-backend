import { Feather } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, Share, View } from "react-native";

import { Txt } from "@/components/kit";
import { LiveButton } from "@/components/live/live-button";
import { useLivePalette } from "@/components/live/live-theme";
import { RoomChat } from "@/components/live/room-chat";
import { SharedWorkspace, type WorkspaceTab } from "@/components/live/shared-workspace";
import { RADIUS } from "@/constants/design";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";
import { useRouter } from "expo-router";

export type ShellParticipant = {
  userId: number;
  role: string;
  muted: boolean;
  cameraOn: boolean;
  handRaised: boolean;
  name?: string | null;
  joinedAt?: string | Date;
};

export type ShellJoinInfo = {
  token: string;
  url: string;
  room: string;
  roomId: string;
  name: string;
  conversationId: number | null;
  role: string;
};

export type RoomShellProps = {
  info: ShellJoinInfo;
  room: { name: string; topic?: string | null; communityId?: number | null; status: string; kind?: string | null };
  meId: number;
  participants: ShellParticipant[];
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

type Mode = "meeting" | "presentation" | "code";
type Layout = "gallery" | "speaker" | "focus";
type RoomKind = "meeting" | "voice" | "study" | "pair";

function kindLabel(kind?: string | null) {
  if (kind === "voice") return "Voice room";
  if (kind === "study") return "Study room";
  if (kind === "pair") return "Pair programming";
  return "Meeting room";
}

function initials(name?: string | null) {
  return (name ?? "?").trim().slice(0, 2).toUpperCase();
}

export function RoomShell(props: RoomShellProps) {
  const L = useLivePalette();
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
  const lkClient = useMemo(() => {
    if (Platform.OS === "web") {
      try { return require("livekit-client"); } catch { return null; }
    }
    try { return require("livekit-client"); } catch { return null; }
  }, []);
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

  const screenTrack = tracks.find((track: any) => track?.source === lkClient?.Track?.Source?.ScreenShare);
  const activeSpeaker = participants.find((p) => {
    const ref = byIdentity.get(`${p.userId}:${lkClient?.Track?.Source?.Camera}`);
    return ref?.participant?.isSpeaking;
  });

  const stageParticipants: ShellParticipant[] = participants.length > 0
    ? participants
    : [{ userId: meId, role: info.role, muted: !micOn, cameraOn: camOn, handRaised, name: "You" }];

  const stageFor = (participant: ShellParticipant) => {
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
          backgroundColor: L.bg,
          borderWidth: 2,
          borderColor: speaking ? L.accent : L.line,
        }}
      >
        {camera && VideoTrack ? (
          <VideoTrack trackRef={camera} style={{ width: "100%", height: "100%" } as any} />
        ) : (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
            <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: L.raised, alignItems: "center", justifyContent: "center" }}>
              <Txt variant="bodyBold" color={L.accent}>{initials(participant.name)}</Txt>
            </View>
          </View>
        )}
        <View style={{ position: "absolute", left: 7, bottom: 7, flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: L.scrim, paddingHorizontal: 6, paddingVertical: 3, borderRadius: RADIUS.sm, maxWidth: "85%" }}>
          <Txt variant="caption" color={L.onScrim} numberOfLines={1}>{participant.userId === meId ? "You" : participant.name ?? `Member #${participant.userId}`}</Txt>
          {participant.role === "host" ? <Txt variant="caption" color={L.warning}>HOST</Txt> : null}
          {participant.handRaised ? <Txt variant="caption" color={L.warning}>RAISED</Txt> : null}
          <Feather name={participant.muted ? "mic-off" : "mic"} size={11} color={participant.muted ? L.danger : L.success} />
        </View>
      </View>
    );
  };

  const stageTiles = useMemo(() => {
    let list = stageParticipants;
    if (layout === "focus" && activeSpeaker) list = [activeSpeaker];
    const sorted = activeSpeaker ? [activeSpeaker, ...list.filter((p) => p.userId !== activeSpeaker.userId)] : list;
    if (layout === "focus") return sorted.slice(0, 1);
    return sorted;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageParticipants, layout, activeSpeaker?.userId]);

  const galleryColumns = responsive.isMobile ? 2 : layout === "speaker" ? 3 : stageParticipants.length <= 2 ? 2 : stageParticipants.length <= 4 ? 2 : 3;
  const connectionTone = connectionState === "connected" ? L.success : connectionState === "reconnecting" ? L.warning : L.danger;

  const meetingView = (
    <View style={{ flex: 1, minHeight: 0, gap: 8 }}>
      <View style={{ flex: 1, minHeight: 160 }}>
        {layout === "speaker" && stageTiles.length > 1 ? (
          <View style={{ flex: 1, gap: 8 }}>
            <View style={{ flex: 1, minHeight: 140 }}>{stageFor(stageTiles[0])}</View>
            <ScrollView horizontal contentContainerStyle={{ gap: 8 }} style={{ maxHeight: 92 }}>
              {stageTiles.slice(1).map((participant) => (
                <View key={participant.userId} style={{ width: 130, height: 84, flexShrink: 0 }}>{stageFor(participant)}</View>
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
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          {(["gallery", "speaker", "focus"] as const).map((value) => {
            const active = layout === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityLabel={`${value} view`}
                accessibilityState={{ selected: active }}
                onPress={() => setLayout(value)}
                style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 10, borderRadius: RADIUS.sm, backgroundColor: active ? L.raised : "transparent", borderWidth: 1, borderColor: active ? L.accent : L.line }}
              >
                <Txt variant="caption" color={active ? L.text : L.muted}>{value === "gallery" ? "Gallery" : value === "speaker" ? "Speaker" : "Focus"}</Txt>
              </Pressable>
            );
          })}
          <Txt variant="caption" color={L.muted} style={{ marginLeft: 4 }}>
            {stageTiles.length} on stage
          </Txt>
        </View>
        <Txt variant="caption" color={connectionTone}>
          {connectionState === "connected" ? "Connected" : connectionState === "reconnecting" ? "Reconnecting… controls stay available" : connectionState === "disconnected" ? "Disconnected" : "Connecting…"}
        </Txt>
      </View>

      <View style={{ borderWidth: 1, borderColor: L.line, borderRadius: RADIUS.md, backgroundColor: L.panel, padding: 8, height: responsive.isMobile ? 156 : 184 }}>
        <SharedWorkspace roomId={info.roomId} tab={tab} onChangeTab={setTab} participants={participants} readOnly={info.role === "audience"} connectionState={connectionState} />
      </View>
    </View>
  );

  const screenPresenter = screenTrack?.participant?.name ?? "Someone";
  const presentationView = (
    <View style={{ flex: 1, minHeight: 0, flexDirection: responsive.isMobile ? "column" : "row", gap: 8 }}>
      <View style={{ flex: 1, minHeight: 160, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: L.line, overflow: "hidden", backgroundColor: L.panel }}>
        <View style={{ paddingHorizontal: 12, paddingVertical: 8, flexDirection: "row", justifyContent: "space-between", gap: 8, borderBottomWidth: 1, borderBottomColor: L.line }}>
          <Txt variant="caption" color={L.text} numberOfLines={1}>{screenTrack ? `${screenPresenter} is sharing a screen` : "No one is sharing"}</Txt>
          <Txt variant="caption" color={L.muted}>{sharing ? "You are sharing" : "Slide surface"}</Txt>
        </View>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 12, gap: 10 }}>
          {screenTrack && VideoTrack ? (
            <VideoTrack trackRef={screenTrack} style={{ width: "100%", height: "100%" } as any} />
          ) : (
            <>
              <View style={{ width: 52, height: 52, borderRadius: 14, backgroundColor: L.raised, alignItems: "center", justifyContent: "center" }}>
                <Feather name="monitor" size={24} color={L.accent} />
              </View>
              <Txt variant="caption" color={L.muted} style={{ textAlign: "center", maxWidth: 340 }}>Share your screen to present to the room. The filmstrip below shows everyone in the room.</Txt>
              <LiveButton title={sharing ? "Stop sharing" : "Share screen"} icon="monitor" small variant="solid" onPress={() => onToggleShare(!sharing)} disabled={!canPublish} />
            </>
          )}
        </View>
      </View>
      <View style={responsive.isMobile ? undefined : { width: 156 }}>
        <ScrollView horizontal={responsive.isMobile} style={responsive.isMobile ? { maxHeight: 92 } : undefined} contentContainerStyle={{ gap: 8, flexDirection: responsive.isMobile ? "row" : "column" }}>
          {stageParticipants.map((participant) => (
            <View key={participant.userId} style={{ width: responsive.isMobile ? 124 : 156, height: 86, flexShrink: 0 }}>{stageFor(participant)}</View>
          ))}
        </ScrollView>
      </View>
    </View>
  );

  const codeView = (
    <View style={{ flex: 1, minHeight: 0 }}>
      <SharedWorkspace roomId={info.roomId} tab={tab} onChangeTab={setTab} participants={participants} tall readOnly={info.role === "audience"} variant="studio" connectionState={connectionState} />
    </View>
  );

  const sidebar = (
    <View style={{ width: responsive.isMobile ? 264 : 224, gap: 12 }}>
      <View style={{ paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: L.line }}>
        <Txt variant="label" color={L.muted}>Community room</Txt>
        <Txt variant="bodyBold" color={L.text} style={{ marginTop: 3 }} numberOfLines={1}>{room.name}</Txt>
        <Txt variant="caption" color={L.muted} numberOfLines={2}>{room.topic ?? kindLabel(roomKind)}</Txt>
      </View>
      <View style={{ gap: 2 }}>
        <Txt variant="label" color={L.muted}>In this room ({participants.length})</Txt>
        {participants.map((participant) => (
          <View key={participant.userId} style={{ flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 5 }}>
            <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: L.raised, alignItems: "center", justifyContent: "center" }}>
              <Txt variant="caption" color={L.accent} style={{ fontSize: 10 }}>{initials(participant.name)}</Txt>
            </View>
            <Txt variant="caption" color={L.textSoft} numberOfLines={1} style={{ flex: 1 }}>
              {participant.userId === meId ? "You" : participant.name ?? `Member #${participant.userId}`}
            </Txt>
            <Txt variant="caption" color={L.muted}>{participant.role === "host" ? "host" : participant.handRaised ? "raised" : participant.muted ? "muted" : ""}</Txt>
          </View>
        ))}
      </View>
      <View style={{ gap: 2 }}>
        <Txt variant="label" color={L.muted}>Room resources</Txt>
        {([
          ["editor", "Shared editor", "code"],
          ["notes", "Session notes", "file-text"],
          ["files", "Shared files", "folder"],
        ] as const).map(([value, label, icon]) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={() => { setMode("code"); setTab(value as WorkspaceTab); setSidebarOpen(false); }}
            style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 8, borderRadius: RADIUS.sm }}
          >
            <Feather name={icon} size={14} color={L.accent} />
            <Txt variant="caption" color={L.textSoft}>{label}</Txt>
          </Pressable>
        ))}
      </View>
      {room.communityId ? (
        <View style={{ gap: 2 }}>
          <Txt variant="label" color={L.muted}>Room channels</Txt>
          {channelList.isLoading ? <Txt variant="caption" color={L.muted}>Loading…</Txt> : null}
          {(channelList.data ?? []).slice(0, 8).map((channel) => (
            <Pressable
              key={channel.id}
              accessibilityRole="button"
              accessibilityLabel={`Open channel ${channel.name}`}
              onPress={() => { setSidebarOpen(false); router.push(`/channel?id=${channel.id}`); }}
              style={{ flexDirection: "row", alignItems: "center", gap: 7, minHeight: 44, paddingHorizontal: 8 }}
            >
              <Txt variant="caption" color={L.muted}>#</Txt>
              <Txt variant="caption" color={L.textSoft} numberOfLines={1} style={{ flex: 1 }}>{channel.name}</Txt>
              {channel.visibility === "private" ? <Feather name="lock" size={10} color={L.muted} /> : null}
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );

  const modeTab = (value: Mode, label: string) => {
    const active = mode === value;
    return (
      <Pressable
        key={value}
        accessibilityRole="tab"
        accessibilityLabel={label}
        accessibilityState={{ selected: active }}
        onPress={() => setMode(value)}
        style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 12, borderRadius: RADIUS.pill, backgroundColor: active ? L.raised : "transparent" }}
      >
        <Txt variant="caption" color={active ? L.text : L.muted} style={{ fontWeight: "700" }}>{label}</Txt>
      </Pressable>
    );
  };

  const dockButton = (label: string, icon: keyof typeof Feather.glyphMap, onPress: () => void, options?: { active?: boolean; danger?: boolean; disabled?: boolean; accessibilityLabel?: string }) => {
    const active = Boolean(options?.active);
    const danger = Boolean(options?.danger);
    const fg = danger ? L.bg : active ? L.accent : L.textSoft;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={options?.accessibilityLabel ?? label}
        accessibilityState={{ selected: active, disabled: Boolean(options?.disabled) }}
        disabled={options?.disabled}
        onPress={onPress}
        style={({ pressed }) => [
          {
            minWidth: responsive.isMobile ? 48 : 60,
            minHeight: 52,
            paddingHorizontal: responsive.isMobile ? 6 : 10,
            paddingVertical: 4,
            borderRadius: RADIUS.md,
            alignItems: "center",
            justifyContent: "center",
            gap: 2,
            backgroundColor: danger ? L.danger : active ? L.raised : "transparent",
            opacity: options?.disabled ? 0.4 : 1,
          },
          pressed && { opacity: 0.78 },
        ]}
      >
        <Feather name={icon} size={18} color={fg} />
        <Txt variant="caption" color={fg} style={{ fontSize: 11, lineHeight: 14 }}>{label}</Txt>
      </Pressable>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: L.bg, minHeight: Platform.OS === "web" ? ("100dvh" as any) : 0 }}>
      {/* Room bar */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: responsive.isMobile ? 10 : 16, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: L.line, backgroundColor: L.panel }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Room menu" onPress={() => setSidebarOpen((open) => !open)} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: RADIUS.md }}>
          <Feather name="menu" size={20} color={L.text} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="bodyBold" color={L.text} numberOfLines={1}>{room.name}</Txt>
          <Txt variant="caption" color={L.muted} numberOfLines={1}>
            {kindLabel(roomKind)} · {participants.length} participant{participants.length === 1 ? "" : "s"} · {info.role}
          </Txt>
        </View>
        {!responsive.isMobile ? (
          <View accessibilityRole="tablist" style={{ flexDirection: "row", gap: 2, padding: 3, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: L.line, backgroundColor: L.bg }}>
            {modeTab("meeting", "Meeting")}
            {modeTab("presentation", "Presentation")}
            {modeTab("code", "Code")}
          </View>
        ) : null}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, minHeight: 28, borderRadius: RADIUS.pill, backgroundColor: L.raised }}>
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: L.live }} />
          <Txt variant="label" color={L.text}>Live</Txt>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Copy invite link"
          onPress={() => Share.share({ message: `Join ${room.name} on ManguCodes: /live/${info.roomId}` }).catch(() => {})}
          style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: RADIUS.md }}
        >
          <Feather name="link" size={18} color={L.textSoft} />
        </Pressable>
      </View>

      {responsive.isMobile ? (
        <View accessibilityRole="tablist" style={{ flexDirection: "row", gap: 2, padding: 4, borderBottomWidth: 1, borderBottomColor: L.line, backgroundColor: L.panel }}>
          {modeTab("meeting", "Meeting")}
          {modeTab("presentation", "Presentation")}
          {modeTab("code", "Code")}
        </View>
      ) : null}

      <View style={{ flex: 1, flexDirection: "row", minHeight: 0 }}>
        {!responsive.isMobile && sidebarOpen ? (
          <ScrollView style={{ borderRightWidth: 1, borderRightColor: L.line, backgroundColor: L.panel }} contentContainerStyle={{ padding: 12 }}>{sidebar}</ScrollView>
        ) : null}
        <View style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: "hidden", padding: responsive.isMobile ? 8 : 12, gap: 8 }}>
          {mediaError ? (
            <View style={{ padding: 10, borderRadius: RADIUS.sm, backgroundColor: L.raised, borderWidth: 1, borderColor: L.danger, flexDirection: "row", gap: 8, alignItems: "center" }}>
              <Feather name="alert-circle" size={14} color={L.danger} />
              <Txt variant="caption" color={L.text} style={{ flex: 1 }}>{mediaError}</Txt>
            </View>
          ) : null}
          {props.audioBlocked ? (
            <View style={{ padding: 8, borderRadius: RADIUS.sm, backgroundColor: L.raised, borderWidth: 1, borderColor: L.line, flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <Txt variant="caption" color={L.text} style={{ flex: 1, minWidth: 140 }}>The browser blocked room sound.</Txt>
              <LiveButton title="Start audio" small variant="solid" onPress={() => props.onStartAudio?.()} />
            </View>
          ) : null}

          {roomKind === "study" ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, padding: 8, borderRadius: RADIUS.sm, backgroundColor: L.panel, borderWidth: 1, borderColor: L.line, flexWrap: "wrap" }}>
              <Txt variant="h4" color={L.text}>{String(Math.floor(focusSeconds / 60)).padStart(2, "0")}:{String(focusSeconds % 60).padStart(2, "0")}</Txt>
              <Txt variant="caption" color={L.muted} style={{ flex: 1, minWidth: 130 }}>Focus session (25 minutes)</Txt>
              <LiveButton title={focusRunning ? "Pause" : "Start"} small variant="solid" onPress={() => setFocusRunning((value) => !value)} accessibilityLabel={focusRunning ? "Pause focus timer" : "Start focus timer"} />
              <LiveButton title="Reset" small onPress={() => { setFocusRunning(false); setFocusSeconds(25 * 60); }} accessibilityLabel="Reset focus timer" />
            </View>
          ) : null}
          {roomKind === "pair" ? (
            <Txt variant="caption" color={L.muted}>Pair mode opens the shared code editor and room chat by default.</Txt>
          ) : null}

          {mode === "meeting" ? meetingView : mode === "presentation" ? presentationView : codeView}
        </View>

        {chatOpen && !responsive.isMobile ? (
          <View style={{ width: 312, borderLeftWidth: 1, borderLeftColor: L.line, minHeight: 0, backgroundColor: L.panel }}>
            <RoomChat conversationId={info.conversationId} participants={participants} meId={meId} onClose={() => setChatOpen(false)} />
          </View>
        ) : null}
      </View>

      {chatOpen && responsive.isMobile ? (
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: "72%", zIndex: 60, elevation: 12, borderTopLeftRadius: 16, borderTopRightRadius: 16, overflow: "hidden", borderWidth: 1, borderColor: L.line, backgroundColor: L.panel }}>
          <RoomChat conversationId={info.conversationId} participants={participants} meId={meId} onClose={() => setChatOpen(false)} />
        </View>
      ) : null}

      {sidebarOpen && responsive.isMobile ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close room menu"
          onPress={() => setSidebarOpen(false)}
          style={{ position: "absolute", inset: 0, zIndex: 55, elevation: 11, backgroundColor: L.scrimSoft }}
        >
          <ScrollView style={{ width: 280, height: "100%", backgroundColor: L.panel }} contentContainerStyle={{ padding: 12 }}>{sidebar}</ScrollView>
        </Pressable>
      ) : null}

      {/* Control dock */}
      <View style={{ alignItems: "center", paddingHorizontal: 8, paddingTop: 8, paddingBottom: 6, borderTopWidth: 1, borderTopColor: L.line, backgroundColor: L.panel, gap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 2, padding: 5, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: L.line, backgroundColor: L.bg, flexWrap: "wrap", maxWidth: "100%" }}>
          {dockButton(micOn ? "Mute" : "Unmute", micOn ? "mic" : "mic-off", () => onToggleMic(!micOn), { active: micOn, disabled: !canPublish, accessibilityLabel: micOn ? "Mute microphone" : "Unmute microphone" })}
          {dockButton(camOn ? "Camera" : "Start video", camOn ? "video" : "video-off", () => onToggleCamera(!camOn), { active: camOn, disabled: !canPublish, accessibilityLabel: camOn ? "Turn camera off" : "Start camera" })}
          {dockButton(sharing ? "Stop share" : "Share", "monitor", () => onToggleShare(!sharing), { active: sharing, disabled: !canPublish })}
          {dockButton(handRaised ? "Lower hand" : "Raise hand", "thumbs-up", () => { heartbeat({ handRaised: !handRaised }); setToast(handRaised ? "Hand lowered" : "Hand raised"); }, { active: handRaised })}
          {dockButton("People", "users", () => setSidebarOpen((open) => !open), { active: sidebarOpen })}
          {dockButton("Chat", "message-square", () => setChatOpen((open) => !open), { active: chatOpen })}
          {dockButton("Leave", "log-out", onLeave, { danger: true, accessibilityLabel: "Leave room" })}
        </View>
        <Txt variant="caption" color={L.muted} style={{ textAlign: "center", fontSize: 11, lineHeight: 15 }}>
          Audio and video use LiveKit. Notes, files and chat save with this room. Nothing is recorded.
        </Txt>
      </View>

      {toast ? (
        <View accessibilityLiveRegion="polite" style={{ position: "absolute", bottom: 116, alignSelf: "center", paddingHorizontal: 14, paddingVertical: 8, borderRadius: RADIUS.sm, backgroundColor: L.raised, borderWidth: 1, borderColor: L.line }}>
          <Txt variant="caption" color={L.text}>{toast}</Txt>
        </View>
      ) : null}
    </View>
  );
}
