import AsyncStorage from "@react-native-async-storage/async-storage";

export const LIVE_ROOMS_KEY = "mangucodes.live.rooms.v1";
export const MAX_LIVE_ROOMS = 12;

export type LiveRoomEntry = { name: string; joinedAt: number };

export function normalizeRoomName(value: string): string {
  return value.trim().slice(0, 80);
}

export function addLiveRoom(entries: LiveRoomEntry[], rawName: string, now = Date.now(), max = MAX_LIVE_ROOMS): LiveRoomEntry[] {
  const name = normalizeRoomName(rawName);
  if (!name) return entries;
  const rest = entries.filter((entry) => entry.name !== name);
  return [{ name, joinedAt: now }, ...rest].slice(0, max);
}

export function parseLiveRooms(raw: string | null): LiveRoomEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const entries: LiveRoomEntry[] = [];
    for (const item of parsed) {
      if (item && typeof item === "object" && typeof item.name === "string") {
        const name = normalizeRoomName(item.name);
        if (name) entries.push({ name, joinedAt: typeof item.joinedAt === "number" ? item.joinedAt : 0 });
      } else if (typeof item === "string") {
        const name = normalizeRoomName(item);
        if (name) entries.push({ name, joinedAt: 0 });
      }
    }
    return entries.slice(0, MAX_LIVE_ROOMS);
  } catch {
    return [];
  }
}

export async function loadLiveRooms(): Promise<LiveRoomEntry[]> {
  try {
    return parseLiveRooms(await AsyncStorage.getItem(LIVE_ROOMS_KEY));
  } catch {
    return [];
  }
}

async function writeLiveRooms(entries: LiveRoomEntry[]): Promise<void> {
  try {
    await AsyncStorage.setItem(LIVE_ROOMS_KEY, JSON.stringify(entries.slice(0, MAX_LIVE_ROOMS)));
  } catch {
    // Recent rooms are a convenience. A storage failure must not break live rooms.
  }
}

export async function recordLiveRoom(rawName: string): Promise<LiveRoomEntry[]> {
  const name = normalizeRoomName(rawName);
  if (!name) return loadLiveRooms();
  const current = await loadLiveRooms();
  const next = addLiveRoom(current, name);
  if (next.length !== current.length || next[0]?.name !== current[0]?.name) await writeLiveRooms(next);
  return next;
}

export async function removeLiveRoom(rawName: string): Promise<LiveRoomEntry[]> {
  const name = normalizeRoomName(rawName);
  const current = await loadLiveRooms();
  const next = current.filter((entry) => entry.name !== name);
  await writeLiveRooms(next);
  return next;
}

export async function clearLiveRooms(): Promise<void> {
  try {
    await AsyncStorage.removeItem(LIVE_ROOMS_KEY);
  } catch {
    // Ignore storage failures.
  }
}