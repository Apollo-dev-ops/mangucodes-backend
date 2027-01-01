import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Platform: { OS: "web" } }));
vi.mock("@/constants/api", () => ({
  getApiBaseUrl: () => "https://api.example.test",
  SESSION_TOKEN_KEY: "mangucodes.session",
  USER_INFO_KEY: "mangucodes.user",
}));
vi.mock("@/lib/_core/auth", () => ({
  getSessionToken: async () => null,
}));
vi.mock("@/lib/_core/csrfToken", () => ({
  CSRF_HEADER_NAME: "x-csrf-token",
  readCsrfToken: () => null,
}));

import { stripMarkdownFences } from "@/lib/editor/completion";

describe("stripMarkdownFences", () => {
  it("strips a fenced code block with a language tag", () => {
    expect(stripMarkdownFences("```js\nconst x = 1;\n```")).toBe("const x = 1;");
  });

  it("strips a fenced code block without a language tag", () => {
    expect(stripMarkdownFences("```\nhello\n```")).toBe("hello");
  });

  it("strips a trailing fence only", () => {
    expect(stripMarkdownFences("hello\n```")).toBe("hello");
  });

  it("unwraps a single pair of backticks", () => {
    expect(stripMarkdownFences("`foo`")).toBe("foo");
  });

  it("trims surrounding whitespace", () => {
    expect(stripMarkdownFences("  a  ")).toBe("a");
  });

  it("removes carriage returns", () => {
    expect(stripMarkdownFences("a\r\nb")).toBe("a\nb");
  });

  it("leaves plain text untouched", () => {
    expect(stripMarkdownFences("const x = 1;")).toBe("const x = 1;");
  });
});