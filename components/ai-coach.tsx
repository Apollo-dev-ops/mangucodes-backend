import { Feather } from "@expo/vector-icons";
import React, { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { Card, Chip, Txt } from "@/components/kit";
import { Markdown } from "@/components/markdown";
import { CopilotIcon } from "@/components/copilot-icon";
import { RADIUS } from "@/constants/design";
import { useDesignColors } from "@/hooks/use-design-colors";
import { getApiBaseUrl } from "@/constants/api";
import * as Auth from "@/lib/_core/auth";

export type CoachMode = "hint" | "explain" | "debug" | "guided" | "optimise" | "solution";

const MODES: { value: CoachMode; label: string; hint: string }[] = [
  { value: "hint", label: "Hint", hint: "A small clue, no answer" },
  { value: "explain", label: "Explain", hint: "The idea behind the problem" },
  { value: "debug", label: "Debug", hint: "Find the failing line" },
  { value: "guided", label: "Guided fix", hint: "Steps to correct it" },
  { value: "optimise", label: "Optimise", hint: "Speed and memory" },
  { value: "solution", label: "Full solution", hint: "A complete corrected version" },
];

type Props = {
  problemId: number;
  language: string;
  code: string;
  /** Latest judged attempt. Lets the coach reuse real judge evidence. */
  submissionId?: number | null;
  initialMode?: CoachMode;
};

type Evidence = { verdict: string; passed: number; total: number } | null;

type CoachState =
  | { kind: "idle" }
  | { kind: "loading"; text: string }
  | { kind: "streaming"; text: string }
  | { kind: "done"; content: string; fallback: boolean; evidence: Evidence }
  | { kind: "error"; message: string };

const FALLBACK_TEXT =
  "The AI coach could not finish an answer this time. Your code and judge result are safe. Please try again in a moment.";

/** Run one streamed coach request. Returns the text uploader only. */
async function streamCoach(
  input: {
    problemId: number;
    language: string;
    code: string;
    mode: CoachMode;
    submissionId?: number;
  },
  handlers: {
    onStart: (evidence: ({ verdict: string; passed: number; total: number; summary?: string } | null)) => void;
    onDelta: (text: string) => void;
    onDone: (data: { content: string; fallback: boolean; evidence: Evidence }) => void;
    onError: (message: string) => void;
  },
  signal: AbortSignal,
) {
  const base = getApiBaseUrl() ?? "";
  const url = `${base}/api/coach/assist`;

  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "text/event-stream" };
  const token = await Auth.getSessionToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url, {
    method: "POST",
    headers,
    credentials: "include",
    signal,
    body: JSON.stringify(input),
  });

  if (!res.ok) {
    let msg = "";
    try {
      const data = (await res.json()) as { error?: string };
      msg = data.error ?? "";
    } catch {
      // ignore
    }
    handlers.onError(msg || "The AI coach could not finish an answer this time. Please try again.");
    return;
  }

  if (!res.body) {
    // No streaming support – read as plain textOnce.
    handlers.onError(FALLBACK_TEXT);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let rawText = "";
  let doneFired = false;

  const parseEvent = (raw: string) => {
    let eventName = "";
    const dataLines: string[] = [];
    for (const line of raw.split(/\r?\n/)) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
      else if (line === "") continue;
    }
    if (dataLines.length === 0) return;

    let data: unknown;
    try {
      data = JSON.parse(dataLines.join("\n"));
    } catch {
      return;
    }

    const obj = (data ?? {}) as Record<string, unknown>;

    switch (eventName) {
      case "start": {
        const ev = obj.evidence as { verdict: string; passed: number; total: number; summary?: string } | null;
        handlers.onStart(ev);
        break;
      }
      case "delta": {
        const content = typeof obj.content === "string" ? obj.content : "";
        rawText = content;
        handlers.onDelta(content);
        break;
      }
      case "done": {
        if (doneFired) return;
        doneFired = true;
        const content = typeof obj.content === "string" ? obj.content : rawText;
        const fallback = Boolean(obj.fallback);
        const ev = obj.evidence as { verdict: string; passed: number; total: number } | null | undefined;
        handlers.onDone({ content, fallback, evidence: ev ?? null });
        break;
      }
      case "error": {
        if (doneFired) return;
        doneFired = true;
        const msg = typeof obj.message === "string" ? obj.message : FALLBACK_TEXT;
        handlers.onError(msg);
        break;
      }
      default:
        break;
    }
  };

  // eslint-disable-next-line no-constant-condition
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx = buffer.indexOf("\n\n");
    while (idx >= 0) {
      const rawEvent = buffer.slice(0, idx);
      parseEvent(rawEvent);
      buffer = buffer.slice(idx + 2);
      idx = buffer.indexOf("\n\n");
    }
    // SSE lines can also end with \r\n\r\n — normalize inside parseEvent.
    idx = buffer.indexOf("\r\n\r\n");
    while (idx >= 0) {
      const rawEvent = buffer.slice(0, idx);
      parseEvent(rawEvent);
      buffer = buffer.slice(idx + 4);
      idx = buffer.indexOf("\r\n\r\n");
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) parseEvent(buffer);

  if (!doneFired) {
    // Stream closed without a final event – show what we have or the fallback.
    if (rawText) {
      handlers.onDone({ content: rawText, fallback: false, evidence: null });
    } else {
      handlers.onError(FALLBACK_TEXT);
    }
  }
}

export function AiCoach({ problemId, language, code, submissionId, initialMode = "hint" }: Props) {
  const C = useDesignColors();
  const [mode, setMode] = useState<CoachMode>(initialMode);
  const [state, setState] = useState<CoachState>({ kind: "idle" });
  const abortController = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    return () => {
      abortController.current?.abort();
    };
  }, []);

  const ask = (nextMode: CoachMode) => {
    abortController.current?.abort();
    const controller = new AbortController();
    abortController.current = controller;

    setMode(nextMode);
    setState({ kind: "loading", text: "Reading your code and the judge result" });

    void streamCoach(
      {
        problemId,
        language,
        code,
        mode: nextMode,
        submissionId: submissionId ?? undefined,
      },
      {
        onStart: () => {
          setState((prev) =>
            prev.kind === "loading" ? { kind: "loading", text: "Writing your answer" } : prev,
          );
        },
        onDelta: (text) => {
          if (controller.signal.aborted) return;
          setState((prev) => {
            const content = text;
            return { kind: "streaming", text: content };
          });
        },
        onDone: (data) => {
          if (controller.signal.aborted) return;
          setState({
            kind: "done",
            content: data.content || FALLBACK_TEXT,
            fallback: data.fallback || !data.content,
            evidence: data.evidence,
          });
        },
        onError: (message) => {
          if (controller.signal.aborted) return;
          setState({ kind: "error", message });
        },
      },
      controller.signal,
    ).catch(() => {
      if (controller.signal.aborted) {
        setState({ kind: "idle" });
        return;
      }
      setState({ kind: "error", message: FALLBACK_TEXT });
    });
  };

  const stop = () => {
    abortController.current?.abort();
    setState({ kind: "idle" });
  };

  const active = MODES.find((item) => item.value === mode);
  const isBusy = state.kind === "loading" || state.kind === "streaming";

  return (
    <Card style={{ marginTop: 14, gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: C.cobaltSoft, alignItems: "center", justifyContent: "center" }}>
          <CopilotIcon size={15} color={C.cobalt} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt variant="label" color={C.cobalt}>AI COACH</Txt>
          <Txt variant="caption" color={C.muted} style={{ marginTop: 2 }}>
            Learns from your judge result. Never reveals hidden tests.
          </Txt>
        </View>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {MODES.map((item) => (
          <Chip
            key={item.value}
            label={item.label}
            active={mode === item.value}
            onPress={isBusy ? undefined : () => ask(item.value)}
          />
        ))}
      </View>

      {isBusy ? (
        <View style={{ gap: 8, paddingVertical: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <ActivityIndicator color={C.cobalt} size="small" />
            <Txt variant="caption" color={C.muted}>
              {state.kind === "streaming" ? "Writing your answer" : state.text}
            </Txt>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Stop"
              onPress={stop}
              hitSlop={8}
              style={{ marginLeft: 8, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: C.line }}
            >
              <Txt variant="caption" color={C.ink}>Stop</Txt>
            </Pressable>
          </View>

          {state.kind === "streaming" && state.text ? (
            <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 }}>
              <Markdown content={state.text} />
            </View>
          ) : null}
        </View>
      ) : null}

      {state.kind === "error" ? (
        <View style={{ backgroundColor: C.redSoft, borderRadius: RADIUS.md, padding: 12, gap: 8 }}>
          <Txt variant="caption" color={C.red}>{state.message || FALLBACK_TEXT}</Txt>
          <Pressable accessibilityRole="button" onPress={() => ask(mode)} hitSlop={6}>
            <Txt variant="caption" color={C.ink} style={{ textDecorationLine: "underline" }}>Try again</Txt>
          </Pressable>
        </View>
      ) : null}

      {state.kind === "done" ? (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <Txt variant="monoSm" color={C.faint}>{active?.label.toUpperCase()}</Txt>
            {state.evidence ? (
              <Txt variant="monoSm" color={state.evidence.verdict === "passed" ? C.green : C.muted}>
                · JUDGE {state.evidence.passed}/{state.evidence.total}
              </Txt>
            ) : null}
            {state.fallback ? (
              <Txt variant="monoSm" color={C.amber}>· FALLBACK</Txt>
            ) : null}
          </View>
          <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 }}>
            <Markdown content={state.content} />
          </View>
          <Txt variant="monoSm" color={C.faint} style={{ lineHeight: 15 }}>
            AI can be wrong. The judge decides if the code passes. Your code is sent to the AI service; never paste secrets.
          </Txt>
        </View>
      ) : null}
    </Card>
  );
}
