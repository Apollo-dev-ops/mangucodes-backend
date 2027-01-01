import AsyncStorage from "@react-native-async-storage/async-storage";
import { AccessibilityInfo, Platform } from "react-native";
import { useEffect, useState } from "react";

export const REDUCE_MOTION_KEY = "mangucodes.reduce-motion.v1";

const listeners = new Set<(enabled: boolean) => void>();
let storedPreference: boolean | null = null;

/** Apply the manual Reduce motion toggle to the web root class and local storage. */
export function applyReduceMotionPreference(enabled: boolean) {
  storedPreference = enabled;
  if (Platform.OS === "web" && typeof document !== "undefined") {
    document.documentElement.classList.toggle("reduce-motion", enabled);
  }
  AsyncStorage.setItem(REDUCE_MOTION_KEY, enabled ? "1" : "0").catch(() => {});
  listeners.forEach((listener) => listener(enabled));
}

/** Read the stored toggle and apply it. Returns the stored value. */
export async function loadReduceMotionPreference(): Promise<boolean> {
  try {
    const stored = await AsyncStorage.getItem(REDUCE_MOTION_KEY);
    const enabled = stored === "1";
    storedPreference = enabled;
    if (Platform.OS === "web" && typeof document !== "undefined") {
      document.documentElement.classList.toggle("reduce-motion", enabled);
    }
    return enabled;
  } catch {
    return false;
  }
}

/** True when the device asks for less motion, or the stored toggle is on. */
export function useReducedMotion(): boolean {
  const [device, setDevice] = useState(false);
  const [manual, setManual] = useState(storedPreference ?? false);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => { if (active) setDevice(enabled); })
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setDevice);
    if (storedPreference === null) {
      AsyncStorage.getItem(REDUCE_MOTION_KEY)
        .then((stored) => {
          storedPreference = stored === "1";
          if (active) setManual(storedPreference);
        })
        .catch(() => {});
    } else {
      setManual(storedPreference);
    }
    const listener = (enabled: boolean) => setManual(enabled);
    listeners.add(listener);
    return () => {
      active = false;
      subscription.remove();
      listeners.delete(listener);
    };
  }, []);

  return device || manual;
}
