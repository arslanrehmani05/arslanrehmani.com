'use client';

import { useEffect, useRef } from 'react';

/** Plays the video and tells the server when it is played and how far people get. Preview mode reports nothing. */
export default function Player({ token, src, poster, mime, track, width, height }: { token: string; src: string; poster: string | null; mime: string; track: boolean; width: number | null; height: number | null }) {
  const ref = useRef<HTMLVideoElement>(null);
  const lastSent = useRef(0);
  const best = useRef(0);

  const send = (kind: 'play' | 'progress', pct: number) => {
    if (!track) return;
    try {
      fetch(`/api/video/${token}/event`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, pct }), keepalive: true }).catch(() => {});
    } catch { /* never get in the way of watching */ }
  };

  const pct = () => { const v = ref.current; return v && v.duration > 0 ? Math.round((v.currentTime / v.duration) * 100) : 0; };

  useEffect(() => {
    const flush = () => { if (best.current > lastSent.current) { send('progress', best.current); lastSent.current = best.current; } };
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    return () => { document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', flush); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, token]);

  return (
    <video
      ref={ref}
      controls
      playsInline
      preload="metadata"
      controlsList="nodownload"
      poster={poster ?? undefined}
      width={width ?? undefined}
      height={height ?? undefined}
      className="w-full rounded-2xl border border-border-color bg-black"
      data-testid="player"
      onPlay={() => {
        const key = `watched:${token}`;
        try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch { /* still count it */ }
        send('play', 0);
      }}
      onTimeUpdate={() => {
        const p = pct();
        if (p > best.current) best.current = p;
        if (best.current - lastSent.current >= 10) { send('progress', best.current); lastSent.current = best.current; }
      }}
      onEnded={() => { best.current = 100; send('progress', 100); lastSent.current = 100; }}
    >
      <source src={src} type={mime} />
      Your browser cannot play this video.
    </video>
  );
}
