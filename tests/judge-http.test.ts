import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { judgeCode } from "../server/judge";

/**
 * Phase 4 gap C-4: exercise the real Judge0 HTTP path against a local server.
 * No external service is called.
 */

type Handler = (body: Record<string, unknown>, request: IncomingMessage, response: ServerResponse) => Promise<void> | void;

let server: Server;
let baseUrl = "";
let handler: Handler = () => {};
let requests: Array<Record<string, unknown>> = [];

const decode = (value: unknown) => Buffer.from(String(value ?? ""), "base64").toString("utf8");
const encode = (value: string) => Buffer.from(value, "utf8").toString("base64");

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

function respondOk(response: ServerResponse, stdout: string, statusId = 3, status = "Accepted") {
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end(JSON.stringify({ stdout: encode(stdout), stderr: null, status: { id: statusId, description: status } }));
}

beforeAll(async () => {
  server = createServer(async (request, response) => {
    const body = await readBody(request);
    requests.push(body);
    await handler(body, request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("local judge server did not start");
  baseUrl = `http://127.0.0.1:${address.port}`;
  process.env.JUDGE0_URL = baseUrl;
});

afterAll(async () => {
  delete process.env.JUDGE0_URL;
  delete process.env.JUDGE0_TIMEOUT_MS;
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("Judge0 HTTP path", () => {
  it("sends base64 source and input and returns per-case results", async () => {
    requests = [];
    handler = (body, _request, response) => {
      expect(body.language_id).toBe(71);
      expect(decode(body.source_code)).toBe("print(input())");
      respondOk(response, decode(body.stdin));
    };

    const result = await judgeCode({
      language: "python",
      code: "print(input())",
      testCases: JSON.stringify([
        { input: "4", expected: "4" },
        { input: "7", expected: "7" },
      ]),
    });

    expect(result.verdict).toBe("passed");
    expect(result.passed).toBe(2);
    expect(result.total).toBe(2);
    expect(result.score).toBe(100);
    expect(result.results.map((row) => row.got)).toEqual(["4", "7"]);
    expect(requests).toHaveLength(2);
  });

  it("retries once after a provider error and succeeds", async () => {
    requests = [];
    let calls = 0;
    handler = (_body, _request, response) => {
      calls += 1;
      if (calls === 1) {
        response.writeHead(500, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ message: "temporary outage" }));
        return;
      }
      respondOk(response, "ok");
    };

    const result = await judgeCode({
      language: "python",
      code: "print('ok')",
      testCases: JSON.stringify([{ input: "", expected: "ok" }]),
    });

    expect(result.verdict).toBe("passed");
    expect(requests).toHaveLength(2);
  });

  it("returns unavailable after both attempts time out", async () => {
    requests = [];
    process.env.JUDGE0_TIMEOUT_MS = "120";
    handler = () => {
      // Never respond, so AbortSignal.timeout cancels the request.
    };

    const started = Date.now();
    const result = await judgeCode({
      language: "python",
      code: "while True: pass",
      testCases: JSON.stringify([{ input: "", expected: "x" }]),
    });
    const elapsed = Date.now() - started;
    delete process.env.JUDGE0_TIMEOUT_MS;

    expect(result.verdict).toBe("unavailable");
    expect(result.results[0]?.status).toBe("Judge unavailable");
    expect(requests).toHaveLength(2);
    expect(elapsed).toBeLessThan(2000);
  });
});
