import { NextRequest, NextResponse } from 'next/server';
import { getStore, tooMany } from '@/lib/booking/server';
import { book } from '@/lib/booking/service';
import { sendBookingMail } from '@/lib/booking/mail';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const store = getStore();
  if (!store) return NextResponse.json({ ok: false, error: 'Booking is not available right now.' }, { status: 503 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid request' }, { status: 400 });
  }
  // Honeypot: bots fill the hidden field. Pretend it worked.
  if (typeof body.website === 'string' && body.website.trim()) return NextResponse.json({ ok: true });

  const ip = (req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
  if (tooMany(`book:${ip}`)) return NextResponse.json({ ok: false, error: 'Too many attempts. Please try again in a few minutes.' }, { status: 429 });

  try {
    const r = await book(store, {
      slug: String(body.slug ?? ''),
      start: Date.parse(String(body.start ?? '')),
      name: String(body.name ?? ''),
      email: String(body.email ?? ''),
      tz: String(body.tz ?? ''),
      notes: typeof body.notes === 'string' ? body.notes : undefined,
      answer: typeof body.answer === 'string' ? body.answer : undefined,
      rescheduleToken: typeof body.manageToken === 'string' && body.manageToken ? body.manageToken : undefined,
    });
    if (!r.ok) return NextResponse.json({ ok: false, error: r.message, code: r.error }, { status: r.error === 'unavailable' ? 409 : r.error === 'limit' ? 429 : r.error === 'not_found' ? 404 : 400 });

    console.log('[Booking]', { id: r.booking.id, start: r.booking.start_at, email: r.booking.guest_email });
    const settings = await store.getSettings();
    const sent = await sendBookingMail(r.previous ? 'rescheduled' : 'confirmed', r.booking, r.eventType, settings, { previous: r.previous });
    if (sent) await store.setEmailSent(r.booking.id);
    return NextResponse.json({ ok: true, token: r.booking.manage_token, emailed: sent });
  } catch (e) {
    console.error('[booking] create failed', e);
    return NextResponse.json({ ok: false, error: 'Something went wrong and the booking was not saved. Please try again.' }, { status: 500 });
  }
}
