import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { judgeCode, judgeProvider } from "../server/judge";

/**
 * Provider selection and the free OnlineCompiler.io guest path.
 * The HTTP server is local; no external service is called.
 */

const ENV_KEYS = [
  "JUDGE0_URL",
  "JUDGE0_API_KEY",
  "ONLINECOMPILER_API_KEY",
  "ONLINECOMPILER_URL",
  "JUDGE0_TIMEOUT_MS",
] as const;

const saved: Record<string, string | undefined> = {};
let server: Server;
let baseUrl = "";

type Captured = { path: string; headers: IncomingMessage["headers"]; body: Record<string, unknown> };
let captured: Captured[] = [];
let handler: (request: IncomingMessage, response: ServerResponse) => void = (_request, response) => {
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end("{}");
};

function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk;
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(raw || "{}") as Record<string, unknown>);
      } catch {
        resolve({});
      }
    });
  });
}

beforeAll(async () => {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  server = createServer(async (request, response) => {
    const body = await readBody(request);
    captured.push({ path: request.url ?? "", headers: request.headers, body });
    handler(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("local judge server did not start");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
  captured = [];
});

afterEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
});

function respondJson(response: ServerResponse, body: Record<string, unknown>, status = 200) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

describe("judge provider selection", () => {
  it("uses the free guest provider when no setting is present", () => {
    const info = judgeProvider();
    expect(info.provider).toBe("onlinecompiler-guest");
    expect(info.baseUrl).toBe("https://api.onlinecompiler.io");
    expect(info.keyConfigured).toBe(false);
  });

  it("uses the OnlineCompiler Judge0 API when its key is set", () => {
    process.env.ONLINECOMPILER_API_KEY = "oc-test-key";
    const info = judgeProvider();
    expect(info.provider).toBe("onlinecompiler");
    expect(info.baseUrl).toBe("https://api.onlinecompiler.io/api/judge0");
    expect(info.keyConfigured).toBe(true);
  });

  it("prefers an explicit JUDGE0_URL", () => {
    process.env.JUDGE0_URL = "https://judge.example.test";
    process.env.JUDGE0_API_KEY = "judge-key";
    const info = judgeProvider();
    expect(info.provider).toBe("judge0");
    expect(info.baseUrl).toBe("https://judge.example.test");
    expect(info.keyConfigured).toBe(true);
  });
});

describe("free guest judge path", () => {
  beforeEach(() => {
    process.env.ONLINECOMPILER_URL = baseUrl;
  });

  it("runs one case through the guest API with the mapped compiler", async () => {
    handler = (_request, response) => {
      respondJson(response, {
        output: "42\n",
        error: "",
        status: "success",
        exit_code: 0,
        time: "0.02",
      });
    };

    const result = await judgeCode({
      language: "python",
      code: "print(int(input()) + 1)",
      testCases: JSON.stringify([{ input: "41", expected: "42" }]),
    });

    expect(result.verdict).toBe("passed");
    expect(result.passed).toBe(1);
    expect(result.total).toBe(1);
    expect(captured).toHaveLength(1);
    expect(captured[0].path).toBe("/api/guest/run-code/");
    expect(captured[0].body).toEqual({
      compiler: "python-3.14",
      code: "print(int(input()) + 1)",
      input: "41",
    });
    expect(captured[0].headers["x-auth-token"]).toBeUndefined();
  });

  it("reports a wrong answer as failed, not unavailable", async () => {
    handler = (_request, response) => {
      respondJson(response, { output: "0\n", error: "", status: "success", exit_code: 0, time: "0.01" });
    };

    const result = await judgeCode({
      language: "javascript",
      code: "console.log(0)",
      testCases: JSON.stringify([{ input: "1", expected: "2" }]),
    });

    expect(result.verdict).toBe("failed");
    expect(result.results[0]?.got).toBe("0");
    expect(captured[0].body.compiler).toBe("nodejs-24");
  });

  it("maps a non-zero exit code to a runtime error", async () => {
    handler = (_request, response) => {
      respondJson(response, { output: "", error: "ValueError: boom", status: "error", exit_code: 1, time: "0.01" });
    };

    const result = await judgeCode({
      language: "python",
      code: "raise ValueError('boom')",
      testCases: JSON.stringify([{ input: "", expected: "ok" }]),
    });

    expect(result.verdict).toBe("failed");
    expect(result.results[0]?.status).toBe("Runtime Error (NZEC)");
    expect(result.results[0]?.got).toContain("boom");
  });
});

describe("Judge0 API key header", () => {
  it("sends JUDGE0_API_KEY as X-Auth-Token to a non-RapidAPI host", async () => {
    process.env.JUDGE0_URL = baseUrl;
    process.env.JUDGE0_API_KEY = "test-judge-key";
    handler = (_request, response) => {
      respondJson(response, {
        stdout: Buffer.from("ok\n").toString("base64"),
        stderr: null,
        status: { id: 3, description: "Accepted" },
      });
    };

    const result = await judgeCode({
      language: "python",
      code: "print('ok')",
      testCases: JSON.stringify([{ input: "", expected: "ok" }]),
    });

    expect(result.verdict).toBe("passed");
    expect(captured[0].path).toBe("/submissions?base64_encoded=true&wait=true");
    expect(captured[0].headers["x-auth-token"]).toBe("test-judge-key");
  });
});
