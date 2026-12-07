'use client';
import { useState } from 'react';
import type { Movie } from '@/lib/api';
import { Modal } from './ui';
import { VideoPlayer } from './VideoPlayer';
import { youtubeId } from '@/lib/youtube';
import { useT } from '@/lib/i18n';

export function TrailerModal({ movie, open, onClose }: { movie: Movie | null; open: boolean; onClose: () => void }) {
  const [hq, setHq] = useState(false); const t = useT();
  if (!movie) return null;
  const src = hq && movie.trailer_url_4k ? movie.trailer_url_4k : movie.trailer_url;
  const yt = youtubeId(src);
  return (
    <Modal open={open} onClose={onClose} title={t('Трейлер: {title}', { title: movie.title })} wide>
      {src ? (
        <>
          <div className="aspect-video overflow-hidden rounded-xl bg-black">
            {yt ? (
              <iframe key={yt} className="h-full w-full" src={`https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&rel=0&modestbranding=1`}
                title={t('Трейлер: {title}', { title: movie.title })} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
            ) : <VideoPlayer key={src} src={src} className="h-full w-full" />}
          </div>
          {yt && <p className="mt-3 text-xs text-slate-400">{t('Видео не открывается?')} <a className="underline hover:text-white" href={`https://www.youtube.com/watch?v=${yt}`} target="_blank" rel="noopener noreferrer">{t('Смотреть на YouTube')}</a></p>}
          {movie.trailer_url_4k && (
            <div className="mt-3 flex gap-2" role="group" aria-label={t('Качество')}>
              <button className={`chip ${!hq ? 'chip-on' : ''}`} onClick={() => setHq(false)}>HD</button>
              <button className={`chip ${hq ? 'chip-on' : ''}`} onClick={() => setHq(true)}>4K</button>
            </div>
          )}
        </>
      ) : <p className="py-10 text-center text-slate-400">{t('Трейлер скоро появится. Администратор может добавить ссылку на видео в карточке фильма.')}</p>}
    </Modal>
  );
}
