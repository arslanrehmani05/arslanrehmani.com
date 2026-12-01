import { NextRequest, NextResponse } from 'next/server';
import { getStore } from '@/lib/booking/server';
import { listSlots, addDays, localDay } from '@/lib/booking/service';

export const dynamic = 'force-dynamic';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: NextRequest) {
  const store = getStore();
  if (!store) return NextResponse.json({ error: 'Booking is not available right now.' }, { status: 503 });
  const q = req.nextUrl.searchParams;
  try {
    const et = await store.getEventTypeBySlug(q.get('slug') ?? '');
    if (!et) return NextResponse.json({ error: 'Unknown meeting type' }, { status: 404 });
    const settings = await store.getSettings();
    const now = Date.now();
    const today = localDay(now, settings.owner_tz);
    let from = q.get('from') ?? today;
    if (!DAY_RE.test(from) || from < today) from = today;
    let to = q.get('to') ?? addDays(from, 14);
    if (!DAY_RE.test(to) || to < from) to = addDays(from, 14);
    if (to > addDays(from, 62)) to = addDays(from, 62);
    const slots = await listSlots(store, et, from, to, now, { excludeBookingId: undefined });
    return NextResponse.json(
      { slots: slots.map((s) => new Date(s).toISOString()), from, to, today, lastDay: localDay(now + et.max_days_ahead * 86_400_000, settings.owner_tz), duration_min: et.duration_min, title: et.title, question: et.question },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch (e) {
    console.error('[booking] slots failed', e);
    return NextResponse.json({ error: 'Could not load times. Please try again.' }, { status: 500 });
  }
}
