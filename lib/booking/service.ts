// Booking rules on top of a store: what is free, and how a booking is made, moved or cancelled.
import { computeSlots, isSlotAvailable, blockOf, localDay, addDays, isValidTimeZone, type Interval, type SlotInput } from './engine';
import { parseBusy } from './busy';
import type { Booking, BookingStore, EventType, Settings } from './types';

const MIN = 60_000;
const DAY = 86_400_000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MAX_UPCOMING_PER_EMAIL = 3;

// ---- Outside calendars (busy time only) ----
const feedCache = new Map<string, { at: number; text: string }>();
const FEED_TTL = 5 * MIN;

/** Owner-entered feed URLs: https only, no local or private addresses. */
export function safeFeedUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim().replace(/^webcal:/i, 'https:'));
  } catch {
    return null;
  }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':') || h.startsWith('[')) return null; // no IP literals
  return u.toString();
}

async function fetchFeeds(settings: Settings, fromMs: number, toMs: number, f: typeof fetch): Promise<Interval[]> {
  const out: Interval[] = [];
  await Promise.all(
    settings.busy_feeds.map(async (feed) => {
      const url = safeFeedUrl(feed.url);
      if (!url) return;
      try {
        let hit = feedCache.get(url);
        if (!hit || Date.now() - hit.at > FEED_TTL) {
          const res = await f(url, { signal: AbortSignal.timeout(5000), headers: { accept: 'text/calendar' } });
          if (!res.ok) throw new Error(String(res.status));
          const text = (await res.text()).slice(0, 5_000_000);
          hit = { at: Date.now(), text };
          feedCache.set(url, hit);
        }
        out.push(...parseBusy(hit.text, fromMs, toMs));
      } catch (e) {
        // Fail open: a broken outside calendar must not take the booking page down.
        console.warn('[booking] busy feed failed', feed.name, e instanceof Error ? e.message : e);
      }
    }),
  );
  return out;
}

// ---- Availability ----
export async function slotInput(store: BookingStore, et: EventType, fromDay: string, toDay: string, now: number, opts: { excludeBookingId?: string; fetchImpl?: typeof fetch } = {}): Promise<SlotInput> {
  const settings = await store.getSettings();
  const from = new Date(Date.parse(`${fromDay}T00:00:00Z`) - 2 * DAY);
  const to = new Date(Date.parse(`${toDay}T00:00:00Z`) + 3 * DAY);
  const [weekly, overrides, bookings, events, outside] = await Promise.all([
    store.getWeekly(),
    store.getOverrides(fromDay, toDay),
    store.bookingsBetween(from.toISOString(), to.toISOString()),
    store.eventsBetween(from.toISOString(), to.toISOString()),
    fetchFeeds(settings, from.getTime(), to.getTime(), opts.fetchImpl ?? fetch),
  ]);
  const active = bookings.filter((b) => b.id !== opts.excludeBookingId);
  const busy: Interval[] = [
    ...active.map((b) => ({ start: Date.parse(b.block_start), end: Date.parse(b.block_end) })),
    ...events.map((e) => ({ start: Date.parse(e.start_at), end: Date.parse(e.end_at) })),
    ...outside,
  ];
  const countsByDay: Record<string, number> = {};
  for (const b of active) if (b.event_type_id === et.id) { const d = localDay(Date.parse(b.start_at), settings.owner_tz); countsByDay[d] = (countsByDay[d] ?? 0) + 1; }
  return { rules: et, weekly, overrides, busy, ownerTz: settings.owner_tz, now, fromDay, toDay, countsByDay };
}

export async function listSlots(store: BookingStore, et: EventType, fromDay: string, toDay: string, now = Date.now(), opts: { excludeBookingId?: string; fetchImpl?: typeof fetch } = {}): Promise<number[]> {
  return computeSlots(await slotInput(store, et, fromDay, toDay, now, opts));
}

// ---- Making, moving, cancelling ----
export type BookInput = { slug: string; start: number; name: string; email: string; tz: string; notes?: string; answer?: string; rescheduleToken?: string };
export type BookResult = { ok: true; booking: Booking; eventType: EventType; previous?: Booking } | { ok: false; error: 'invalid' | 'unavailable' | 'limit' | 'not_found'; message: string };

const clip = (s: unknown, n: number) => (typeof s === 'string' ? s.trim().slice(0, n) : '');

export async function book(store: BookingStore, input: BookInput, now = Date.now(), fetchImpl?: typeof fetch): Promise<BookResult> {
  const name = clip(input.name, 120);
  const email = clip(input.email, 254).toLowerCase();
  if (!name || !EMAIL.test(email) || !isValidTimeZone(input.tz) || !Number.isFinite(input.start)) return { ok: false, error: 'invalid', message: 'Please check your name, email and time.' };

  const et = await store.getEventTypeBySlug(input.slug);
  if (!et) return { ok: false, error: 'not_found', message: 'That meeting type is not available.' };
  const settings = await store.getSettings();

  let previous: Booking | null = null;
  if (input.rescheduleToken) {
    previous = await store.getBookingByToken(input.rescheduleToken);
    if (!previous || previous.status !== 'confirmed' || Date.parse(previous.start_at) < now) return { ok: false, error: 'not_found', message: 'That booking can no longer be changed.' };
  } else {
    const upcoming = await store.bookingsBetween(new Date(now).toISOString(), new Date(now + 400 * DAY).toISOString());
    if (upcoming.filter((b) => b.guest_email === email).length >= MAX_UPCOMING_PER_EMAIL) return { ok: false, error: 'limit', message: 'You already have several calls booked. Please use the link in your confirmation email to change one.' };
  }

  const day = localDay(input.start, settings.owner_tz);
  const si = await slotInput(store, et, day, day, now, { excludeBookingId: previous?.id, fetchImpl });
  if (!isSlotAvailable(si, input.start)) return { ok: false, error: 'unavailable', message: 'That time was just taken. Please pick another.' };

  const end = input.start + et.duration_min * MIN;
  const blk = blockOf(input.start, end, et.buffer_before_min, et.buffer_after_min);
  const row = {
    event_type_id: et.id,
    start_at: new Date(input.start).toISOString(),
    end_at: new Date(end).toISOString(),
    block_start: new Date(blk.start).toISOString(),
    block_end: new Date(blk.end).toISOString(),
    guest_name: name,
    guest_email: email,
    guest_tz: input.tz,
    // The columns are NOT NULL with an empty-string default, so send '' rather than null.
    notes: clip(input.notes, 2000),
    answer: clip(input.answer, 2000),
    rescheduled_from: previous?.id ?? null,
  };

  if (previous) await store.cancelBooking(previous.id, 'guest'); // frees the old time so the new one can overlap it
  let created: Booking | null = null;
  try {
    created = await store.createBooking(row);
  } catch (e) {
    if (previous) await store.restoreBooking(previous.id);
    throw e;
  }
  if (!created) {
    if (previous) await store.restoreBooking(previous.id);
    return { ok: false, error: 'unavailable', message: 'That time was just taken. Please pick another.' };
  }
  return { ok: true, booking: created, eventType: et, previous: previous ?? undefined };
}

export async function cancelByToken(store: BookingStore, token: string, now = Date.now()): Promise<Booking | null> {
  const b = await store.getBookingByToken(token);
  if (!b || b.status !== 'confirmed' || Date.parse(b.end_at) < now) return null;
  return store.cancelBooking(b.id, 'guest');
}

export { addDays, localDay };
