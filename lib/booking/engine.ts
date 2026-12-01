// Pure booking logic: time zones and available slots. No imports, no I/O, so it can be tested on its own.

export type Interval = { start: number; end: number }; // milliseconds since epoch
export type Window = { start: string; end: string }; // 'HH:MM' in the owner's time zone
export type Rule = { weekday: number; start: string; end: string }; // weekday 0 = Sunday
export type Override = { day: string; windows: Window[] }; // windows [] = closed that day

export type SlotRules = {
  duration_min: number;
  buffer_before_min: number;
  buffer_after_min: number;
  min_notice_min: number;
  max_days_ahead: number;
  slot_step_min: number;
  max_per_day: number | null;
};

const MIN = 60_000;
const DAY = 86_400_000;

const formatters = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    formatters.set(tz, f);
  }
  return f;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The wall-clock parts of an instant in a zone. */
export function localParts(ms: number, tz: string) {
  const p: Record<string, number> = {};
  for (const part of fmt(tz).formatToParts(new Date(ms))) if (part.type !== 'literal') p[part.type] = Number(part.value);
  return { year: p.year, month: p.month, day: p.day, hour: p.hour, minute: p.minute, second: p.second };
}

/** How many minutes the zone is ahead of UTC at that instant. */
export function offsetMinutes(ms: number, tz: string): number {
  const p = localParts(ms, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / MIN);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 'yyyy-mm-dd' of an instant in a zone. */
export function localDay(ms: number, tz: string): string {
  const p = localParts(ms, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export function weekdayOf(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** The instant when a zone's clock shows `day` `hhmm`. Returns null when that time does not exist (the hour skipped by daylight saving). */
export function zonedToUtc(day: string, hhmm: string, tz: string): number | null {
  const [y, mo, d] = day.split('-').map(Number);
  const mins = toMinutes(hhmm);
  const local = Date.UTC(y, mo - 1, d, 0, mins);
  let guess = local - offsetMinutes(local, tz) * MIN;
  guess = local - offsetMinutes(guess, tz) * MIN;
  const back = localParts(guess, tz);
  if (back.year !== y || back.month !== mo || back.day !== d || back.hour * 60 + back.minute !== mins) return null;
  return guess;
}

const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;

export type SlotInput = {
  rules: SlotRules;
  weekly: Rule[];
  overrides: Override[];
  /** Everything that is already taken, buffers included for bookings. */
  busy: Interval[];
  ownerTz: string;
  now: number;
  /** First and last owner-local day to list, inclusive. */
  fromDay: string;
  toDay: string;
  /** Confirmed bookings of this event type per owner-local day, for max_per_day. */
  countsByDay?: Record<string, number>;
};

/** Start times (ms) a guest can book, in ascending order. */
export function computeSlots(i: SlotInput): number[] {
  const r = i.rules;
  const earliest = i.now + r.min_notice_min * MIN;
  const lastDay = localDay(i.now + r.max_days_ahead * DAY, i.ownerTz);
  const out = new Set<number>();
  const byDay = new Map(i.overrides.map((o) => [o.day, o.windows]));

  for (let day = i.fromDay; day <= i.toDay && day <= lastDay; day = addDays(day, 1)) {
    if (r.max_per_day != null && (i.countsByDay?.[day] ?? 0) >= r.max_per_day) continue;
    const windows: Window[] = byDay.get(day) ?? i.weekly.filter((w) => w.weekday === weekdayOf(day)).map((w) => ({ start: w.start.slice(0, 5), end: w.end.slice(0, 5) }));
    for (const w of windows) {
      const ws = zonedToUtc(day, w.start, i.ownerTz);
      const we = w.end === '24:00' ? zonedToUtc(addDays(day, 1), '00:00', i.ownerTz) : zonedToUtc(day, w.end, i.ownerTz);
      if (ws == null || we == null || we <= ws) continue;
      for (let s = ws; s + r.duration_min * MIN <= we; s += r.slot_step_min * MIN) {
        if (s < earliest) continue;
        const block = { start: s - r.buffer_before_min * MIN, end: s + (r.duration_min + r.buffer_after_min) * MIN };
        if (i.busy.some((b) => overlaps(block, b))) continue;
        out.add(s);
      }
    }
  }
  return Array.from(out).sort((a, b) => a - b);
}

/** True when `start` is still a valid slot right now. Used again at booking time, so a stale page cannot book a taken time. */
export function isSlotAvailable(i: SlotInput, start: number): boolean {
  const day = localDay(start, i.ownerTz);
  return computeSlots({ ...i, fromDay: day, toDay: day }).includes(start);
}

/** A confirmed booking's block, with its buffers. */
export const blockOf = (start: number, end: number, before: number, after: number): Interval => ({ start: start - before * MIN, end: end + after * MIN });

/** Slots grouped by the guest's own local day, for the booking page. */
export function groupByGuestDay(slots: number[], guestTz: string): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const s of slots) (out[localDay(s, guestTz)] ??= []).push(s);
  return out;
}
