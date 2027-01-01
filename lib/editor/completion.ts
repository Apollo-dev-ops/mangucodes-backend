import { apiCall } from "@/lib/_core/api";

export type CompletionRequest = {
  language: string;
  code: string;
  cursor?: number;
  context?: "practice" | "snippet" | "commons" | "live" | "free";
};

export function stripMarkdownFences(text: string): string {
  let out = (text ?? "").trim();
  // Remove a leading fenced code block opener (```lang or ```).
  out = out.replace(/^```[a-zA-Z0-9_-]*\s*\n?/, "");
  // Remove a trailing fence.
  out = out.replace(/\n?```\s*$/, "");
  // If the whole result is wrapped in backticks, unwrap.
  if (out.startsWith("`") && out.endsWith("`") && out.length > 2) {
    out = out.slice(1, -1);
  }
  return out.replace(/\r/g, "");
}

export async function requestCompletion(input: CompletionRequest): Promise<string> {
  const result = await apiCall<{ completion: string }>("/api/editor/complete", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return stripMarkdownFences(result.completion ?? "");
}