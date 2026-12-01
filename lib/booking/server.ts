// Picks the store from the environment. Server only.
import { createSupabaseStore } from './supabaseStore';
import { createMemoryStore } from './memoryStore';
import type { BookingStore } from './types';

const g = globalThis as unknown as { __bookingMemory?: ReturnType<typeof createMemoryStore> };

export function getStore(): BookingStore | null {
  if (process.env.BOOKING_STORE === 'memory') return (g.__bookingMemory ??= createMemoryStore());
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || url === 'placeholder-url') return null;
  return createSupabaseStore(url, key);
}

/** Best-effort limiter: per server instance only, so it slows bots down without being a guarantee. */
const hits = new Map<string, number[]>();
export function tooMany(key: string, max = 8, windowMs = 10 * 60_000): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.clear();
  return list.length > max;
}
