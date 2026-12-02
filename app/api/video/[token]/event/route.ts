import { NextRequest, NextResponse } from 'next/server';
import { getVideoStore } from '@/lib/video/server';
import { TOKEN_RE } from '@/lib/video/store';
import { tooMany, getStore } from '@/lib/booking/server';
import { sendPlainMail, whenText } from '@/lib/booking/mail';

export const dynamic = 'force-dynamic';

/** The watch page reports a play (counts a view) and how far through the video someone got. */
export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const store = getVideoStore();
  if (!store || !TOKEN_RE.test(params.token)) return NextResponse.json({ ok: false }, { status: 404 });
  const ip = (req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
  if (tooMany(`video:${ip}:${params.token}`, 240)) return NextResponse.json({ ok: false }, { status: 429 });

  let body: { kind?: unknown; pct?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }
  const play = body.kind === 'play';
  if (!play && body.kind !== 'progress') return NextResponse.json({ ok: false }, { status: 400 });
  const pct = Math.max(0, Math.min(100, Math.round(Number(body.pct) || 0)));

  try {
    const r = await store.record(params.token, play, pct);
    if (!r) return NextResponse.json({ ok: false }, { status: 404 });
    // The first time anyone plays it, tell the owner. Later plays are in the admin, not in the inbox.
    if (play && r.view_count === 1) {
      let to = process.env.BOOKING_OWNER_EMAIL || '';
      let tz = 'UTC';
      try { const s = await getStore()?.getSettings(); if (s) { to = s.owner_email || to; tz = s.owner_tz; } } catch { /* settings are optional here */ }
      if (to) await sendPlainMail(to, `Watched: ${r.title}`, `Someone just played your video "${r.title}".\n\nTime: ${whenText(Date.now(), tz)}\n\nThis is the first time it has been played. Later plays and how far people got are in Work, Recorder, Shared links.`);
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('[video] event failed', e);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
