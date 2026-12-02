// Server only: the service-role key never reaches the browser.
import { createClient } from '@supabase/supabase-js';
import type { SharedVideo, VideoStore } from './types';

export const TOKEN_RE = /^[a-f0-9]{48}$/;
const BUCKET = 'videos';
const COLUMNS = 'id,token,title,message,cta_label,cta_url,storage_path,poster_path,mime,duration,width,height,view_count,max_progress';

export function createSupabaseVideoStore(url: string, serviceKey: string): VideoStore {
  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  return {
    async getByToken(token) {
      const { data, error } = await db.from('shared_videos').select(COLUMNS).eq('token', token).is('deleted_at', null).maybeSingle();
      if (error) throw new Error(`video lookup: ${error.message}`);
      return (data as SharedVideo | null) ?? null;
    },
    async signedUrl(path, seconds) {
      const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, seconds);
      if (error) { console.warn('[video] signed url failed', error.message); return null; }
      return data?.signedUrl ?? null;
    },
    async record(token, newView, pct) {
      const { data, error } = await db.rpc('record_video_event', { p_token: token, p_new_view: newView, p_pct: pct });
      if (error) throw new Error(`video event: ${error.message}`);
      const row = Array.isArray(data) ? data[0] : data;
      return row ? { view_count: row.view_count as number, title: row.title as string } : null;
    },
  };
}

/** For local development and tests only (VIDEO_STORE=memory). One share, whose token is VIDEO_MEMORY_TOKEN. */
export function createMemoryVideoStore(token: string) {
  const v: SharedVideo & { stopped: boolean } = { id: 'v1', token, title: 'Quick audit for Acme', message: 'Two minutes on what I would fix first.', cta_label: 'Book a call', cta_url: 'https://arslanrehmani.com/book', storage_path: 'u/v.mp4', poster_path: null, mime: 'video/mp4', duration: 4, width: 640, height: 360, view_count: 0, max_progress: 0, stopped: false };
  const store: VideoStore & { _v: typeof v } = {
    _v: v,
    async getByToken(t) { return t === v.token && !v.stopped ? v : null; },
    async signedUrl(path) { return `https://media.test/${path}?sig=dev`; },
    async record(t, newView, pct) {
      if (t !== v.token || v.stopped) return null;
      if (newView) v.view_count += 1;
      v.max_progress = Math.max(v.max_progress, Math.min(100, Math.max(0, pct)));
      return { view_count: v.view_count, title: v.title };
    },
  };
  return store;
}
