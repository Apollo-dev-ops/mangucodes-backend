import { beforeEach, describe, expect, it, vi } from "vitest";

const nvidiaMock = vi.fn();
const groqMock = vi.fn();

vi.mock("../server/_core/nvidia", () => ({
  isNvidiaConfigured: () => true,
  invokeNvidiaChat: (...args: unknown[]) => nvidiaMock(...args),
}));

vi.mock("../server/_core/groq", () => ({
  isGroqConfigured: () => true,
  invokeGroqChat: (...args: unknown[]) => groqMock(...args),
}));

import { COUNCIL_SEATS, councilSeatsFrom } from "../server/_core/env";
import { councilSeatCount, councilSeatTimeoutMs, runCouncil } from "../server/_core/council";

const usage = { promptTokens: 10, completionTokens: 20, reasoningTokens: 0, totalTokens: 30 };

function answer(model: string, content = "Advice from a seat.") {
  return {
    content,
    reasoning: "private",
    model,
    finishReason: "stop",
    truncated: false,
    usage,
    attempts: 1,
    latencyMs: 50,
  };
}

beforeEach(() => {
  nvidiaMock.mockReset();
  groqMock.mockReset();
  nvidiaMock.mockImplementation((request: { model?: string }) => Promise.resolve(answer(request.model ?? "")));
  groqMock.mockImplementation((request: { model?: string }) => Promise.resolve(answer(request.model ?? "")));
});

describe("council seat list", () => {
  it("holds three NVIDIA models and two Groq models, interleaved", () => {
    expect(COUNCIL_SEATS).toHaveLength(5);
    expect(COUNCIL_SEATS.map((seat) => seat.provider)).toEqual(["nvidia", "groq", "nvidia", "groq", "nvidia"]);
    expect(new Set(COUNCIL_SEATS.map((seat) => seat.model)).size).toBe(5);
    expect(COUNCIL_SEATS.map((seat) => seat.seat)).toEqual([1, 2, 3, 4, 5]);
  });

  it("drops a duplicate provider and model pair", () => {
    const seats = councilSeatsFrom("a/one,a/one", "b/two");
    expect(seats.map((seat) => `${seat.provider}:${seat.model}`)).toEqual(["nvidia:a/one", "groq:b/two"]);
  });

  it("copes with one provider list missing", () => {
    expect(councilSeatsFrom("", "b/two").map((seat) => seat.provider)).toEqual(["groq"]);
  });

  it("defaults to three seats and never exceeds the list", () => {
    expect(councilSeatCount()).toBe(3);
    expect(councilSeatCount(9)).toBe(COUNCIL_SEATS.length);
    expect(councilSeatCount(0)).toBe(1);
  });
});

describe("runCouncil", () => {
  it("asks three seats by default, across both providers", async () => {
    const outcome = await runCouncil({ messages: [{ role: "user", content: "Review this." }] });

    expect(outcome.requested).toBe(3);
    expect(outcome.answered).toBe(3);
    expect(outcome.complete).toBe(true);
    expect(outcome.ok).toBe(true);
    expect(nvidiaMock).toHaveBeenCalledTimes(2);
    expect(groqMock).toHaveBeenCalledTimes(1);

    const nvidiaModels = nvidiaMock.mock.calls.map((call) => (call[0] as { model: string }).model);
    expect(nvidiaModels).toEqual([COUNCIL_SEATS[0].model, COUNCIL_SEATS[2].model]);
    expect((groqMock.mock.calls[0][0] as { model: string }).model).toBe(COUNCIL_SEATS[1].model);
  });

  it("fans out to all five seats when asked", async () => {
    const outcome = await runCouncil({ messages: [{ role: "user", content: "Full review." }], seats: 5 });

    expect(outcome.requested).toBe(5);
    expect(outcome.answered).toBe(5);
    expect(nvidiaMock).toHaveBeenCalledTimes(3);
    expect(groqMock).toHaveBeenCalledTimes(2);
    expect(outcome.seats.map((seat) => seat.seat)).toEqual([1, 2, 3, 4, 5]);
  });

  it("gives every seat the same per-seat timeout", async () => {
    await runCouncil({ messages: [{ role: "user", content: "hi" }], seats: 5 });
    const timeouts = [...nvidiaMock.mock.calls, ...groqMock.mock.calls].map(
      (call) => (call[0] as { timeoutMs: number }).timeoutMs,
    );
    expect(timeouts).toHaveLength(5);
    expect(new Set(timeouts)).toEqual(new Set([councilSeatTimeoutMs()]));
  });

  it("retries a failed seat on the fallback model", async () => {
    groqMock.mockImplementation(() => Promise.reject(new Error("The AI service is busy. Please try again shortly.")));

    const outcome = await runCouncil({ messages: [{ role: "user", content: "hi" }] });

    expect(outcome.answered).toBe(3);
    expect(outcome.complete).toBe(true);
    expect(outcome.fallbackUsed).toBe(true);

    const groqSeat = outcome.seats.find((seat) => seat.provider === "groq");
    expect(groqSeat?.ok).toBe(true);
    expect(groqSeat?.fallbackUsed).toBe(true);
    expect(groqSeat?.model).toBe(COUNCIL_SEATS[1].model);
    expect(groqSeat?.answeredBy).toBeTruthy();
    // Two NVIDIA seats plus one fallback call for the failed Groq seat.
    expect(nvidiaMock).toHaveBeenCalledTimes(3);
  });

  it("reports an empty answer as a failed seat", async () => {
    nvidiaMock.mockImplementation(() => Promise.resolve(answer("m", "")));
    const outcome = await runCouncil({ messages: [{ role: "user", content: "hi" }] });
    const failed = outcome.seats.filter((seat) => !seat.ok);
    expect(failed.length).toBeGreaterThan(0);
    expect(outcome.complete).toBe(false);
  });

  it("returns a result for every seat when all providers fail", async () => {
    nvidiaMock.mockImplementation(() => Promise.reject(new Error("network")));
    groqMock.mockImplementation(() => Promise.reject(new Error("network")));

    const outcome = await runCouncil({ messages: [{ role: "user", content: "hi" }], seats: 5 });

    expect(outcome.ok).toBe(false);
    expect(outcome.answered).toBe(0);
    expect(outcome.seats).toHaveLength(5);
    expect(outcome.seats.every((seat) => seat.error !== null)).toBe(true);
    expect(outcome.seats.every((seat) => seat.content === "")).toBe(true);
  });

  it("marks a timeout seat as a timeout", async () => {
    groqMock.mockImplementation(() => Promise.reject(new Error("Request timed out after 45000ms")));
    nvidiaMock.mockImplementation(() => Promise.reject(new Error("Request timed out after 45000ms")));

    const outcome = await runCouncil({ messages: [{ role: "user", content: "hi" }] });
    expect(outcome.seats.every((seat) => seat.error === "timeout")).toBe(true);
  });

  it("never sends private reasoning to the caller", async () => {
    const outcome = await runCouncil({ messages: [{ role: "user", content: "hi" }] });
    expect(JSON.stringify(outcome)).not.toContain("private");
  });
});
