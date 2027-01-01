import { useResponsive } from "@/hooks/use-responsive";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { BrandMark } from "@/components/brand-mark";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Card, Screen, Txt } from "@/components/kit";
import { RADIUS } from "@/constants/design";
import { formatDate } from "@/lib/format";
import { trpc } from "@/lib/trpc";

const VALUES = [
  { icon: "tool" as const, title: "Build in public", body: "Share the broken version. Feedback beats perfection." },
  { icon: "users" as const, title: "Teach to learn", body: "Explain what you just figured out. That is how the club compounds." },
  { icon: "heart" as const, title: "Make room", body: "Beginners belong here. Nobody was born knowing a for-loop." },
];

export default function AboutScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const styles = createStyles(C);
  const router = useRouter();
  const releases = trpc.releases.list.useQuery();

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 36 }} showsVerticalScrollIndicator={false}>
        <View style={{ alignItems: "center", marginTop: 12 }}>
          <View style={styles.mark}>
            <BrandMark size={72} />
          </View>
          <Txt variant="display" style={{ marginTop: 14, textAlign: "center" }}>ManguCodes</Txt>
          <Txt variant="label" color={C.primary} style={{ marginTop: 6 }}>MANG&apos;U HIGH SCHOOL · KENYA</Txt>
          <Txt variant="body" color={C.muted} center style={{ marginTop: 10, maxWidth: 320, lineHeight: 22 }}>
            The official app of the ManguCodes coding club: learn, practice, compete and build together.
          </Txt>
        </View>

        <Card style={{ marginTop: 24, backgroundColor: C.primary, borderWidth: 0 }}>
          <Txt variant="label" color={C.paper}>WHY WE EXIST</Txt>
          <Txt variant="heading" color={C.paper} style={{ marginTop: 8, fontSize: 24, lineHeight: 30 }}>
            Every Mangu boy should leave school able to build with a computer.
          </Txt>
          <Txt variant="caption" color={C.paper} style={{ marginTop: 8, lineHeight: 19, opacity: 0.88 }}>
            Not every member will become a software engineer. But every member should know how to turn an idea into something that runs, and how to ask for help when it does not.
          </Txt>
        </Card>

        <View style={{ flexDirection: "row", gap: 9, marginTop: 12 }}>
          {[
            ["4", "PATHS"],
            ["12", "PROBLEMS"],
            ["9", "MEMBERS"],
          ].map(([value, label]) => (
            <Card key={label} style={{ flex: 1, padding: 12 }}>
              <Txt variant="title" style={{ fontSize: 23 }}>{value}</Txt>
              <Txt variant="label" color={C.faint}>{label}</Txt>
            </Card>
          ))}
        </View>

        <Txt variant="label" color={C.primary} style={{ marginTop: 26 }}>WHAT WE BELIEVE</Txt>
        <View style={{ gap: 9, marginTop: 10 }}>
          {VALUES.map((value) => (
            <View key={value.title} style={styles.valueRow}>
              <View style={styles.valueIcon}>
                <Feather name={value.icon} size={15} color={C.ink} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyBold">{value.title}</Txt>
                <Txt variant="caption" color={C.muted} style={{ marginTop: 2, lineHeight: 18 }}>{value.body}</Txt>
              </View>
            </View>
          ))}
        </View>

        <Txt variant="label" color={C.primary} style={{ marginTop: 26 }}>THE STORY</Txt>
        <Txt variant="body" color={C.inkSoft} style={{ marginTop: 8, lineHeight: 24 }}>
          ManguCodes started as a handful of students meeting after classes to work through Python tutorials on shared lab machines. It grew into a club with learning paths, weekly build nights, a robotics team and an annual showcase.
        </Txt>
        <Txt variant="body" color={C.inkSoft} style={{ marginTop: 10, lineHeight: 24 }}>
          This app is the club&apos;s home base: the curriculum, the judge, the contests and the conversations that used to live in scattered WhatsApp groups and notebooks.
        </Txt>

        <Txt variant="label" color={C.primary} style={{ marginTop: 26 }}>RELEASE NOTES</Txt>
        <View style={{ marginTop: 10 }}>
          {(releases.data ?? []).map((release, index) => (
            <View key={release.id} style={styles.release}>
              <View style={{ alignItems: "center", width: 22 }}>
                <View style={[styles.releaseDot, index === 0 && { backgroundColor: C.primary, borderColor: C.ink }]} />
                {index < (releases.data?.length ?? 0) - 1 ? <View style={styles.releaseLine} /> : null}
              </View>
              <View style={{ flex: 1, paddingBottom: 18 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Txt variant="bodyBold">{release.title}</Txt>
                  <Txt variant="monoSm" color={C.faint}>{release.version}</Txt>
                </View>
                <Txt variant="monoSm" color={C.faint} style={{ marginTop: 2 }}>{formatDate(release.releasedAt).toUpperCase()}</Txt>
                {release.notes ? <Txt variant="caption" color={C.muted} style={{ marginTop: 4, lineHeight: 18 }}>{release.notes}</Txt> : null}
              </View>
            </View>
          ))}
          {!releases.data?.length ? <Txt variant="caption" color={C.faint}>Release notes coming soon.</Txt> : null}
        </View>

        <Card style={{ marginTop: 18 }}>
          <Txt variant="label" color={C.primary}>CREDITS</Txt>
          <Txt variant="caption" color={C.muted} style={{ marginTop: 7, lineHeight: 19 }}>
            Designed and built by ManguCodes members. Curriculum by the mentor team. Mobile app built with Manus. Judging powered by Judge0.
          </Txt>
        </Card>

        <Pressable onPress={() => router.push("/(tabs)/community")} style={{ marginTop: 18 }}>
          <Card tone="accent" style={{ borderColor: C.ink, flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Feather name="message-circle" size={18} color={C.ink} />
            <Txt variant="bodyBold" style={{ flex: 1 }}>Come say hello in The Lab</Txt>
            <Feather name="arrow-right" size={16} color={C.ink} />
          </Card>
        </Pressable>

        <Txt variant="monoSm" color={C.faint} center style={{ marginTop: 26 }}>CODE IS A TEAM SPORT · EST. 2024</Txt>
      </ScrollView>
    </Screen>
  );
}

const createStyles = (C: ReturnType<typeof useDesignColors>) => ({
  mark: { width: 84, height: 84, borderRadius: 24, backgroundColor: C.primary, borderWidth: 1.5, borderColor: C.ink, alignItems: "center" as const, justifyContent: "center" as const },
  valueRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 11, backgroundColor: C.cream, borderWidth: 1, borderColor: C.line, borderRadius: RADIUS.md, padding: 12 },
  valueIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: C.accentSurface, alignItems: "center" as const, justifyContent: "center" as const },
  release: { flexDirection: "row" as const, gap: 10 },
  releaseDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: C.paper, borderWidth: 1.5, borderColor: C.lineDark, marginTop: 4 },
  releaseLine: { width: 1, flex: 1, backgroundColor: C.line, marginTop: 4 },
});
