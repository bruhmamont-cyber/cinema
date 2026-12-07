'use client';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { useState } from 'react';
import type { Movie } from '@/lib/api';
import { timeOf } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { FavoriteButton } from './FavoriteButton';
import { Poster } from './Poster';
import { Badge } from './ui';
import { TrailerModal } from './TrailerModal';

export function Rating({ label, v }: { label: string; v: number | null }) {
  if (v == null) return null;
  const tone = v >= 7.5 ? 'text-emerald-300' : v >= 6.5 ? 'text-amber-300' : 'text-slate-300';
  return <span className="text-xs text-slate-400">{label} <b className={tone}>{Number(v).toFixed(1)}</b></span>;
}

export function MovieCard({ movie, index = 0 }: { movie: Movie; index?: number }) {
  const [trailer, setTrailer] = useState(false); const t = useT();
  const times = (movie.shows ?? []).slice(0, 4);
  return (
    <motion.article initial={{ opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-40px' }} transition={{ delay: Math.min(index, 6) * 0.04 }}
      className="group glass relative flex flex-col overflow-hidden transition hover:border-accent/50 hover:shadow-glow">
      <Link href={`/movies/${movie.slug}`} className="relative block aspect-[2/3] overflow-hidden" aria-label={t('{title} — страница фильма', { title: movie.title })}>
        <div className="h-full w-full transition duration-500 group-hover:scale-105"><Poster movie={movie} /></div>
        <div className="absolute left-2 top-2 flex gap-1"><Badge tone="accent">{movie.age_rating}+</Badge>{movie.is_premiere && <Badge tone="warn">{t('Премьера')}</Badge>}</div>
      </Link>
      <FavoriteButton movieId={movie.id} className="absolute right-2 top-2 z-10" />
      <div className="flex flex-1 flex-col gap-2 p-3.5">
        <div>
          <h3 className="font-display text-base font-bold leading-tight"><Link href={`/movies/${movie.slug}`}>{movie.title}</Link></h3>
          <p className="mt-0.5 text-xs text-slate-400">{movie.genres.join(', ')} · {movie.duration_min} {t('мин')}</p>
        </div>
        <div className="flex gap-3"><Rating label={t('КП')} v={movie.rating_kp} /><Rating label="IMDb" v={movie.rating_imdb} /></div>
        <p className="line-clamp-2 text-xs text-slate-400">{movie.synopsis}</p>
        {times.length > 0 && (
          <div className="flex flex-wrap gap-1.5" aria-label={t('Ближайшие сеансы')}>
            {times.map((s) => (
              <Link key={s.id} href={`/shows/${s.id}`} className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-xs hover:border-accent hover:bg-accent/20">
                {timeOf(s.startsAt)} <span className="text-slate-400">{s.format}</span>
              </Link>
            ))}
          </div>
        )}
        <div className="mt-auto flex gap-2 pt-2">
          <button className="btn-ghost flex-1 !px-2" onClick={() => setTrailer(true)}>{t('Трейлер')}</button>
          <Link href={`/movies/${movie.slug}`} className="btn-primary flex-1 !px-2">{t('Купить билет')}</Link>
        </div>
      </div>
      <TrailerModal movie={movie} open={trailer} onClose={() => setTrailer(false)} />
    </motion.article>
  );
}
