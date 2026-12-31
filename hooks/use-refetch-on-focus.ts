import { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";

/**
 * Call a refetch function when the screen becomes active again, when the web
 * tab regains focus or visibility, or when the network comes back online.
 * This recovers missed polls after a sleep, a background tab or a disconnect.
 */
export function useRefetchOnFocus(onRefetch: () => void) {
  const callback = useRef(onRefetch);
  callback.current = onRefetch;

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") callback.current();
    });
    let removeWeb: (() => void) | undefined;
    if (Platform.OS === "web" && typeof window !== "undefined" && typeof document !== "undefined") {
      const onVisible = () => {
        if (document.visibilityState === "visible") callback.current();
      };
      const onOnline = () => callback.current();
      const onFocus = () => callback.current();
      window.addEventListener("focus", onFocus);
      document.addEventListener("visibilitychange", onVisible);
      window.addEventListener("online", onOnline);
      removeWeb = () => {
        window.removeEventListener("focus", onFocus);
        document.removeEventListener("visibilitychange", onVisible);
        window.removeEventListener("online", onOnline);
      };
    }
    return () => {
      sub.remove();
      removeWeb?.();
    };
  }, []);
}
