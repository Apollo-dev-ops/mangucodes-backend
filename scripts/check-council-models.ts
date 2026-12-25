/**
 * Check that every council seat model answers with the current keys.
 *
 * The check sends a tiny prompt to each seat model through the same client the
 * council uses. A seat passes when the reply has answer text. It fails when the
 * provider refuses the model, times out, or returns no answer.
 *
 * Output is one PASS or FAIL line per seat, with the seat number, provider and
 * model id. It never prints a key or a credential.
 *
 * Run: npx -y pnpm@9.12.0 tsx scripts/check-council-models.ts --env-file ../../mangucodes/.env
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

type Row = { seat: number; provider: string; model: string; pass: boolean; detail: string };

/** Read `--env-file <path>`. Values already in the environment win. */
function loadEnvFile(): void {
  const index = process.argv.indexOf("--env-file");
  if (index === -1) return;
  const text = readFileSync(resolve(process.argv[index + 1] ?? ""), "utf8");
  for (const line of text.split("\n")) {
    const match = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$/);
    if (!match || line.trim().startsWith("#")) continue;
    if (!process.env[match[1]]) process.env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
  }
}

function reasonOf(error: unknown): string {
  const status = (error as { status?: number })?.status;
  if (typeof status === "number") return `HTTP ${status}`;
  const message = error instanceof Error ? error.message : "";
  if (/timed out|timeout/i.test(message)) return "timeout";
  if (/not configured/i.test(message)) return "no key";
  return "request failed";
}

async function main() {
  loadEnvFile();

  const { COUNCIL_SEATS } = await import("../server/_core/env");
  const { invokeNvidiaChat } = await import("../server/_core/nvidia");
  const { invokeGroqChat } = await import("../server/_core/groq");

  const rows: Row[] = [];

  for (const seat of COUNCIL_SEATS) {
    const request = {
      model: seat.model,
      messages: [{ role: "user" as const, content: "Reply with one word: ready." }],
      maxTokens: 256,
      enableThinking: false,
      temperature: 0,
      timeoutMs: 60_000,
    };
    try {
      const result = seat.provider === "groq" ? await invokeGroqChat(request) : await invokeNvidiaChat(request);
      const answered = result.content.trim().length > 0;
      rows.push({
        ...seat,
        pass: answered,
        detail: answered ? `${result.latencyMs}ms` : "no answer text",
      });
    } catch (error) {
      rows.push({ ...seat, pass: false, detail: reasonOf(error) });
    }
    const row = rows[rows.length - 1];
    console.log(`${row.pass ? "PASS" : "FAIL"}  seat ${row.seat}  ${row.provider}  ${row.model}  (${row.detail})`);
  }

  const failed = rows.filter((row) => !row.pass);
  console.log(`\nRESULT: ${failed.length ? "FAIL" : "PASS"} (${rows.length - failed.length}/${rows.length} seats answered)`);
  process.exit(failed.length ? 1 : 0);
}

main().catch(() => {
  console.log("FAIL  check could not run");
  process.exit(1);
});
