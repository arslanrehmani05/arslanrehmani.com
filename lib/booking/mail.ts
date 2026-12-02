// Email through Resend's REST API. Never throws: a failed email must not undo a booking.
import { buildCalendar } from './ics';
import type { Booking, EventType, Settings } from './types';

export const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || 'https://arslanrehmani.com').replace(/\/$/, '');
export const manageUrl = (b: Booking) => `${siteUrl()}/book/manage/${b.manage_token}`;

export function whenText(ms: number, tz: string): string {
  const d = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
  const z = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' }).formatToParts(new Date(ms)).find((p) => p.type === 'timeZoneName')?.value ?? tz;
  return `${d} (${z}, ${tz})`;
}

export function locationText(et: EventType): string {
  if (et.location_kind === 'video') return et.location_value || 'Video call, link to follow';
  if (et.location_kind === 'phone') return et.location_value ? `Phone: ${et.location_value}` : 'Phone call';
  return et.location_value || (et.location_kind === 'in_person' ? 'In person' : 'To be confirmed');
}

type Mail = { to: string; subject: string; text: string; ics?: { name: string; content: string } };

async function send(m: Mail, f: typeof fetch = fetch): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.BOOKING_FROM_EMAIL;
  if (!key || !from) {
    console.log('[booking mail] not configured, skipped:', m.subject, '->', m.to);
    return false;
  }
  try {
    const res = await f(process.env.RESEND_API_URL || 'https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [m.to],
        subject: m.subject,
        text: m.text,
        ...(m.ics ? { attachments: [{ filename: m.ics.name, content: Buffer.from(m.ics.content).toString('base64'), content_type: 'text/calendar; method=' + (m.ics.name.startsWith('cancel') ? 'CANCEL' : 'REQUEST') }] } : {}),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.warn('[booking mail] Resend refused', res.status, (await res.text()).slice(0, 300));
    return res.ok;
  } catch (e) {
    console.warn('[booking mail] failed', e instanceof Error ? e.message : e);
    return false;
  }
}

function invite(b: Booking, et: EventType, s: Settings, cancelled: boolean) {
  return buildCalendar({
    name: et.title,
    method: cancelled ? 'CANCEL' : 'REQUEST',
    events: [{
      uid: `${b.id}@arslanrehmani.com`,
      start: Date.parse(b.start_at),
      end: Date.parse(b.end_at),
      summary: `${et.title} with ${s.display_name}`,
      description: cancelled ? 'This call was cancelled.' : `Change or cancel: ${manageUrl(b)}`,
      location: locationText(et),
      status: cancelled ? 'CANCELLED' : 'CONFIRMED',
      sequence: cancelled ? 1 : 0,
      organizer: s.owner_email ? { name: s.display_name, email: s.owner_email } : undefined,
      attendees: [{ name: b.guest_name, email: b.guest_email }],
    }],
  });
}

/** A plain text email to one person (used for "someone watched your video"). */
export const sendPlainMail = (to: string, subject: string, text: string, f?: typeof fetch) => send({ to, subject, text }, f);

export async function sendBookingMail(kind: 'confirmed' | 'cancelled' | 'rescheduled', b: Booking, et: EventType, s: Settings, opts: { previous?: Booking; by?: 'guest' | 'owner'; fetchImpl?: typeof fetch } = {}): Promise<boolean> {
  const start = Date.parse(b.start_at);
  const guestWhen = whenText(start, b.guest_tz);
  const ownerWhen = whenText(start, s.owner_tz);
  const first = b.guest_name.split(' ')[0];
  const owner = s.owner_email || process.env.BOOKING_OWNER_EMAIL || '';
  const results: boolean[] = [];

  if (kind === 'cancelled') {
    results.push(await send({ to: b.guest_email, subject: `Cancelled: ${et.title} on ${new Intl.DateTimeFormat('en-US', { timeZone: b.guest_tz, month: 'short', day: 'numeric' }).format(start)}`, text: `Hi ${first},\n\nYour ${et.title} with me on ${guestWhen} has been cancelled.\n\nIf you would still like to talk, you can book a new time at ${siteUrl()}/book.\n\n${s.display_name}`, ics: { name: 'cancel.ics', content: invite(b, et, s, true) } }, opts.fetchImpl));
    if (owner) results.push(await send({ to: owner, subject: `Cancelled by ${opts.by ?? 'guest'}: ${b.guest_name}, ${ownerWhen}`, text: `${b.guest_name} <${b.guest_email}> cancelled ${et.title}.\n\nWas: ${ownerWhen}` }, opts.fetchImpl));
  } else {
    const moved = kind === 'rescheduled';
    results.push(await send({ to: b.guest_email, subject: `${moved ? 'Moved' : 'Confirmed'}: ${et.title} on ${new Intl.DateTimeFormat('en-US', { timeZone: b.guest_tz, month: 'short', day: 'numeric' }).format(start)}`, text: `Hi ${first},\n\nYour ${et.title} with me is ${moved ? 'moved and confirmed' : 'confirmed'}.\n\nWhen: ${guestWhen}\nLength: ${et.duration_min} minutes\nWhere: ${locationText(et)}\n\nThe invite is attached, so it will land in your calendar. To change the time or cancel, use this link:\n${manageUrl(b)}\n\n${s.display_name}`, ics: { name: 'invite.ics', content: invite(b, et, s, false) } }, opts.fetchImpl));
    if (owner) results.push(await send({ to: owner, subject: `${moved ? 'Moved' : 'New booking'}: ${b.guest_name}, ${ownerWhen}`, text: `${b.guest_name} <${b.guest_email}>\n${et.title}, ${et.duration_min} minutes\nWhen: ${ownerWhen}\nGuest time zone: ${b.guest_tz}\n${b.notes ? `\nNotes: ${b.notes}` : ''}${b.answer ? `\n${et.question || 'Answer'}: ${b.answer}` : ''}${opts.previous ? `\n\nReplaces the booking on ${whenText(Date.parse(opts.previous.start_at), s.owner_tz)}.` : ''}` }, opts.fetchImpl));
  }
  return results.every(Boolean);
}
