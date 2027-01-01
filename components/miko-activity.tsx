import { Feather } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { Txt } from "@/components/kit";
import { F, RADIUS } from "@/constants/design";
import { useDesignColors } from "@/hooks/use-design-colors";
import type { MikoActivityEvent, MikoActivityStatus } from "@/lib/miko-stream";

type Props = {
  events: MikoActivityEvent[];
  /** True while the answer is still being produced. */
  running: boolean;
  /** Shown when no step has arrived yet. */
  label?: string;
  testID?: string;
};

function durationLabel(ms?: number): string | null {
  if (typeof ms !== "number" || ms < 0) return null;
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function statusIcon(status: MikoActivityStatus): { name: React.ComponentProps<typeof Feather>["name"]; color: string } {
  switch (status) {
    case "completed":
      return { name: "check", color: "green" };
    case "failed":
      return { name: "alert-circle", color: "error" };
    case "running":
      return { name: "circle", color: "primary" };
    default:
      return { name: "circle", color: "faint" };
  }
}

/**
 * A compact activity line that expands into the real steps of the turn.
 * Collapsed by default, so the conversation stays quiet. Every step comes from
 * the server; nothing here is invented for effect.
 */
export function MikoActivityPanel({ events, running, label = "Miko is working…", testID }: Props) {
  const C = useDesignColors();
  const [open, setOpen] = useState(false);

  const ordered = useMemo(() => events, [events]);
  const current = useMemo(() => {
    for (let index = ordered.length - 1; index >= 0; index -= 1) {
      if (ordered[index].status === "running") return ordered[index];
    }
    return ordered.length > 0 ? ordered[ordered.length - 1] : null;
  }, [ordered]);

  const completed = ordered.filter((event) => event.status === "completed").length;
  const failed = ordered.filter((event) => event.status === "failed").length;
  const summary = current?.description ?? label;

  const iconColor = (key: string) => {
    switch (key) {
      case "green":
        return C.green;
      case "error":
        return C.error;
      case "primary":
        return C.primary;
      default:
        return C.faint;
    }
  };

  return (
    <View
      testID={testID}
      style={{
        borderWidth: 1,
        borderColor: C.line,
        borderRadius: RADIUS.md,
        backgroundColor: C.subtle,
        overflow: "hidden",
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={open ? "Hide the work steps" : "Show the work steps"}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 10,
          paddingVertical: 8,
          minHeight: 40,
        }}
      >
        {running ? (
          <ActivityIndicator size="small" color={C.primary} />
        ) : failed > 0 ? (
          <Feather name="alert-circle" size={14} color={C.error} />
        ) : (
          <Feather name="check-circle" size={14} color={C.green} />
        )}
        <Txt variant="caption" color={running ? C.ink : C.muted} numberOfLines={1} style={{ flex: 1 }}>
          {running ? summary : `Worked through ${completed} step${completed === 1 ? "" : "s"}`}
        </Txt>
        {!running && failed > 0 ? (
          <Txt variant="caption" color={C.error}>
            {failed} failed
          </Txt>
        ) : null}
        <Feather name={open ? "chevron-up" : "chevron-down"} size={15} color={C.muted} />
      </Pressable>

      {open ? (
        <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingHorizontal: 10, paddingVertical: 8, gap: 6 }}>
          {ordered.length === 0 ? (
            <Txt variant="caption" color={C.muted}>
              {label}
            </Txt>
          ) : null}
          {ordered.map((event) => {
            const icon = statusIcon(event.status);
            const duration = durationLabel(event.durationMs);
            return (
              <View key={event.id} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                <View style={{ width: 16, height: 18, alignItems: "center", justifyContent: "center" }}>
                  {event.status === "running" ? (
                    <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: C.primary }} />
                  ) : (
                    <Feather name={icon.name} size={event.status === "completed" ? 12 : 10} color={iconColor(icon.color)} />
                  )}
                </View>
                <Txt
                  variant="caption"
                  color={event.status === "failed" ? C.error : event.status === "running" ? C.ink : C.muted}
                  style={{ flex: 1, fontFamily: event.status === "running" ? F.sansMedium : F.sansRegular, fontSize: 12.5, lineHeight: 18 }}
                >
                  {event.description}
                  {duration ? `  ·  ${duration}` : ""}
                </Txt>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

/** Build completed events from the stored activity lines of an old message. */
export function storedActivityEvents(lines: string[] | null | undefined): MikoActivityEvent[] {
  if (!lines || lines.length === 0) return [];
  return lines.map((description, index) => ({
    id: `stored-${index}`,
    description,
    status: "completed",
    category: "context",
    at: 0,
  }));
}
