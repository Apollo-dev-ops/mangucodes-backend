import { useDesignColors } from "@/hooks/use-design-colors";
import React from "react";
import { ScrollView, View } from "react-native";

import { BackBar, Card, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useResponsive } from "@/hooks/use-responsive";
import { trpc } from "@/lib/trpc";
import { LEVELS, levelFor } from "@/shared/levels";

export default function LevelsScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const gutter = responsive.isMobile ? 16 : 24;

  const profile = trpc.profile.me.useQuery(undefined, { enabled: Boolean(user) });

  const xp = profile.data?.engagement?.xp ?? 0;
  const currentLevel = levelFor(xp);

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 40 }}>
        <Txt variant="label" color={C.primary}>LEVELS</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Level directory.</Txt>
        {user ? (
          <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>
            You are level {currentLevel.n} ({currentLevel.name}) with {xp} XP.
          </Txt>
        ) : null}

        <Card style={{ marginTop: 18, padding: 0 }}>
          {LEVELS.map((lvl, index) => {
            const isCurrent = user && currentLevel.n === index + 1;
            return (
              <View key={lvl.name} style={{ paddingHorizontal: 13, paddingVertical: 12, borderTopWidth: index > 0 ? 1 : 0, borderTopColor: C.line, backgroundColor: isCurrent ? C.accentSurface : "transparent" }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <View>
                    <Txt variant="bodyBold">{index + 1}. {lvl.name}</Txt>
                    <Txt variant="caption" color={C.muted}>{lvl.min} XP required</Txt>
                  </View>
                  {isCurrent ? <Txt variant="caption" color={C.primary}>Current</Txt> : null}
                </View>
              </View>
            );
          })}
        </Card>
      </ScrollView>
    </Screen>
  );
}