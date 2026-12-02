import { createMemoryVideoStore, createSupabaseVideoStore } from './store';
import type { VideoStore } from './types';

const g = globalThis as unknown as { __videoMemory?: ReturnType<typeof createMemoryVideoStore> };

export function getVideoStore(): VideoStore | null {
  if (process.env.VIDEO_STORE === 'memory') return (g.__videoMemory ??= createMemoryVideoStore(process.env.VIDEO_MEMORY_TOKEN || 'a'.repeat(48)));
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || url === 'placeholder-url') return null;
  return createSupabaseVideoStore(url, key);
}

/** Only an https link may sit behind the button. */
export function safeCtaUrl(u: string): string | null {
  try { const x = new URL(u); return x.protocol === 'https:' ? x.toString() : null; } catch { return null; }
}
