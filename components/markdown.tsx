import React from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { F, RADIUS } from "@/constants/design";
import { useDesignColors } from "@/hooks/use-design-colors";
import { copyText } from "@/lib/clipboard";

/** Copy button for a code block. It says "Copied" only after the write succeeds. */
function CopyCode({ text, label }: { text: string; label: string }) {
  const C = useDesignColors();
  const [state, setState] = React.useState<"idle" | "done" | "failed">("idle");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={async () => {
        const ok = await copyText(text);
        setState(ok ? "done" : "failed");
        setTimeout(() => setState("idle"), 1500);
      }}
      style={{ paddingHorizontal: 8, paddingVertical: 4 }}
    >
      <Text style={{ fontFamily: F.monoMedium, fontSize: 10, letterSpacing: 0.8, color: state === "failed" ? C.red : C.codeText }}>
        {state === "done" ? "COPIED" : state === "failed" ? "COPY FAILED" : "COPY"}
      </Text>
    </Pressable>
  );
}

function Inline({ text, color }: { text: string; color?: string }) {
  const C = useDesignColors();
  const textColor = color ?? C.ink;
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g).filter((part) => part !== "");
  return (
    <>
      {parts.map((part, index) => {
        if (part.startsWith("**") && part.endsWith("**")) {
          return (
            <Text key={index} style={{ fontFamily: F.sansBold, color: textColor }}>
              {part.slice(2, -2)}
            </Text>
          );
        }
        if (part.startsWith("`") && part.endsWith("`")) {
          return (
            <Text
              key={index}
              style={{
                fontFamily: F.mono,
                fontSize: 12,
                lineHeight: 18,
                color: C.primary,
                backgroundColor: C.accentSurface,
                borderRadius: 3,
                paddingHorizontal: 3,
              }}
            >
              {part.slice(1, -1)}
            </Text>
          );
        }
        if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
          return (
            <Text key={index} style={{ fontFamily: F.italic, color: textColor }}>
              {part.slice(1, -1)}
            </Text>
          );
        }
        const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        if (link) {
          return (
            <Text
              key={index}
              onPress={() => Linking.openURL(link[2]).catch(() => {})}
              style={{ fontFamily: F.sansBold, color: C.primary, textDecorationLine: "underline" }}
            >
              {link[1]}
            </Text>
          );
        }
        return <Text key={index} style={{ color: textColor }}>{part}</Text>;
      })}
    </>
  );
}

type Block =
  | { type: "heading"; level: number; text: string }
  | { type: "paragraph"; text: string }
  | { type: "bullet"; items: string[] }
  | { type: "number"; items: string[] }
  | { type: "quote"; text: string }
  | { type: "code"; language: string; text: string }
  | { type: "rule" };

function parse(markdown: string): Block[] {
  const lines = markdown.replace(/\r/g, "").split("\n");
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let bullets: string[] = [];
  let numbers: string[] = [];
  let quote: string[] = [];
  let code: string[] | null = null;
  let language = "";

  const flush = () => {
    if (paragraph.length) {
      blocks.push({ type: "paragraph", text: paragraph.join(" ") });
      paragraph = [];
    }
    if (bullets.length) {
      blocks.push({ type: "bullet", items: bullets });
      bullets = [];
    }
    if (numbers.length) {
      blocks.push({ type: "number", items: numbers });
      numbers = [];
    }
    if (quote.length) {
      blocks.push({ type: "quote", text: quote.join(" ") });
      quote = [];
    }
  };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    const fence = line.match(/^```(\w*)/);
    if (fence) {
      if (code === null) {
        flush();
        code = [];
        language = fence[1] || "code";
      } else {
        blocks.push({ type: "code", language, text: code.join("\n") });
        code = null;
        language = "";
      }
      continue;
    }
    if (code !== null) {
      code.push(raw);
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    if (/^---+$/.test(line.trim())) {
      flush();
      blocks.push({ type: "rule" });
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      flush();
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2] });
      continue;
    }
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    if (bullet) {
      if (paragraph.length) flush();
      bullets.push(bullet[1]);
      continue;
    }
    const numbered = line.match(/^\s*\d+\.\s+(.*)$/);
    if (numbered) {
      if (paragraph.length) flush();
      numbers.push(numbered[1]);
      continue;
    }
    const quoteLine = line.match(/^>\s?(.*)$/);
    if (quoteLine) {
      if (paragraph.length) flush();
      quote.push(quoteLine[1]);
      continue;
    }
    if (bullets.length) flush();
    if (numbers.length) flush();
    paragraph.push(line.trim());
  }
  if (code !== null) blocks.push({ type: "code", language: language || "code", text: code.join("\n") });
  flush();
  return blocks;
}

export function Markdown({ content }: { content: string }) {
  const C = useDesignColors();
  const styles = createStyles(C);
  const blocks = React.useMemo(() => parse(content), [content]);

  return (
    <View style={{ gap: 12 }}>
      {blocks.map((block, index) => {
        switch (block.type) {
          case "heading": {
            if (block.level === 1) {
              return (
                <Text key={index} style={[styles.h1, { marginTop: index === 0 ? 0 : 10 }]}>
                  {block.text}
                </Text>
              );
            }
            if (block.level === 2) {
              return (
                <Text key={index} style={[styles.h2, { marginTop: index === 0 ? 0 : 8 }]}>
                  {block.text}
                </Text>
              );
            }
            return (
              <Text key={index} style={styles.h3}>
                {block.text}
              </Text>
            );
          }
          case "paragraph":
            return (
              <Text key={index} style={styles.body}>
                <Inline text={block.text} />
              </Text>
            );
          case "bullet":
            return (
              <View key={index} style={{ gap: 7 }}>
                {block.items.map((item, itemIndex) => (
                  <View key={itemIndex} style={styles.row}>
                    <Text style={styles.marker}>—</Text>
                    <Text style={[styles.body, { flex: 1 }]}>
                      <Inline text={item} />
                    </Text>
                  </View>
                ))}
              </View>
            );
          case "number":
            return (
              <View key={index} style={{ gap: 7 }}>
                {block.items.map((item, itemIndex) => (
                  <View key={itemIndex} style={styles.row}>
                    <Text style={[styles.marker, { color: C.primary }]}>{String(itemIndex + 1).padStart(2, "0")}</Text>
                    <Text style={[styles.body, { flex: 1 }]}>
                      <Inline text={item} />
                    </Text>
                  </View>
                ))}
              </View>
            );
          case "quote":
            return (
              <View key={index} style={styles.quote}>
                <Text style={styles.quoteText}>
                  <Inline text={block.text} color={C.inkSoft} />
                </Text>
              </View>
            );
          case "code":
            return (
              <View key={index} style={styles.codeWrap}>
                <View style={styles.codeBar}>
                  <Text style={styles.codeLang}>{block.language}</Text>
                  <CopyCode text={block.text} label="Copy code" />
                  <View style={styles.codeDots}>
                    <View style={styles.dot} />
                    <View style={styles.dot} />
                    <View style={styles.dot} />
                  </View>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 14 }}>
                  <Text style={styles.code}>{block.text}</Text>
                </ScrollView>
              </View>
            );
          case "rule":
            return <View key={index} style={styles.rule} />;
          default:
            return null;
        }
      })}
    </View>
  );
}

const createStyles = (C: ReturnType<typeof useDesignColors>) => StyleSheet.create({
  h1: { fontFamily: F.display, fontSize: 27, lineHeight: 32, color: C.ink, letterSpacing: -0.5 },
  h2: { fontFamily: F.display, fontSize: 21, lineHeight: 27, color: C.ink, letterSpacing: -0.2 },
  h3: { fontFamily: F.sansBold, fontSize: 15, lineHeight: 21, color: C.ink, letterSpacing: 0.1 },
  body: { fontFamily: F.sansRegular, fontSize: 15.5, lineHeight: 24.5, color: C.inkSoft },
  row: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  marker: { fontFamily: F.mono, fontSize: 13, lineHeight: 24, color: C.primary },
  quote: { borderLeftWidth: 3, borderLeftColor: C.primary, paddingLeft: 12, paddingVertical: 2 },
  quoteText: { fontFamily: F.italic, fontSize: 15.5, lineHeight: 23 },
  codeWrap: { backgroundColor: C.code, borderRadius: RADIUS.md, overflow: "hidden" },
  codeBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: C.lineDark,
  },
  codeLang: { fontFamily: F.mono, fontSize: 10, color: C.codeText, letterSpacing: 1.2, textTransform: "uppercase" },
  codeDots: { flexDirection: "row", gap: 4 },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: C.muted },
  code: { fontFamily: F.mono, fontSize: 12, lineHeight: 19, color: C.codeText },
  rule: { height: 1, backgroundColor: C.line, marginVertical: 4 },
});
