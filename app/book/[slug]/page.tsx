import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { getStore } from '@/lib/booking/server';
import Scheduler from './scheduler';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Pick a time', robots: { index: false } };

export default async function BookTypePage({ params }: { params: { slug: string } }) {
  const store = getStore();
  if (!store) notFound();
  const et = await store.getEventTypeBySlug(params.slug).catch(() => null);
  if (!et) notFound();

  return (
    <section className="pt-12 md:pt-20 pb-20 md:pb-28">
      <div className="max-w-5xl mx-auto px-6">
        <Link href="/book" className="inline-flex items-center gap-2 text-sm text-text-subtle hover:text-text-primary transition-colors"><ArrowLeft className="w-4 h-4" />All calls</Link>
        <h1 className="headline text-3xl sm:text-4xl mt-6">{et.title}</h1>
        <p className="text-sm font-mono text-text-subtle mt-3">{et.duration_min} minutes</p>
        {et.description && <p className="text-base text-text-muted leading-relaxed mt-4 max-w-2xl">{et.description}</p>}
        <div className="mt-10">
          <Scheduler slug={et.slug} title={et.title} question={et.question} />
        </div>
      </div>
    </section>
  );
}
