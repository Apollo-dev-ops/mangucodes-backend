import React, { useState } from "react";
import { Image, Text, type ImageStyle, type StyleProp, View } from "react-native";

import { F } from "@/constants/design";
import { useColors } from "@/hooks/use-colors";

const LOGO = require("../assets/images/brand-mark.png");

type BrandMarkProps = {
  size?: number;
  style?: StyleProp<ImageStyle>;
  accessibilityLabel?: string;
};

export function BrandMark({ size = 36, style, accessibilityLabel = "ManguCodes logo" }: BrandMarkProps) {
  const colors = useColors();
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <View
        accessibilityRole="image"
        accessibilityLabel={accessibilityLabel}
        style={[
          {
            width: size,
            height: size,
            borderRadius: size * 0.2,
            backgroundColor: colors.primary,
            alignItems: "center",
            justifyContent: "center",
          },
          style,
        ]}
      >
        <Text style={{ fontFamily: F.display, fontSize: size * 0.55, lineHeight: size * 0.62, color: colors.onPrimary }}>M</Text>
      </View>
    );
  }
  return (
    <Image
      source={LOGO}
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      resizeMode="cover"
      onError={() => setFailed(true)}
      style={[{ width: size, height: size, borderRadius: size * 0.2 }, style]}
    />
  );
}