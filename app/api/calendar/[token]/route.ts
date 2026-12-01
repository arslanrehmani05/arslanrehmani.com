import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { getStore } from '@/lib/booking/server';
import { buildCalendar, type IcsEvent } from '@/lib/booking/ics';
import { addDays, localDay } from '@/lib/booking/engine';
import { locationText, manageUrl } from '@/lib/booking/mail';

export const dynamic = 'force-dynamic';

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** The private feed the iPhone subscribes to. The secret token in the address is the only key, so it is never listed anywhere public. */
export async function GET(_req: NextRequest, { params }: { params: { token: string } }) {
  const store = getStore();
  if (!store) return new NextResponse('Not found', { status: 404 });
  try {
    const settings = await store.getSettings();
    if (!settings.feed_token || !same(params.token.replace(/\.ics$/, ''), settings.feed_token)) return new NextResponse('Not found', { status: 404 });
    const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
    const [{ bookings, events }, types] = await Promise.all([store.feedData(since), store.listEventTypes(false)]);
    const byId = new Map(types.map((t) => [t.id, t]));
    const out: IcsEvent[] = [];
    for (const b of bookings) {
      const et = byId.get(b.event_type_id);
      out.push({
        uid: `${b.id}@arslanrehmani.com`,
        start: Date.parse(b.start_at),
        end: Date.parse(b.end_at),
        summary: `${et?.title ?? 'Call'}: ${b.guest_name}`,
        description: `${b.guest_name} <${b.guest_email}>\nGuest time zone: ${b.guest_tz}${b.notes ? `\nNotes: ${b.notes}` : ''}${b.answer ? `\n${et?.question || 'Answer'}: ${b.answer}` : ''}\nManage: ${manageUrl(b)}`,
        location: et ? locationText(et) : undefined,
        modified: Date.parse(b.cancelled_at ?? b.created_at),
      });
    }
    for (const e of events) {
      const s = Date.parse(e.start_at), en = Date.parse(e.end_at);
      const base = { uid: `${e.id}@arslanrehmani.com`, summary: e.title, description: e.notes ?? undefined, location: e.location ?? undefined, transparent: !e.blocks_booking };
      if (e.all_day) {
        const first = localDay(s, settings.owner_tz);
        const last = localDay(Math.max(s, en - 1), settings.owner_tz);
        out.push({ ...base, start: dayMs(first), end: dayMs(addDays(last, 1)), allDay: true });
      } else out.push({ ...base, start: s, end: en });
    }
    const ics = buildCalendar({ name: `${settings.display_name}: bookings`, events: out, refreshHours: 1 });
    return new NextResponse(ics, { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, max-age=0, must-revalidate', 'content-disposition': 'inline; filename="bookings.ics"' } });
  } catch (e) {
    console.error('[booking] feed failed', e);
    return new NextResponse('Unavailable', { status: 503 });
  }
}
