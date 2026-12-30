import type { useDesignColors } from "@/hooks/use-design-colors";

type DesignColors = ReturnType<typeof useDesignColors>;

/** Cover fills use semantic theme tokens, so every cover follows light and dark mode. */
const COVER_KEYS = ["accent", "terracotta", "green", "amber", "red", "teal", "ochre", "accentHover"] as const;

export function bookCoverColor(id: number, C: DesignColors): string {
  const key = COVER_KEYS[Math.abs(id) % COVER_KEYS.length];
  return C[key];
}

export function bookCoverLetter(title: string): string {
  return title.replace(/^the\s+/i, "").trim().charAt(0).toUpperCase() || "?";
}

export function parseBookTags(tags: string | null): string[] {
  if (!tags) return [];
  try {
    const parsed = JSON.parse(tags);
    return Array.isArray(parsed) ? parsed.map(String) : [tags];
  } catch {
    return [tags];
  }
}
