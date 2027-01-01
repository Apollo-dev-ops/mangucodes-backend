import { beforeEach, describe, expect, it, vi } from "vitest";

const chatMock = vi.fn();

vi.mock("../server/_core/nvidia", () => ({
  isNvidiaConfigured: () => true,
  invokeNvidiaChat: (...args: unknown[]) => chatMock(...args),
}));

vi.mock("../server/_core/groq", () => ({
  isGroqConfigured: () => false,
  invokeGroqChat: (...args: unknown[]) => chatMock(...args),
}));

import { AI_FALLBACK_MESSAGE, AiFailure, runAssistant } from "../server/_core/aiClient";

const usage = { promptTokens: 40, completionTokens: 246, reasoningTokens: 224, totalTokens: 286 };

beforeEach(() => {
  chatMock.mockReset();
});

describe("runAssistant", () => {
  it("returns the answer and drops private reasoning", async () => {
    chatMock.mockResolvedValue({
      content: "A variable stores a value.",
      reasoning: "private chain of thought",
      model: "nemotron",
      finishReason: "stop",
      truncated: false,
      usage,
      attempts: 1,
      latencyMs: 1200,
    });

    const result = await runAssistant({ label: "chat", messages: [{ role: "user", content: "hi" }] });
    expect(result.content).toBe("A variable stores a value.");
    expect(result.fallbackUsed).toBe(false);
    expect(JSON.stringify(result)).not.toContain("private chain of thought");
    expect(result.usage.reasoningTokens).toBe(224);
  });

  it("uses the fallback message instead of an empty reply", async () => {
    chatMock.mockResolvedValue({
      content: "",
      reasoning: "all tokens spent thinking",
      model: "nemotron",
      finishReason: "length",
      truncated: true,
      usage,
      attempts: 2,
      latencyMs: 9000,
    });

    const result = await runAssistant({ label: "codeHelp:debug", messages: [{ role: "user", content: "hi" }] });
    expect(result.content).toBe(AI_FALLBACK_MESSAGE);
    expect(result.content.length).toBeGreaterThan(0);
    expect(result.fallbackUsed).toBe(true);
    expect(JSON.stringify(result)).not.toContain("all tokens spent thinking");
  });

  it("redacts secret-like tokens from the answer", async () => {
    chatMock.mockResolvedValue({
      content: "Use key nvapi-1234567890abcdefABCDEF here",
      reasoning: "",
      model: "nemotron",
      finishReason: "stop",
      truncated: false,
      usage,
      attempts: 1,
      latencyMs: 100,
    });
    const result = await runAssistant({ label: "chat", messages: [{ role: "user", content: "hi" }] });
    expect(result.content).not.toContain("nvapi-1234567890abcdef");
    expect(result.content).toContain("[redacted]");
  });

  it("maps provider failures to a retryable AiFailure without leaking detail", async () => {
    chatMock.mockRejectedValue(new Error("upstream secret detail"));
    const error = (await runAssistant({ label: "chat", messages: [{ role: "user", content: "hi" }] }).catch(
      (caught: unknown) => caught,
    )) as AiFailure;
    expect(error).toBeInstanceOf(AiFailure);
    expect(error.code).toBe("unavailable");
    expect(error.retryable).toBe(true);
    expect(error.message).not.toContain("upstream secret detail");
  });

  it("falls back to Groq when NVIDIA fails and Groq is configured", async () => {
    vi.resetModules();
    const nvidiaMock = vi.fn().mockRejectedValue(new Error("nvidia down"));
    const groqMock = vi.fn().mockResolvedValue({
      content: "Groq answer",
      reasoning: "",
      model: "openai/gpt-oss-120b",
      finishReason: "stop",
      truncated: false,
      usage,
      attempts: 1,
      latencyMs: 50,
    });
    vi.doMock("../server/_core/nvidia", () => ({
      isNvidiaConfigured: () => true,
      invokeNvidiaChat: nvidiaMock,
    }));
    vi.doMock("../server/_core/groq", () => ({
      isGroqConfigured: () => true,
      invokeGroqChat: groqMock,
    }));
    const mod = await import("../server/_core/aiClient");
    const result = await mod.runAssistant({ label: "chat", messages: [{ role: "user", content: "hi" }] });
    expect(nvidiaMock).toHaveBeenCalled();
    expect(groqMock).toHaveBeenCalled();
    expect(result.content).toBe("Groq answer");
    expect(result.fallbackUsed).toBe(true);
    vi.doUnmock("../server/_core/nvidia");
    vi.doUnmock("../server/_core/groq");
  });

  it("reports a missing key as not_configured", async () => {
    vi.resetModules();
    vi.doMock("../server/_core/nvidia", () => ({
      isNvidiaConfigured: () => false,
      invokeNvidiaChat: chatMock,
    }));
    vi.doMock("../server/_core/groq", () => ({
      isGroqConfigured: () => false,
      invokeGroqChat: chatMock,
    }));
    const mod = await import("../server/_core/aiClient");
    await expect(
      mod.runAssistant({ label: "chat", messages: [{ role: "user", content: "hi" }] }),
    ).rejects.toBeInstanceOf(mod.AiFailure);
    vi.doUnmock("../server/_core/nvidia");
    vi.doUnmock("../server/_core/groq");
  });
});
