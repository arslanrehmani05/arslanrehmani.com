// Turns an outside calendar feed (.ics text) into busy intervals. Pure: the caller fetches the text.
import ICAL from 'ical.js';
import type { Interval } from './engine';

const MAX_OCCURRENCES = 2000;

/** Busy intervals that overlap [fromMs, toMs). Ignores all-day, free ("transparent") and cancelled events; expands repeats and honours changed or removed single occurrences. */
export function parseBusy(ics: string, fromMs: number, toMs: number): Interval[] {
  const root = new ICAL.Component(ICAL.parse(ics));
  for (const tz of root.getAllSubcomponents('vtimezone')) {
    try {
      ICAL.TimezoneService.register(tz);
    } catch {
      /* a bad zone definition should not stop the rest */
    }
  }

  const events: InstanceType<typeof ICAL.Event>[] = [];
  const exceptions: InstanceType<typeof ICAL.Event>[] = [];
  for (const c of root.getAllSubcomponents('vevent')) {
    const e = new ICAL.Event(c);
    (c.hasProperty('recurrence-id') ? exceptions : events).push(e);
  }
  const byUid = new Map(events.map((e) => [e.uid, e]));
  for (const x of exceptions) byUid.get(x.uid)?.relateException(x);

  const out: Interval[] = [];
  const add = (start: number, end: number) => {
    if (end > fromMs && start < toMs) out.push({ start, end: Math.max(end, start + 1) });
  };
  const counts = (e: InstanceType<typeof ICAL.Event>) => {
    const c = e.component;
    if (e.startDate?.isDate) return false;
    if (String(c.getFirstPropertyValue('transp') ?? '').toUpperCase() === 'TRANSPARENT') return false;
    if (String(c.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') return false;
    return true;
  };

  for (const e of events) {
    if (!counts(e)) continue;
    if (!e.isRecurring()) {
      add(e.startDate.toUnixTime() * 1000, e.endDate.toUnixTime() * 1000);
      continue;
    }
    const it = e.iterator();
    for (let n = 0, next = it.next(); next && n < MAX_OCCURRENCES; next = it.next(), n++) {
      const d = e.getOccurrenceDetails(next);
      const s = d.startDate.toUnixTime() * 1000;
      if (s >= toMs) break;
      if (d.item !== e && !counts(d.item)) continue; // an edited occurrence that became free or cancelled
      add(s, d.endDate.toUnixTime() * 1000);
    }
  }
  // Detached changes whose master is not in the feed still block time.
  for (const x of exceptions) if (!byUid.has(x.uid) && counts(x)) add(x.startDate.toUnixTime() * 1000, x.endDate.toUnixTime() * 1000);
  return out.sort((a, b) => a.start - b.start);
}
