import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import { alertDestination, sendSecurityAlert } from "../server/_core/alerts";

describe("security alerts", () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.SECURITY_ALERT_WEBHOOK_URL;
    delete process.env.SLACK_WEBHOOK_URL;
  });
  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it("reports no destination when nothing is configured", () => {
    expect(alertDestination()).toBeNull();
  });

  it("logs and returns sent=false when no destination is configured", async () => {
    const r = await sendSecurityAlert({ severity: "warning", title: "t", detail: "d" });
    expect(r.sent).toBe(false);
    expect(r.reason).toBe("no_destination");
  });

  it("prefers SECURITY_ALERT_WEBHOOK_URL over SLACK_WEBHOOK_URL", () => {
    process.env.SECURITY_ALERT_WEBHOOK_URL = "https://a.example/hook";
    process.env.SLACK_WEBHOOK_URL = "https://b.example/hook";
    expect(alertDestination()).toBe("https://a.example/hook");
  });

  it("sends to a configured destination and returns sent=true", async () => {
    const server = http.createServer((req, res) => {
      res.statusCode = 200;
      res.end("ok");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    process.env.SECURITY_ALERT_WEBHOOK_URL = `http://127.0.0.1:${port}/hook`;
    const r = await sendSecurityAlert({ severity: "critical", title: "boom", metadata: { x: 1 } });
    expect(r.sent).toBe(true);
    server.close();
  });

  it("returns sent=false on a non-2xx response", async () => {
    const server = http.createServer((req, res) => {
      res.statusCode = 500;
      res.end("no");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    process.env.SECURITY_ALERT_WEBHOOK_URL = `http://127.0.0.1:${port}/hook`;
    const r = await sendSecurityAlert({ severity: "info", title: "t" });
    expect(r.sent).toBe(false);
    expect(r.reason).toBe("http_500");
    server.close();
  });
});
