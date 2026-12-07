'use client';
import { useEffect, useRef } from 'react';
import { youtubeId } from '@/lib/youtube';

/** mp4/webm или HLS (.m3u8, через hls.js). Для фона — muted + autoplay + loop. */
export function VideoPlayer({ src, poster, background = false, className = '' }: { src: string; poster?: string; background?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const yt = youtubeId(src);
  useEffect(() => {
    const v = ref.current; if (!v || yt) return;
    let hls: import('hls.js').default | null = null;
    let cancelled = false;
    if (/\.m3u8($|\?)/.test(src) && !v.canPlayType('application/vnd.apple.mpegurl')) {
      import('hls.js').then(({ default: Hls }) => {
        if (cancelled || !Hls.isSupported()) return;
        hls = new Hls({ capLevelToPlayerSize: true, maxBufferLength: 20 });
        hls.loadSource(src); hls.attachMedia(v);
      });
    } else v.src = src;
    if (background) v.play().catch(() => {});
    return () => { cancelled = true; hls?.destroy(); v.removeAttribute('src'); v.load(); };
  }, [src, background, yt]);
  if (yt) return null; // YouTube проигрывается встроенным плеером в окне трейлера, а не как фон
  return (
    <video ref={ref} className={className} poster={poster} muted={background} loop={background} playsInline autoPlay={background}
      controls={!background} preload={background ? 'metadata' : 'auto'} aria-hidden={background} />
  );
}
