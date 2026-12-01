// In-memory store for local development and tests. Resets on restart. Never used in production unless BOOKING_STORE=memory is set on purpose.
import { randomBytes, randomUUID } from 'node:crypto';
import type { Booking, BookingStore, CalEvent, DayOverride, EventType, NewBooking, Settings, WeeklyRule } from './types';

const overlap = (aS: number, aE: number, bS: number, bE: number) => aS < bE && bS < aE;

export function createMemoryStore(seed = true): BookingStore & { _bookings: Booking[]; _events: CalEvent[]; _types: EventType[]; _settings: Settings; _overrides: DayOverride[] } {
  const settings: Settings = { owner_tz: 'Asia/Karachi', display_name: 'Arslan Rehmani', owner_email: null, feed_token: process.env.BOOKING_MEMORY_FEED_TOKEN || randomBytes(16).toString('hex'), busy_feeds: [] };
  const types: EventType[] = seed
    ? [{ id: 'et1', slug: 'intro', title: 'Intro call', description: 'A short call to see whether I can help.', duration_min: 30, buffer_before_min: 0, buffer_after_min: 10, min_notice_min: 720, max_days_ahead: 45, slot_step_min: 30, max_per_day: null, location_kind: 'video', location_value: null, question: 'What would you like to talk about?', active: true, sort: 0 }]
    : [];
  const weekly: WeeklyRule[] = seed ? [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: '14:00', end: '20:00' })) : [];
  const overrides: DayOverride[] = [];
  const bookings: Booking[] = [];
  const events: CalEvent[] = [];

  return {
    _bookings: bookings,
    _events: events,
    _types: types,
    _settings: settings,
    _overrides: overrides,
    async getSettings() { return settings; },
    async listEventTypes(onlyActive) { return types.filter((t) => !onlyActive || t.active).sort((a, b) => a.sort - b.sort); },
    async getEventTypeBySlug(slug) { return types.find((t) => t.slug === slug && t.active) ?? null; },
    async getEventType(id) { return types.find((t) => t.id === id) ?? null; },
    async getWeekly() { return weekly; },
    async getOverrides(from, to) { return overrides.filter((o) => o.day >= from && o.day <= to); },
    async bookingsBetween(from, to) {
      const f = Date.parse(from), t = Date.parse(to);
      return bookings.filter((b) => b.status === 'confirmed' && overlap(Date.parse(b.block_start), Date.parse(b.block_end), f, t));
    },
    async eventsBetween(from, to) {
      const f = Date.parse(from), t = Date.parse(to);
      return events.filter((e) => e.blocks_booking && overlap(Date.parse(e.start_at), Date.parse(e.end_at), f, t));
    },
    async feedData(since) {
      const s = Date.parse(since);
      return { bookings: bookings.filter((b) => b.status === 'confirmed' && Date.parse(b.end_at) >= s), events: events.filter((e) => Date.parse(e.end_at) >= s) };
    },
    async createBooking(n: NewBooking) {
      const bs = Date.parse(n.block_start), be = Date.parse(n.block_end);
      if (bookings.some((b) => b.status === 'confirmed' && overlap(bs, be, Date.parse(b.block_start), Date.parse(b.block_end)))) return null;
      const b: Booking = { id: randomUUID(), ...n, rescheduled_from: n.rescheduled_from ?? null, status: 'confirmed', manage_token: randomBytes(16).toString('hex'), cancelled_at: null, cancelled_by: null, created_at: new Date().toISOString() };
      bookings.push(b);
      return b;
    },
    async getBookingByToken(token) { return bookings.find((b) => b.manage_token === token) ?? null; },
    async cancelBooking(id, by) {
      const b = bookings.find((x) => x.id === id && x.status === 'confirmed');
      if (!b) return null;
      b.status = 'cancelled';
      b.cancelled_at = new Date().toISOString();
      b.cancelled_by = by;
      return b;
    },
    async restoreBooking(id) {
      const b = bookings.find((x) => x.id === id);
      if (b) { b.status = 'confirmed'; b.cancelled_at = null; b.cancelled_by = null; }
    },
    async setEmailSent() {},
  };
}
