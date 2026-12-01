import { NextRequest, NextResponse } from 'next/server';
import { getStore, tooMany } from '@/lib/booking/server';
import { cancelByToken } from '@/lib/booking/service';
import { sendBookingMail, locationText } from '@/lib/booking/mail';

export const dynamic = 'force-dynamic';
const TOKEN = /^[a-f0-9]{16,64}$/;

export async function GET(req: NextRequest) {
  const store = getStore();
  const token = req.nextUrl.searchParams.get('token') ?? '';
  if (!store || !TOKEN.test(token)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  try {
    const b = await store.getBookingByToken(token);
    if (!b) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const [et, settings] = await Promise.all([store.getEventType(b.event_type_id), store.getSettings()]);
    return NextResponse.json({
      booking: { start_at: b.start_at, end_at: b.end_at, status: b.status, guest_name: b.guest_name, guest_email: b.guest_email, guest_tz: b.guest_tz },
      eventType: et ? { slug: et.slug, title: et.title, duration_min: et.duration_min, location: locationText(et), active: et.active } : null,
      owner: settings.display_name,
    }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    console.error('[booking] manage read failed', e);
    return NextResponse.json({ error: 'Could not load this booking.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const store = getStore();
  if (!store) return NextResponse.json({ ok: false, error: 'Booking is not available right now.' }, { status: 503 });
  const ip = (req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
  if (tooMany(`manage:${ip}`, 20)) return NextResponse.json({ ok: false, error: 'Too many attempts.' }, { status: 429 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid request' }, { status: 400 });
  }
  const token = String(body.token ?? '');
  if (!TOKEN.test(token) || body.action !== 'cancel') return NextResponse.json({ ok: false, error: 'Invalid request' }, { status: 400 });
  try {
    const b = await cancelByToken(store, token);
    if (!b) return NextResponse.json({ ok: false, error: 'This booking can no longer be cancelled.' }, { status: 409 });
    const [et, settings] = await Promise.all([store.getEventType(b.event_type_id), store.getSettings()]);
    if (et) await sendBookingMail('cancelled', b, et, settings, { by: 'guest' });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('[booking] cancel failed', e);
    return NextResponse.json({ ok: false, error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
