'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Check } from 'lucide-react';

type Info = {
  booking: { start_at: string; end_at: string; status: 'confirmed' | 'cancelled'; guest_name: string; guest_tz: string };
  eventType: { slug: string; title: string; duration_min: number; location: string; active: boolean } | null;
  owner: string;
};

export default function ManageBooking({ token }: { token: string }) {
  const confirmed = useSearchParams().get('confirmed') === '1';
  const [info, setInfo] = useState<Info | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading');
  const [tz, setTz] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    setTz(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
    fetch(`/api/booking/manage?token=${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) return setState('missing');
        setInfo(await r.json());
        setState('ready');
      })
      .catch(() => setState('missing'));
  }, [token]);

  const cancel = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/booking/manage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, action: 'cancel' }) });
      const j = await r.json().catch(() => null);
      if (r.ok && j?.ok) setInfo((i) => (i ? { ...i, booking: { ...i.booking, status: 'cancelled' } } : i));
      else setError(j?.error || 'Something went wrong. Please try again.');
    } catch {
      setError('I could not reach the server. Please try again.');
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };

  if (state === 'loading') return <p className="text-sm font-mono text-text-subtle">Loading</p>;
  if (state === 'missing' || !info) return <p className="rounded-2xl bg-bg-secondary border border-border-color p-6 text-text-muted leading-relaxed">I could not find that booking. Check the link in your email, or <Link href="/book" className="text-text-primary underline underline-offset-4">book a new time</Link>.</p>;

  const { booking: b, eventType: et } = info;
  const start = new Date(b.start_at);
  const when = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(start);
  const past = Date.parse(b.end_at) < Date.now();
  const cancelled = b.status === 'cancelled';

  return (
    <div className="rounded-2xl bg-bg-secondary border border-border-color p-8">
      {confirmed && !cancelled && (
        <div className="mb-6">
          <div className="w-12 h-12 rounded-full border border-border-gold flex items-center justify-center"><Check className="w-6 h-6" /></div>
          <h1 className="headline text-3xl mt-5">You are booked.</h1>
          <p className="text-sm text-text-muted mt-2">I have sent the invite to your email. Keep that email: it has the link to change this booking.</p>
        </div>
      )}
      {(cancelled || !confirmed) && <h1 className="headline text-3xl mb-6">{cancelled ? 'Booking cancelled' : 'Your booking'}</h1>}

      <dl className="space-y-4 text-sm">
        <div><dt className="text-text-subtle font-mono text-xs uppercase tracking-wider">Call</dt><dd className="text-text-primary mt-1">{et?.title ?? 'Call'}{et ? `, ${et.duration_min} minutes` : ''}</dd></div>
        <div><dt className="text-text-subtle font-mono text-xs uppercase tracking-wider">When</dt><dd className={`mt-1 ${cancelled ? 'text-text-subtle line-through' : 'text-text-primary'}`}>{tz ? when : ''}</dd></div>
        {et && <div><dt className="text-text-subtle font-mono text-xs uppercase tracking-wider">Where</dt><dd className="text-text-primary mt-1">{et.location}</dd></div>}
      </dl>

      {error && <p role="alert" className="mt-5 text-sm text-text-muted border border-border-gold rounded-xl px-3 py-2">{error}</p>}

      {cancelled ? (
        <p className="mt-6 text-sm text-text-muted">This booking is cancelled. <Link href="/book" className="text-text-primary underline underline-offset-4">Book a new time</Link>.</p>
      ) : past ? (
        <p className="mt-6 text-sm text-text-muted">This call has already taken place.</p>
      ) : (
        <div className="mt-8 flex flex-wrap gap-3">
          {et?.active && <Link href={`/book/${et.slug}?reschedule=${token}`} className="btn-primary">Reschedule</Link>}
          {asking ? (
            <>
              <button type="button" onClick={cancel} disabled={busy} className="btn-ghost disabled:opacity-60">{busy ? 'Cancelling' : 'Yes, cancel it'}</button>
              <button type="button" onClick={() => setAsking(false)} className="btn-ghost">Keep it</button>
            </>
          ) : (
            <button type="button" onClick={() => setAsking(true)} className="btn-ghost">Cancel booking</button>
          )}
        </div>
      )}
    </div>
  );
}
