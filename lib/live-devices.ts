import { Platform } from "react-native";

export type LiveDevice = { deviceId: string; label: string };

export type LiveDeviceLists = {
  cameras: LiveDevice[];
  microphones: LiveDevice[];
  speakers: LiveDevice[];
};

const EMPTY: LiveDeviceLists = { cameras: [], microphones: [], speakers: [] };

export function devicesSupported(): boolean {
  return Platform.OS === "web" && typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
}

export async function listLiveDevices(): Promise<LiveDeviceLists> {
  if (!devicesSupported()) return EMPTY;
  try {
    const list = await navigator.mediaDevices.enumerateDevices();
    const pick = (kind: MediaDeviceKind) =>
      list
        .filter((device) => device.kind === kind)
        .map((device, index) => ({
          deviceId: device.deviceId,
          label: device.label || `${kind === "videoinput" ? "Camera" : kind === "audioinput" ? "Microphone" : "Speaker"} ${index + 1}`,
        }));
    return {
      cameras: pick("videoinput"),
      microphones: pick("audioinput"),
      speakers: pick("audiooutput"),
    };
  } catch {
    return EMPTY;
  }
}

/** Ask for permission and open a real camera preview. Returns null when unavailable. */
export async function openCameraPreview(deviceId?: string): Promise<MediaStream | null> {
  if (!devicesSupported()) return null;
  const video: MediaTrackConstraints | true = deviceId ? { deviceId: { exact: deviceId } } : true;
  try {
    return await navigator.mediaDevices.getUserMedia({ video, audio: false });
  } catch (error) {
    if (deviceId) {
      try {
        return await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      } catch {
        return null;
      }
    }
    throw error;
  }
}

export async function openMicrophone(deviceId?: string): Promise<MediaStream | null> {
  if (!devicesSupported()) return null;
  const audio: MediaTrackConstraints | true = deviceId ? { deviceId: { exact: deviceId } } : true;
  try {
    return await navigator.mediaDevices.getUserMedia({ audio, video: false });
  } catch {
    return null;
  }
}

export function stopStream(stream: MediaStream | null | undefined) {
  try {
    stream?.getTracks().forEach((track) => track.stop());
  } catch {
    // A closed stream needs no further cleanup.
  }
}

/** Real microphone input level from an AudioContext analyser. */
export function watchMicLevel(stream: MediaStream, onLevel: (level: number) => void): () => void {
  if (!devicesSupported()) return () => {};
  const AudioContextCtor = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextCtor) return () => {};
  let context: AudioContext | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  const resume = () => {
    if (context && context.state === "suspended") context.resume().catch(() => {});
  };
  try {
    context = new AudioContextCtor();
    // A browser can start the audio context suspended. Resume it on the first
    // click or key press so the live level meter shows real input.
    resume();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    timer = setInterval(() => {
      if (context?.state === "suspended") return;
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i += 1) {
        const value = (data[i] - 128) / 128;
        sum += value * value;
      }
      onLevel(Math.min(1, Math.sqrt(sum / data.length) * 3.2));
    }, 100);
    if (typeof window !== "undefined") {
      window.addEventListener("pointerdown", resume, { passive: true });
      window.addEventListener("keydown", resume);
    }
  } catch {
    context = null;
  }
  return () => {
    if (timer) clearInterval(timer);
    if (typeof window !== "undefined") {
      window.removeEventListener("pointerdown", resume);
      window.removeEventListener("keydown", resume);
    }
    context?.close().catch(() => {});
  };
}

export function liveErrorMessage(error: unknown): string {
  const name = (error as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "Camera or microphone permission was denied. You can join with audio only.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "That device is not available. Choose another device or join without it.";
  if (name === "NotReadableError") return "The camera or microphone is in use by another app. Close it and try again.";
  return "Could not start the camera or microphone. You can still join audio only.";
}
