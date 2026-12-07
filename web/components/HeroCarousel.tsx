'use client';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useEffect, useState } from 'react';
import type { Movie } from '@/lib/api';
import { money } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { Poster } from './Poster';
import { Rating } from './MovieCard';
import { Badge } from './ui';
import { TrailerModal } from './TrailerModal';
import { VideoPlayer } from './VideoPlayer';
import { youtubeId } from '@/lib/youtube';
import { Backdrop } from './Poster';

export function HeroCarousel({ movies }: { movies: Movie[] }) {
  const t = useT();
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hq, setHq] = useState(false);
  const [trailer, setTrailer] = useState(false);
  const n = movies.length;
  const go = useCallback((d: number) => setI((x) => (x + d + n) % n), [n]);

  useEffect(() => {
    if (paused || trailer || n < 2) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => { if (!document.hidden) go(1); }, 8000);
    return () => clearInterval(t);
  }, [paused, trailer, n, go]);

  if (!n) return null;
  const m = movies[i];
  const video = hq && m.trailer_url_4k ? m.trailer_url_4k : m.trailer_url;
  const saveData = typeof navigator !== 'undefined' && (navigator as any).connection?.saveData;

  return (
    <section className="relative mt-4 overflow-hidden rounded-3xl border border-white/10" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      aria-roledescription="карусель" aria-label={t('Главные премьеры')}>
      <div className="relative min-h-[440px] sm:min-h-[520px]">
        <AnimatePresence mode="wait">
          <motion.div key={m.id} className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.6 }}>
            {video && !youtubeId(video) && !saveData ? (
              <VideoPlayer key={video} src={video} background className="h-full w-full object-cover" />
            ) : (
              <div className="absolute inset-0 overflow-hidden" style={{ background: `linear-gradient(135deg, ${m.accent}55, #0E1116 70%)` }}>
                <div className="animate-aurora absolute -left-1/4 -top-1/4 h-[90%] w-[70%] rounded-full opacity-60 blur-3xl" style={{ background: m.accent }} />
                <div className="animate-aurora absolute -bottom-1/3 right-0 h-[80%] w-[60%] rounded-full opacity-40 blur-3xl [animation-delay:-6s]" style={{ background: m.accent2 }} />
                <Backdrop url={m.poster_url} />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-r from-graphite via-graphite/70 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-t from-graphite via-transparent to-transparent" />
          </motion.div>
        </AnimatePresence>

        <div className="relative z-10 grid min-h-[440px] items-end gap-6 p-6 pb-16 sm:min-h-[520px] sm:p-10 md:grid-cols-[1fr_auto]">
          <AnimatePresence mode="wait">
            <motion.div key={m.id} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.45 }} className="max-w-2xl">
              <div className="mb-3 flex flex-wrap items-center gap-2"><Badge tone="warn">{t('Премьера')}</Badge><Badge tone="accent">{m.age_rating}+</Badge><Badge>{m.genres.join(' · ')}</Badge></div>
              <h1 className="font-display text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-6xl">{m.title}</h1>
              <div className="mt-3 flex flex-wrap items-center gap-4"><Rating label={t('Кинопоиск')} v={m.rating_kp} /><Rating label="IMDb" v={m.rating_imdb} /><span className="text-xs text-slate-400">{m.duration_min} {t('мин')}</span></div>
              <p className="mt-4 line-clamp-3 max-w-xl text-slate-300">{m.synopsis}</p>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Link href={`/movies/${m.slug}`} className="btn-primary !px-6 !py-3">{m.min_price ? t('Купить билет · от {price}', { price: money(m.min_price) }) : t('Купить билет')}</Link>
                <button className="btn-ghost !px-6 !py-3" onClick={() => setTrailer(true)}>{t('▶ Трейлер')}</button>
                <div className="flex gap-1" role="group" aria-label={t('Качество видео на фоне')}>
                  <button className={`chip ${!hq ? 'chip-on' : ''}`} onClick={() => setHq(false)} aria-pressed={!hq}>HD</button>
                  <button className={`chip ${hq ? 'chip-on' : ''}`} onClick={() => setHq(true)} disabled={!m.trailer_url_4k} aria-pressed={hq} title={m.trailer_url_4k ? '' : t('4K-версия трейлера не загружена')}>4K</button>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
          <div className="hidden w-48 md:block lg:w-56">
            <AnimatePresence mode="wait">
              <motion.div key={m.id} initial={{ opacity: 0, rotate: 4, y: 20 }} animate={{ opacity: 1, rotate: -2, y: 0 }} exit={{ opacity: 0 }} className="aspect-[2/3] overflow-hidden rounded-2xl border border-white/15 shadow-2xl">
                <Poster movie={m} />
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        {n > 1 && (
          <div className="absolute bottom-3 left-1/2 z-20 sm:bottom-12 flex -translate-x-1/2 items-center gap-3">
            <button className="btn-ghost !px-2.5 !py-1" onClick={() => go(-1)} aria-label={t('Предыдущий слайд')}>‹</button>
            <div className="flex gap-1.5">{movies.map((x, k) => (
              <button key={x.id} onClick={() => setI(k)} aria-label={`${t('Слайд')} ${k + 1}: ${x.title}`} aria-current={k === i}
                className={`h-1.5 rounded-full transition-all ${k === i ? 'w-8 bg-white' : 'w-3 bg-white/35 hover:bg-white/60'}`} />
            ))}</div>
            <button className="btn-ghost !px-2.5 !py-1" onClick={() => go(1)} aria-label={t('Следующий слайд')}>›</button>
          </div>
        )}
      </div>
      <TrailerModal movie={m} open={trailer} onClose={() => setTrailer(false)} />
    </section>
  );
}
