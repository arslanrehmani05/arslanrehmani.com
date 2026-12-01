// Supabase store. Server only: it uses the service-role key, which must never reach the browser.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Booking, BookingStore, CalEvent, DayOverride, EventType, NewBooking, Settings, WeeklyRule } from './types';

function must<T>(r: { data: T | null; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data as T;
}

export function createSupabaseStore(url: string, serviceKey: string): BookingStore {
  const db: SupabaseClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const SETTINGS = 'owner_tz,display_name,owner_email,feed_token,busy_feeds';

  return {
    async getSettings() {
      const row = must(await db.from('booking_settings').select(SETTINGS).eq('id', 1).maybeSingle(), 'settings');
      if (!row) throw new Error('booking_settings row missing: run supabase/booking.sql');
      return row as Settings;
    },
    async listEventTypes(onlyActive) {
      let q = db.from('event_types').select('*').is('deleted_at', null).order('sort');
      if (onlyActive) q = q.eq('active', true);
      return must(await q, 'event types') as EventType[];
    },
    async getEventTypeBySlug(slug) {
      return (must(await db.from('event_types').select('*').eq('slug', slug).eq('active', true).is('deleted_at', null).maybeSingle(), 'event type') as EventType | null) ?? null;
    },
    async getEventType(id) {
      return (must(await db.from('event_types').select('*').eq('id', id).maybeSingle(), 'event type') as EventType | null) ?? null;
    },
    async getWeekly() {
      return must(await db.from('availability_rules').select('weekday,start_time,end_time'), 'rules').map((r: { weekday: number; start_time: string; end_time: string }) => ({ weekday: r.weekday, start: r.start_time.slice(0, 5), end: r.end_time.slice(0, 5) })) as WeeklyRule[];
    },
    async getOverrides(from, to) {
      return must(await db.from('day_overrides').select('day,windows').gte('day', from).lte('day', to), 'overrides') as DayOverride[];
    },
    async bookingsBetween(from, to) {
      return must(await db.from('bookings').select('*').eq('status', 'confirmed').is('deleted_at', null).lt('block_start', to).gt('block_end', from), 'bookings') as Booking[];
    },
    async eventsBetween(from, to) {
      return must(await db.from('calendar_events').select('*').eq('blocks_booking', true).is('deleted_at', null).lt('start_at', to).gt('end_at', from), 'events') as CalEvent[];
    },
    async feedData(since) {
      const bookings = must(await db.from('bookings').select('*').eq('status', 'confirmed').is('deleted_at', null).gte('end_at', since), 'feed bookings') as Booking[];
      const events = must(await db.from('calendar_events').select('*').is('deleted_at', null).gte('end_at', since), 'feed events') as CalEvent[];
      return { bookings, events };
    },
    async createBooking(n: NewBooking) {
      const { data, error } = await db.from('bookings').insert({ ...n, rescheduled_from: n.rescheduled_from ?? null }).select('*').single();
      if (error) {
        if (error.code === '23P01') return null; // exclusion_violation: someone else took the time
        throw new Error(`create booking: ${error.message}`);
      }
      return data as Booking;
    },
    async getBookingByToken(token) {
      return (must(await db.from('bookings').select('*').eq('manage_token', token).is('deleted_at', null).maybeSingle(), 'booking') as Booking | null) ?? null;
    },
    async cancelBooking(id, by) {
      const { data, error } = await db.from('bookings').update({ status: 'cancelled', cancelled_at: new Date().toISOString(), cancelled_by: by }).eq('id', id).eq('status', 'confirmed').select('*').maybeSingle();
      if (error) throw new Error(`cancel booking: ${error.message}`);
      return (data as Booking | null) ?? null;
    },
    async restoreBooking(id) {
      const { error } = await db.from('bookings').update({ status: 'confirmed', cancelled_at: null, cancelled_by: null }).eq('id', id);
      if (error) throw new Error(`restore booking: ${error.message}`);
    },
    async setEmailSent(id) {
      await db.from('bookings').update({ email_sent: true }).eq('id', id);
    },
  };
}
