/**
 * Provider-Level Resource Governor
 *
 * Enforces provider RPM, concurrency, and model-specific constraints.
 */

import { sql } from "drizzle-orm";
import { getDb } from "../../db";

type ProviderState = { requests: number[]; concurrency: number };
const memory = new Map<string, ProviderState>();

function getStateMemory(provider: string): ProviderState {
  if (!memory.has(provider)) memory.set(provider, { requests: [], concurrency: 0 });
  return memory.get(provider)!;
}

async function ensureRow(provider: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  try {
    await db.execute(sql`insert into ai_provider_state (provider) values (${provider}) on conflict (provider) do nothing`);
  } catch {
    /* ignore */
  }
}

async function readState(provider: string): Promise<ProviderState> {
  const db = await getDb();
  if (!db) {
    const s = getStateMemory(provider);
    return { concurrency: s.concurrency, requests: [...s.requests] };
  }
  try {
    await ensureRow(provider);
    const result = (await db.execute(sql`
      select concurrency, requests from ai_provider_state where provider = ${provider} limit 1
    `)) as { rows?: Record<string, unknown>[] };
    const row = result.rows?.[0];
    const reqs = Array.isArray(row?.requests) ? (row!.requests as number[]) : [];
    return { concurrency: Number(row?.concurrency ?? 0), requests: reqs.map(Number) };
  } catch {
    const s = getStateMemory(provider);
    return { concurrency: s.concurrency, requests: [...s.requests] };
  }
}

export type ProviderGovernorResult = { ok: boolean; reason?: string };

export async function checkProviderLimits(provider: string, rpm: number, maxConcurrency: number): Promise<ProviderGovernorResult> {
  const s = await readState(provider);
  const now = Date.now();
  const recent = s.requests.filter((t) => now - t < 60_000);
  if (recent.length >= rpm) return { ok: false, reason: "provider_rpm" };
  if (s.concurrency >= maxConcurrency) return { ok: false, reason: "provider_concurrency" };
  return { ok: true };
}

export async function acquireProviderSlot(provider: string): Promise<void> {
  const db = await getDb();
  const now = Date.now();
  if (!db) {
    const s = getStateMemory(provider);
    s.requests = s.requests.filter((t) => now - t < 60_000);
    s.requests.push(now);
    s.concurrency += 1;
    return;
  }
  try {
    await ensureRow(provider);
    await db.execute(sql`
      update ai_provider_state
         set concurrency = concurrency + 1,
             requests = requests || jsonb_build_array(${now}::bigint),
             "updatedAt" = now()
       where provider = ${provider}
    `);
  } catch {
    const s = getStateMemory(provider);
    s.requests = s.requests.filter((t) => now - t < 60_000);
    s.requests.push(now);
    s.concurrency += 1;
  }
}

export async function releaseProviderSlot(provider: string): Promise<void> {
  const db = await getDb();
  if (!db) {
    const s = getStateMemory(provider);
    s.concurrency = Math.max(0, s.concurrency - 1);
    return;
  }
  try {
    await ensureRow(provider);
    await db.execute(sql`
      update ai_provider_state
         set concurrency = greatest(0, concurrency - 1),
             "updatedAt" = now()
       where provider = ${provider}
    `);
  } catch {
    const s = getStateMemory(provider);
    s.concurrency = Math.max(0, s.concurrency - 1);
  }
}

export async function pruneOldRequests(): Promise<void> {
  const db = await getDb();
  if (!db) {
    const now = Date.now();
    for (const s of memory.values()) s.requests = s.requests.filter((t) => now - t < 60_000);
    return;
  }
  try {
    await db.execute(sql`
      update ai_provider_state
         set requests = coalesce(
           (select jsonb_agg(elem)
              from jsonb_array_elements(requests) elem
             where (elem::text)::bigint > (extract(epoch from now()) * 1000 - 60000)),
           '[]'::jsonb
         ),
             "updatedAt" = now()
    `);
  } catch {
    /* ignore */
  }
}