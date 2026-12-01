import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Clock } from 'lucide-react';
import { getStore } from '@/lib/booking/server';
import { BUSINESS_EMAILS } from '@/lib/emails';
import type { EventType } from '@/lib/booking/types';

export const metadata: Metadata = {
  title: 'Book a call',
  description: 'Pick a time that suits you. The times are shown in your own time zone.',
  alternates: { canonical: '/book' },
};
export const dynamic = 'force-dynamic';

async function load(): Promise<EventType[] | null> {
  const store = getStore();
  if (!store) return null;
  try {
    return await store.listEventTypes(true);
  } catch (e) {
    console.error('[booking] /book load failed', e);
    return null;
  }
}

export default async function BookPage() {
  const types = await load();
  const email = BUSINESS_EMAILS.business.email;

  return (
    <section className="pt-16 md:pt-24 pb-20 md:pb-28">
      <div className="max-w-3xl mx-auto px-6">
        <span className="eyebrow mb-4">Book a call</span>
        <h1 className="headline text-4xl sm:text-5xl">Pick a time.</h1>
        <p className="text-base md:text-lg text-text-muted leading-relaxed mt-6">
          Choose the kind of call, then a time. You see every time in your own time zone, and you get an invite by email.
        </p>

        {types && types.length > 0 ? (
          <ul className="mt-10 space-y-4">
            {types.map((t) => (
              <li key={t.id}>
                <Link href={`/book/${t.slug}`} className="group flex items-center justify-between gap-6 rounded-2xl bg-bg-secondary border border-border-color hover:border-border-gold transition-colors p-6">
                  <div>
                    <h2 className="text-lg font-medium text-text-primary">{t.title}</h2>
                    {t.description && <p className="text-sm text-text-muted mt-1 leading-relaxed">{t.description}</p>}
                    <p className="text-xs font-mono text-text-subtle mt-3 inline-flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" />{t.duration_min} minutes</p>
                  </div>
                  <ArrowRight className="w-5 h-5 text-text-subtle shrink-0 transition-transform group-hover:translate-x-0.5" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-10 rounded-2xl bg-bg-secondary border border-border-color p-8">
            <p className="text-base text-text-muted leading-relaxed">
              Online booking is not open right now. Email me at{' '}
              <a href={`mailto:${email}`} className="text-text-primary underline underline-offset-4">{email}</a>{' '}
              and I will find a time with you.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
