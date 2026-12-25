import { getDb } from "../db";
import { pushTokens } from "../../drizzle/schema";
import { eq, inArray } from "drizzle-orm";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

async function postWithRetry(messages: unknown[], attempts = 3): Promise<Response | null> {
  let last: Response | null = null;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(messages),
      });
      last = res;
      if (res.ok) return res;
      if (res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 200 * Math.pow(2, i)));
        continue;
      }
      return res;
    } catch {
      await new Promise((r) => setTimeout(r, 200 * Math.pow(2, i)));
    }
  }
  return last;
}

export async function sendPushToUser(userId: number, title: string, body: string, data?: Record<string, unknown>, channelId?: string) {
  try {
    const db = await getDb();
    if (!db) return;
    const rows = await db.select().from(pushTokens).where(eq(pushTokens.userId, userId));
    if (!rows.length) return;
    const messages = rows.map((r) => ({ to: r.token, title, body, data, sound: "default" as const, channelId }));
    const res = await postWithRetry(messages);
    if (!res || !res.ok) return;
    const json = (await res.json()) as { data?: Array<{ status: string; details?: { error?: string } }> };
    const tickets = json.data ?? [];
    const invalidTokens: string[] = [];
    tickets.forEach((t, i) => {
      if (t.status === "error" && (t.details?.error === "DeviceNotRegistered" || t.details?.error === "InvalidCredentials")) {
        invalidTokens.push(rows[i].token);
      }
    });
    if (invalidTokens.length) {
      await db.delete(pushTokens).where(inArray(pushTokens.token, invalidTokens));
    }
  } catch {
    // Best-effort: push delivery must never break the main flow.
  }
}
