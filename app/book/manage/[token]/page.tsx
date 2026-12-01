import type { Metadata } from 'next';
import ManageBooking from './manage';

export const metadata: Metadata = { title: 'Your booking', robots: { index: false, follow: false } };

export default function ManagePage({ params }: { params: { token: string } }) {
  return (
    <section className="pt-16 md:pt-24 pb-20 md:pb-28">
      <div className="max-w-xl mx-auto px-6">
        <ManageBooking token={params.token} />
      </div>
    </section>
  );
}
