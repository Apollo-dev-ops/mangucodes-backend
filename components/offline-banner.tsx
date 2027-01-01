import React from "react";
import { View } from "react-native";
import { useNetworkStatus } from "@/hooks/use-network-status";
import { useColors } from "@/hooks/use-colors";
import { Txt } from "@/components/kit";

export function OfflineBanner() {
  const { offline } = useNetworkStatus();
  const colors = useColors();
  if (!offline) return null;
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={{
        backgroundColor: colors.warningSurface,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
        paddingHorizontal: 12,
        paddingVertical: 8,
      }}
    >
      <Txt variant="caption" color={colors.warning}>
        You are offline. Some features need a connection.
      </Txt>
    </View>
  );
}

export default OfflineBanner;
