import { useEffect, useState } from "react";
import { Platform } from "react-native";

export function useNetworkStatus() {
  const [online, setOnline] = useState<boolean>(true);

  useEffect(() => {
    if (Platform.OS === "web") {
      const update = () => setOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
      update();
      window.addEventListener("online", update);
      window.addEventListener("offline", update);
      return () => {
        window.removeEventListener("online", update);
        window.removeEventListener("offline", update);
      };
    }
    // Native: default to online; expo-network could refine but keep dependency-free.
    setOnline(true);
    return undefined;
  }, []);

  return { online, offline: !online };
}