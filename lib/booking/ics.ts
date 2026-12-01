// Pure iCalendar (.ics) writer. Used for the iPhone subscription feed, guest invites and cancellations.

export type IcsEvent = {
  uid: string;
  start: number; // ms; for all-day events, UTC midnight of the first day
  end: number; // ms; for all-day events, UTC midnight of the day after the last
  allDay?: boolean;
  summary: string;
  description?: string;
  location?: string;
  url?: string;
  status?: 'CONFIRMED' | 'CANCELLED';
  sequence?: number;
  modified?: number;
  organizer?: { name: string; email: string };
  attendees?: { name: string; email: string }[];
  /** Shown as free time rather than busy. */
  transparent?: boolean;
};

const pad = (n: number) => String(n).padStart(2, '0');

export function icsUtc(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}
export function icsDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

export const icsEscape = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\;').replace(/,/g, '\\,');

/** Lines longer than 75 bytes are folded onto continuation lines that start with a space. */
export function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (bytes + n > limit) {
      out.push(cur);
      cur = '';
      bytes = 0;
      limit = 74; // the leading space takes one byte
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const mailto = (e: string) => `mailto:${e.replace(/[^\w.+@-]/g, '')}`;
const cn = (n: string) => `CN="${n.replace(/["\r\n]/g, '')}"`;

export function buildCalendar(o: { name: string; events: IcsEvent[]; method?: 'PUBLISH' | 'REQUEST' | 'CANCEL'; refreshHours?: number; now?: number }): string {
  const now = o.now ?? Date.now();
  const L: string[] = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Arslan Rehmani//Booking//EN', 'CALSCALE:GREGORIAN', `METHOD:${o.method ?? 'PUBLISH'}`];
  if (o.method === undefined || o.method === 'PUBLISH') {
    L.push(`X-WR-CALNAME:${icsEscape(o.name)}`);
    if (o.refreshHours) {
      L.push(`REFRESH-INTERVAL;VALUE=DURATION:PT${o.refreshHours}H`, `X-PUBLISHED-TTL:PT${o.refreshHours}H`);
    }
  }
  for (const e of o.events) {
    L.push('BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${icsUtc(e.modified ?? now)}`);
    if (e.allDay) L.push(`DTSTART;VALUE=DATE:${icsDate(e.start)}`, `DTEND;VALUE=DATE:${icsDate(e.end)}`);
    else L.push(`DTSTART:${icsUtc(e.start)}`, `DTEND:${icsUtc(e.end)}`);
    L.push(`SUMMARY:${icsEscape(e.summary)}`);
    if (e.description) L.push(`DESCRIPTION:${icsEscape(e.description)}`);
    if (e.location) L.push(`LOCATION:${icsEscape(e.location)}`);
    if (e.url) L.push(`URL:${e.url}`);
    L.push(`STATUS:${e.status ?? 'CONFIRMED'}`, `SEQUENCE:${e.sequence ?? 0}`, `TRANSP:${e.transparent ? 'TRANSPARENT' : 'OPAQUE'}`);
    if (e.organizer) L.push(`ORGANIZER;${cn(e.organizer.name)}:${mailto(e.organizer.email)}`);
    for (const a of e.attendees ?? []) L.push(`ATTENDEE;${cn(a.name)};ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED:${mailto(a.email)}`);
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}
