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

/**
 * Browsers show one permission prompt at a time. Two requests at once can make
 * the second prompt fail on some phones, so each media request waits its turn.
 */
let mediaQueue: Promise<unknown> = Promise.resolve();
function queueMedia<T>(task: () => Promise<T>): Promise<T> {
  const run = mediaQueue.then(task, task);
  mediaQueue = run.then(() => undefined, () => undefined);
  return run;
}

function isPermissionError(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === "NotAllowedError" || name === "SecurityError";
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

/** Ask for permission and open a real camera preview. Returns null when no camera is available. */
export async function openCameraPreview(deviceId?: string): Promise<MediaStream | null> {
  if (!devicesSupported()) return null;
  const video: MediaTrackConstraints | true = deviceId ? { deviceId: { exact: deviceId } } : true;
  try {
    return await queueMedia(() => navigator.mediaDevices.getUserMedia({ video, audio: false }));
  } catch (error) {
    if (!deviceId) throw error;
    try {
      return await queueMedia(() => navigator.mediaDevices.getUserMedia({ video: true, audio: false }));
    } catch (fallbackError) {
      // A blocked permission must reach the screen so it shows the unblock steps.
      if (isPermissionError(error) || isPermissionError(fallbackError)) throw fallbackError;
      return null;
    }
  }
}

/** Ask for permission and open the microphone. Returns null when no microphone is available. */
export async function openMicrophone(deviceId?: string): Promise<MediaStream | null> {
  if (!devicesSupported()) return null;
  const audio: MediaTrackConstraints | true = deviceId ? { deviceId: { exact: deviceId } } : true;
  try {
    return await queueMedia(() => navigator.mediaDevices.getUserMedia({ audio, video: false }));
  } catch (error) {
    if (!deviceId) throw error;
    try {
      return await queueMedia(() => navigator.mediaDevices.getUserMedia({ audio: true, video: false }));
    } catch (fallbackError) {
      if (isPermissionError(error) || isPermissionError(fallbackError)) throw fallbackError;
      return null;
    }
  }
}

/** True when the browser has already blocked the camera or microphone for this site. */
export async function mediaPermissionBlocked(): Promise<boolean> {
  if (!devicesSupported()) return false;
  const permissions = typeof navigator !== "undefined" ? navigator.permissions : undefined;
  if (!permissions?.query) return false;
  for (const name of ["camera", "microphone"] as const) {
    try {
      const status = await permissions.query({ name: name as PermissionName });
      if (status.state === "denied") return true;
    } catch {
      // The browser does not support this permission name. Check the next one.
    }
  }
  return false;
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
  if (name === "NotAllowedError" || name === "SecurityError") {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      if (window.isSecureContext === false) {
        return "Camera and microphone need a secure HTTPS page. Open the site with https:// and try again.";
      }
      if (window.self !== window.top) {
        return "This page is inside another window that blocks camera and microphone. Open the site directly in Chrome or Safari.";
      }
    }
    return "Camera or microphone permission was denied. Allow camera and microphone for this site in the browser settings (lock icon), then reload the page.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") return "That device is not available. Choose another device or join without it.";
  if (name === "NotReadableError") return "The camera or microphone is in use by another app. Close it and try again.";
  return "Could not start the camera or microphone. You can still join audio only.";
}
