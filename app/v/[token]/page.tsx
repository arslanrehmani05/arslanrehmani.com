import type { Metadata } from 'next';
import Link from 'next/link';
import { getVideoStore, safeCtaUrl } from '@/lib/video/server';
import { TOKEN_RE } from '@/lib/video/store';
import Player from './player';

export const dynamic = 'force-dynamic';

type Props = { params: { token: string }; searchParams: { preview?: string } };

const HOURS = 4;

async function load(token: string) {
  const store = getVideoStore();
  if (!store || !TOKEN_RE.test(token)) return null;
  try {
    const v = await store.getByToken(token);
    if (!v) return null;
    const [src, poster] = await Promise.all([store.signedUrl(v.storage_path, HOURS * 3600), v.poster_path ? store.signedUrl(v.poster_path, HOURS * 3600) : Promise.resolve(null)]);
    return src ? { v, src, poster } : null;
  } catch (e) {
    console.error('[video] page load failed', e);
    return null;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const store = getVideoStore();
  let title = 'Video';
  try { const v = store && TOKEN_RE.test(params.token) ? await store.getByToken(params.token) : null; if (v) title = v.title; } catch { /* keep the default */ }
  return { title, robots: { index: false, follow: false } };
}

export default async function WatchPage({ params, searchParams }: Props) {
  const found = await load(params.token);

  if (!found) {
    return (
      <section className="pt-20 md:pt-28 pb-24">
        <div className="max-w-xl mx-auto px-6">
          <h1 className="headline text-3xl sm:text-4xl">This video is not available.</h1>
          <p className="text-base text-text-muted leading-relaxed mt-5">The link may have been stopped, or it may be mistyped. If someone sent it to you, ask them for a new one.</p>
          <Link href="/" className="inline-block mt-8 text-sm text-text-primary underline underline-offset-4">Go to the homepage</Link>
        </div>
      </section>
    );
  }

  const { v, src, poster } = found;
  const cta = v.cta_label && v.cta_url ? safeCtaUrl(v.cta_url) : null;

  return (
    <section className="pt-10 md:pt-16 pb-20 md:pb-28">
      <div className="max-w-4xl mx-auto px-6">
        <h1 className="headline text-2xl sm:text-4xl">{v.title}</h1>
        <div className="mt-6">
          <Player token={v.token} src={src} poster={poster} mime={v.mime} track={searchParams.preview !== '1'} width={v.width} height={v.height} />
        </div>
        {(v.message || cta) && (
          <div className="mt-8 max-w-2xl">
            {v.message && <p className="text-base md:text-lg text-text-muted leading-relaxed whitespace-pre-line">{v.message}</p>}
            {cta && <a href={cta} className="btn-primary mt-6" rel="noopener noreferrer">{v.cta_label}</a>}
          </div>
        )}
      </div>
    </section>
  );
}
