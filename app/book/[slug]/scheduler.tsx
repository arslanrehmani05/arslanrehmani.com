'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { localDay } from '@/lib/booking/engine';

type SlotsResponse = { slots: string[]; today: string; lastDay: string; error?: string };

const inputClass = 'w-full bg-bg-primary border border-border-color rounded-xl px-4 py-3 text-base text-text-primary placeholder:text-text-subtle focus:border-border-gold focus:outline-none';
const labelClass = 'block text-sm text-text-muted mb-2';
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function zones(): string[] {
  try {
    return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  } catch {
    return [];
  }
}

export default function Scheduler({ slug, title, question }: { slug: string; title: string; question: string | null }) {
  const router = useRouter();
  const search = useSearchParams();
  const rescheduleToken = search.get('reschedule') ?? '';

  const [tz, setTz] = useState('UTC');
  const [hour12, setHour12] = useState(true);
  const [data, setData] = useState<SlotsResponse | null>(null);
  const [loadError, setLoadError] = useState('');
  const [month, setMonth] = useState('');
  const [day, setDay] = useState('');
  const [chosen, setChosen] = useState('');
  const [guest, setGuest] = useState<{ name: string; email: string } | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [answer, setAnswer] = useState('');
  const [website, setWebsite] = useState(''); // honeypot
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    const z = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    setTz(z);
    setHour12(new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12 !== false);
  }, []);

  // When moving an existing booking, the name and email come from it.
  useEffect(() => {
    if (!rescheduleToken) return;
    fetch(`/api/booking/manage?token=${encodeURIComponent(rescheduleToken)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j?.booking && setGuest({ name: j.booking.guest_name, email: j.booking.guest_email }))
      .catch(() => null);
  }, [rescheduleToken]);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const first = await fetch(`/api/booking/slots?slug=${encodeURIComponent(slug)}&to=2999-01-01`);
      const j: SlotsResponse = await first.json();
      if (!first.ok) throw new Error(j.error || 'Could not load times.');
      setData(j);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load times.');
    }
  }, [slug]);
  useEffect(() => { load(); }, [load]);

  const byDay = useMemo(() => {
    const m: Record<string, string[]> = {};
    for (const s of data?.slots ?? []) (m[localDay(Date.parse(s), tz)] ??= []).push(s);
    return m;
  }, [data, tz]);
  const days = useMemo(() => Object.keys(byDay).sort(), [byDay]);

  // Start on the first day that has times.
  useEffect(() => {
    if (!days.length) return;
    if (!day || !byDay[day]) {
      setDay(days[0]);
      setMonth(days[0].slice(0, 7));
    }
  }, [days, byDay, day]);

  const fmtTime = (iso: string) => new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12 }).format(new Date(iso));
  const fmtDay = (d: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${d}T00:00:00Z`));

  const grid = useMemo(() => {
    if (!month) return [] as (string | null)[];
    const [y, m] = month.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const lead = (first.getUTCDay() + 6) % 7; // Monday first
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells: (string | null)[] = Array(lead).fill(null);
    for (let d = 1; d <= count; d++) cells.push(`${month}-${String(d).padStart(2, '0')}`);
    return cells;
  }, [month]);

  const shiftMonth = (n: number) => {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  };
  const canPrev = days.length > 0 && month > days[0].slice(0, 7);
  const canNext = days.length > 0 && month < days[days.length - 1].slice(0, 7);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chosen || busy) return;
    setBusy(true);
    setFormError('');
    try {
      const res = await fetch('/api/booking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, start: chosen, tz, name: guest?.name ?? name.trim(), email: guest?.email ?? email.trim(), notes: notes.trim(), answer: answer.trim(), website, manageToken: rescheduleToken || undefined }),
      });
      const j = await res.json().catch(() => null);
      if (res.ok && j?.ok && j.token) {
        router.push(`/book/manage/${j.token}?confirmed=1`);
        return;
      }
      setFormError(j?.error || 'Something went wrong. Please try again.');
      if (res.status === 409) {
        setChosen('');
        load();
      }
    } catch {
      setFormError('I could not reach the server. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (loadError) {
    return <p className="rounded-2xl bg-bg-secondary border border-border-color p-6 text-text-muted">{loadError}</p>;
  }
  if (!data) return <p className="text-text-subtle text-sm font-mono">Loading times</p>;
  if (!days.length) {
    return <p className="rounded-2xl bg-bg-secondary border border-border-color p-6 text-text-muted leading-relaxed">There are no open times right now. Please check back soon, or email me and I will find a time.</p>;
  }

  const zoneList = zones();
  const times = byDay[day] ?? [];

  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-8 md:gap-10">
      {rescheduleToken && <p className="md:col-span-12 text-sm text-text-muted rounded-xl border border-border-gold px-4 py-3">You are moving an existing booking. Pick a new time and the old one is released.</p>}

      <div className="md:col-span-7">
        <div className="flex items-center justify-between mb-4">
          <button type="button" aria-label="Previous month" disabled={!canPrev} onClick={() => shiftMonth(-1)} className="p-2 rounded-full border border-border-color disabled:opacity-30 hover:border-border-gold transition-colors"><ChevronLeft className="w-4 h-4" /></button>
          <h2 className="text-base font-medium text-text-primary" aria-live="polite">{month && new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${month}-01T00:00:00Z`))}</h2>
          <button type="button" aria-label="Next month" disabled={!canNext} onClick={() => shiftMonth(1)} className="p-2 rounded-full border border-border-color disabled:opacity-30 hover:border-border-gold transition-colors"><ChevronRight className="w-4 h-4" /></button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs font-mono text-text-subtle mb-1">{WEEK.map((w) => <span key={w}>{w}</span>)}</div>
        <div className="grid grid-cols-7 gap-1">
          {grid.map((d, i) =>
            d === null ? <span key={`b${i}`} /> : byDay[d] ? (
              <button key={d} type="button" data-day={d} aria-pressed={d === day} onClick={() => { setDay(d); setChosen(''); }} className={`aspect-square rounded-xl text-sm transition-colors ${d === day ? 'bg-text-primary text-bg-primary font-medium' : 'border border-border-color text-text-primary hover:border-border-gold'}`}>{Number(d.slice(8))}</button>
            ) : (
              <span key={d} className="aspect-square flex items-center justify-center text-sm text-text-subtle/50">{Number(d.slice(8))}</span>
            ),
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-text-subtle">
          <label className="inline-flex items-center gap-2">Time zone
            <select value={tz} onChange={(e) => { setTz(e.target.value); setChosen(''); setDay(''); }} className="bg-bg-primary border border-border-color rounded-lg px-2 py-1 text-text-muted max-w-[16rem]">
              {(zoneList.includes(tz) ? zoneList : [tz, ...zoneList]).map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
            </select>
          </label>
          <button type="button" onClick={() => setHour12((v) => !v)} className="underline underline-offset-4 hover:text-text-primary">{hour12 ? 'Use 24-hour time' : 'Use 12-hour time'}</button>
        </div>
      </div>

      <div className="md:col-span-5">
        {day && <h3 className="text-sm text-text-muted mb-3">{fmtDay(day)}</h3>}
        <div className="grid grid-cols-2 gap-2">
          {times.map((t) => (
            <button key={t} type="button" data-slot={t} aria-pressed={t === chosen} onClick={() => setChosen(t)} className={`rounded-xl px-3 py-3 text-sm transition-colors ${t === chosen ? 'bg-text-primary text-bg-primary font-medium' : 'border border-border-color text-text-primary hover:border-border-gold'}`}>{fmtTime(t)}</button>
          ))}
        </div>

        {chosen && (
          <form onSubmit={submit} className="mt-6 rounded-2xl bg-bg-secondary border border-border-color p-5 space-y-4">
            <p className="text-sm text-text-muted">{title}, {fmtDay(localDay(Date.parse(chosen), tz))} at {fmtTime(chosen)}</p>
            {!guest && (
              <>
                <div><label htmlFor="b-name" className={labelClass}>Name</label><input id="b-name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className={inputClass} /></div>
                <div><label htmlFor="b-email" className={labelClass}>Email</label><input id="b-email" type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className={inputClass} /></div>
                {question && <div><label htmlFor="b-answer" className={labelClass}>{question}</label><textarea id="b-answer" rows={3} maxLength={2000} value={answer} onChange={(e) => setAnswer(e.target.value)} className={inputClass} /></div>}
                <div><label htmlFor="b-notes" className={labelClass}>Anything else I should know (optional)</label><textarea id="b-notes" rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} /></div>
              </>
            )}
            <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden"><label>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label></div>
            {formError && <p role="alert" className="text-sm text-text-muted border border-border-gold rounded-xl px-3 py-2">{formError}</p>}
            <button type="submit" disabled={busy} className="btn-primary w-full disabled:opacity-60">{busy ? 'Booking' : rescheduleToken ? 'Confirm new time' : 'Confirm booking'}</button>
          </form>
        )}
      </div>
    </div>
  );
}

